import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { config } from '../config.js';
import { UserFacingError } from '../errors.js';
import { logError } from '../logger.js';
import { parseTimestamp } from '../utils/time.js';

const API_BASE = 'https://music.youtube.com/youtubei/v1';
const ORIGIN = 'https://music.youtube.com';
const CLIENT_VERSION = '1.20240101.00.00';
const REQUEST_TIMEOUT_MS = 2_000;
const HISTORY_TIMEOUT_MS = 8_000;
const CACHE_TTL_MS = 5 * 60_000;
const MAX_CACHE_ENTRIES = 100;
const MAX_RESULTS = 10;
const DURATION_PATTERN = /^\d{1,2}:\d{2}(?::\d{2})?$/;
const POPULARITY_PATTERN = /^\d[\d.,]*\s*[KMB]?\s+(views|plays)$/i;
const KIND_LABELS = new Set([
  'Song',
  'Video',
  'Single',
  'Album',
  'EP',
  'Playlist',
]);

const cache = new Map();
const inFlight = new Map();
let warnedMissingKey = false;

function textOf(node) {
  if (!node) return '';
  if (typeof node.simpleText === 'string') return node.simpleText;
  if (!Array.isArray(node.runs)) return '';
  return node.runs.map((run) => run.text ?? '').join('');
}

function itemVideoId(node) {
  const titleText =
    node?.flexColumns?.[0]?.musicResponsiveListItemFlexColumnRenderer?.text;
  const fromTitle =
    titleText?.runs?.[0]?.navigationEndpoint?.watchEndpoint?.videoId;

  return (
    fromTitle ??
    node?.overlay?.musicItemThumbnailOverlayRenderer?.content
      ?.musicPlayButtonRenderer?.playNavigationEndpoint?.watchEndpoint?.videoId ??
    null
  );
}

function cardVideoId(node) {
  const fromTitle =
    node?.title?.runs?.[0]?.navigationEndpoint?.watchEndpoint?.videoId;
  if (fromTitle) return fromTitle;

  for (const button of node?.buttons ?? []) {
    const videoId =
      button?.buttonRenderer?.navigationEndpoint?.watchEndpoint?.videoId;
    if (videoId) return videoId;
  }

  return null;
}

function buildResult({ title, videoId, meta, rank }) {
  const parts = meta
    .split('•')
    .map((part) => part.trim())
    .filter(Boolean);

  let durationMs = null;
  const artistParts = parts.filter((part) => {
    if (KIND_LABELS.has(part)) return false;
    if (POPULARITY_PATTERN.test(part)) return false;
    if (DURATION_PATTERN.test(part)) {
      durationMs = parseTimestamp(part);
      return false;
    }
    return true;
  });

  return {
    title,
    artist: artistParts.join(' • ') || null,
    durationMs,
    url: `https://music.youtube.com/watch?v=${videoId}`,
    rank,
  };
}

function collect(node, results, seen) {
  if (!node || typeof node !== 'object') return;

  if (Array.isArray(node)) {
    for (const child of node) collect(child, results, seen);
    return;
  }

  if (node.musicCardShelfRenderer) {
    const card = node.musicCardShelfRenderer;
    const videoId = cardVideoId(card);
    const title = textOf(card.title).trim();

    if (videoId && title && !seen.has(videoId)) {
      seen.add(videoId);
      results.push(
        buildResult({
          title,
          videoId,
          meta: textOf(card.subtitle),
          rank: 0,
        }),
      );
    }
  } else if (node.musicResponsiveListItemRenderer) {
    const item = node.musicResponsiveListItemRenderer;
    const videoId = itemVideoId(item);
    const columns = (item.flexColumns ?? []).map((column) =>
      textOf(column?.musicResponsiveListItemFlexColumnRenderer?.text).trim(),
    );
    const title = columns[0];

    if (videoId && title && !seen.has(videoId)) {
      const meta = columns.slice(1).filter(Boolean).join(' • ');
      const kind = meta.split('•')[0].trim();
      const rank = kind === 'Song' ? 1 : kind === 'Video' ? 2 : 3;

      seen.add(videoId);
      results.push(buildResult({ title, videoId, meta, rank }));
    }
  }

  for (const value of Object.values(node)) collect(value, results, seen);
}

function parseSearchResults(payload) {
  const results = [];
  collect(payload?.contents, results, new Set());

  return results
    .sort((a, b) => a.rank - b.rank)
    .slice(0, MAX_RESULTS)
    .map(({ rank, ...result }) => result);
}

async function postInnertube(
  endpoint,
  body,
  { headers = {}, timeoutMs = REQUEST_TIMEOUT_MS } = {},
) {
  const key = config.youtubeMusicApiKey
    ? `?key=${encodeURIComponent(config.youtubeMusicApiKey)}`
    : '';

  return fetch(`${API_BASE}/${endpoint}${key}`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'user-agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ' +
        '(KHTML, like Gecko) Chrome/124.0 Safari/537.36',
      origin: ORIGIN,
      referer: `${ORIGIN}/`,
      ...headers,
    },
    body: JSON.stringify({
      context: {
        client: {
          clientName: 'WEB_REMIX',
          clientVersion: CLIENT_VERSION,
          hl: 'en',
          gl: 'US',
        },
      },
      ...body,
    }),
    signal: AbortSignal.timeout(timeoutMs),
  });
}

async function requestSearch(query) {
  const response = await postInnertube('search', { query });

  if (!response.ok) {
    throw new Error(`YouTube Music returned HTTP ${response.status}.`);
  }

  return parseSearchResults(await response.json());
}

function normalizeQuery(query) {
  return query.trim().toLowerCase().replace(/\s+/g, ' ');
}

function remember(query, results) {
  cache.set(query, {
    results,
    expiresAt: Date.now() + CACHE_TTL_MS,
  });

  while (cache.size > MAX_CACHE_ENTRIES) {
    cache.delete(cache.keys().next().value);
  }
}

export async function searchYouTubeMusic(query, { limit = 8 } = {}) {
  const normalized = normalizeQuery(query);
  if (normalized.length < 2) return [];

  if (!config.youtubeMusicApiKey) {
    if (!warnedMissingKey) {
      warnedMissingKey = true;
      logError(
        'YOUTUBE_MUSIC_API_KEY is missing. /search suggestions are disabled until it is set in .env.',
      );
    }
    return [];
  }

  const cached = cache.get(normalized);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.results.slice(0, limit);
  }
  cache.delete(normalized);

  let pending = inFlight.get(normalized);
  if (!pending) {
    pending = requestSearch(normalized)
      .then((results) => {
        remember(normalized, results);
        return results;
      })
      .catch((error) => {
        logError(
          `YouTube Music search failed for "${normalized}":`,
          error.message ?? error,
        );
        return [];
      })
      .finally(() => {
        inFlight.delete(normalized);
      });
    inFlight.set(normalized, pending);
  }

  const results = await pending;
  return results.slice(0, limit);
}

async function readYouTubeCookies(file) {
  let text;
  try {
    text = await readFile(file, 'utf8');
  } catch {
    throw new UserFacingError(
      `Could not read the cookies file at YTMUSIC_COOKIES_FILE (${file}).`,
    );
  }

  const cookies = new Map();
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.replace(/^#HttpOnly_/, '');
    if (!line || line.startsWith('#')) continue;

    const fields = line.split('\t');
    if (fields.length < 7) continue;

    const [domain, , , , , name, value] = fields;
    if (domain.replace(/^\./, '').endsWith('youtube.com')) {
      cookies.set(name, value);
    }
  }

  return cookies;
}

async function authHeaders() {
  if (!config.youtubeMusicCookiesFile) {
    throw new UserFacingError(
      'Set YTMUSIC_COOKIES_FILE to a cookies.txt from your signed-in YouTube Music account to use this command.',
    );
  }

  const cookies = await readYouTubeCookies(config.youtubeMusicCookiesFile);
  const sapisid = cookies.get('SAPISID') ?? cookies.get('__Secure-3PAPISID');

  if (!sapisid) {
    throw new UserFacingError(
      'The cookies file has no signed-in YouTube session. Export it again while signed in to music.youtube.com.',
    );
  }

  const timestamp = Math.floor(Date.now() / 1000);
  const hash = createHash('sha1')
    .update(`${timestamp} ${sapisid} ${ORIGIN}`)
    .digest('hex');

  return {
    cookie: [...cookies].map(([name, value]) => `${name}=${value}`).join('; '),
    authorization: `SAPISIDHASH ${timestamp}_${hash}`,
    'x-origin': ORIGIN,
    'x-goog-authuser': '0',
  };
}

function firstHistoryItem(node) {
  if (!node || typeof node !== 'object') return null;

  if (Array.isArray(node)) {
    for (const child of node) {
      const found = firstHistoryItem(child);
      if (found) return found;
    }
    return null;
  }

  const item = node.musicResponsiveListItemRenderer;
  if (item) {
    const videoId = itemVideoId(item);
    const title = textOf(
      item.flexColumns?.[0]?.musicResponsiveListItemFlexColumnRenderer?.text,
    ).trim();
    if (videoId && title) return { videoId, title };
  }

  for (const value of Object.values(node)) {
    const found = firstHistoryItem(value);
    if (found) return found;
  }
  return null;
}

// Most recent entry of the signed-in account's YouTube Music history, which is
// the song currently playing once it has played for a few seconds.
export async function getLatestPlayed() {
  const headers = await authHeaders();

  let response;
  try {
    response = await postInnertube(
      'browse',
      { browseId: 'FEmusic_history' },
      { headers, timeoutMs: HISTORY_TIMEOUT_MS },
    );
  } catch (error) {
    logError('YouTube Music history request failed:', error.message ?? error);
    throw new UserFacingError('Could not reach YouTube Music. Try again.');
  }

  if (response.status === 401 || response.status === 403) {
    throw new UserFacingError(
      'YouTube Music rejected the cookies. Export a fresh cookies.txt while signed in.',
    );
  }

  if (!response.ok) {
    throw new UserFacingError(
      `YouTube Music returned HTTP ${response.status} for your history.`,
    );
  }

  const latest = firstHistoryItem((await response.json())?.contents);

  if (!latest) {
    throw new UserFacingError(
      'Your YouTube Music history is empty. Play a song there (with history turned on) and try again.',
    );
  }

  return latest;
}
