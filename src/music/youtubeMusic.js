import { createHash, randomBytes } from 'node:crypto';
import { readFile, stat } from 'node:fs/promises';
import { config } from '../config.js';
import { UserFacingError } from '../errors.js';
import { logError } from '../logger.js';
import { parseTimestamp } from '../utils/time.js';

const API_BASE = 'https://music.youtube.com/youtubei/v1';
const ORIGIN = 'https://music.youtube.com';
const CLIENT_VERSION = '1.20240101.00.00';
const REQUEST_TIMEOUT_MS = 2_000;
const BROWSE_TIMEOUT_MS = 10_000;
const CACHE_TTL_MS = 5 * 60_000;
const AUTH_CHECK_TTL_MS = 60_000;
const MAX_CACHE_ENTRIES = 100;
const EXPIRED_COOKIES_MESSAGE =
  'Your YouTube Music session expired. Export a fresh cookies.txt from an Incognito window (then close it without signing out) and refresh.';
const MAX_RESULTS = 10;
const DURATION_PATTERN = /^\d{1,2}:\d{2}(?::\d{2})?$/;
const POPULARITY_PATTERN = /^\d[\d.,]*\s*[KMB]?\s+(views|plays|subscribers|monthly audience)$/i;
const COUNT_LABEL_PATTERN = /^\d[\d.,]*\s+(songs?|tracks?|episodes?|videos?)$/i;
const DATE_LABEL_PATTERN =
  /^(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\s+\d{1,2},\s+\d{4}$/i;
const KIND_LABELS = new Set([
  'Song',
  'Video',
  'Single',
  'Album',
  'EP',
  'Playlist',
  'Artist',
  'Profile',
  'Podcast',
  'Episode',
]);

const SUGGEST_CACHE_TTL_MS = 2 * 60_000;
const SUGGEST_TIMEOUT_MS = 3_500;
const suggestCache = new Map();
const suggestInFlight = new Map();

const cache = new Map();
const inFlight = new Map();
let warnedMissingKey = false;
let cookieCache = { file: null, mtimeMs: 0, cookies: null };
let authCheckCache = { file: null, mtimeMs: 0, checkedAt: 0, result: null };

function isResponseLoggedIn(data) {
  const tracking = data?.responseContext?.serviceTrackingParams;
  if (!Array.isArray(tracking)) return null;

  for (const service of tracking) {
    for (const param of service?.params ?? []) {
      if (param?.key === 'logged_in') {
        if (param.value === '0') return false;
        if (param.value === '1') return true;
      }
    }
  }

  return null;
}

function cacheAuthResult(result) {
  authCheckCache = {
    file: cookieCache.file,
    mtimeMs: cookieCache.mtimeMs,
    checkedAt: Date.now(),
    result,
  };
  return result;
}

function markSessionExpired() {
  return cacheAuthResult({
    authenticated: false,
    expired: true,
    reason: EXPIRED_COOKIES_MESSAGE,
  });
}

function textOf(node) {
  if (!node) return '';
  if (typeof node.simpleText === 'string') return node.simpleText;
  if (!Array.isArray(node.runs)) return '';
  return node.runs.map((run) => run.text ?? '').join('');
}

function upscaleThumbnail(url) {
  if (!url) return null;
  if (
    /googleusercontent\.com/.test(url) &&
    /=w\d+-h\d+/.test(url)
  ) {
    const cropFlag = /=w\d+-h\d+-p/.test(url) ? '-p' : '';
    return url.replace(/=w\d+-h\d+[^&]*/, `=w544-h544${cropFlag}-l90-rj`);
  }
  return url;
}

function isArtistBrowseEndpoint(browseEndpoint) {
  if (!browseEndpoint) return false;
  const browseId = browseEndpoint.browseId ?? '';
  const pageType =
    browseEndpoint.browseEndpointContextSupportedConfigs
      ?.browseEndpointContextMusicConfig?.pageType ?? '';
  return (
    pageType === 'MUSIC_PAGE_TYPE_ARTIST' ||
    pageType === 'MUSIC_PAGE_TYPE_USER_CHANNEL' ||
    browseId.startsWith('UC') ||
    browseId.startsWith('MPLAUC')
  );
}

function normalizeArtistId(browseId) {
  if (!browseId) return null;
  return browseId.startsWith('MPLAUC') ? browseId.slice(4) : browseId;
}

function extractArtistsFromRuns(runs) {
  if (!Array.isArray(runs)) return [];
  const artists = [];
  const seen = new Set();

  for (const run of runs) {
    const name = run?.text?.trim();
    const browseEndpoint = run?.navigationEndpoint?.browseEndpoint;
    if (!name || !isArtistBrowseEndpoint(browseEndpoint)) continue;
    const id = normalizeArtistId(browseEndpoint.browseId);
    if (!id || seen.has(id)) continue;
    seen.add(id);
    artists.push({ name, id });
  }

  return artists;
}

function extractThumbnail(node, fallbackVideoId = null) {
  const list =
    node?.musicThumbnailRenderer?.thumbnail?.thumbnails ??
    node?.thumbnail?.thumbnails ??
    node?.thumbnails ??
    (Array.isArray(node) ? node : null);

  if (Array.isArray(list) && list.length > 0) {
    const best = list.at(-1)?.url ?? list[0]?.url;
    if (best) return upscaleThumbnail(best);
  }

  return fallbackVideoId
    ? `https://i.ytimg.com/vi/${fallbackVideoId}/hqdefault.jpg`
    : null;
}

function parseMeta(meta) {
  const parts = meta
    .split('•')
    .map((part) => part.trim())
    .filter(Boolean);

  let durationMs = null;
  let kind = null;
  const artistParts = parts.filter((part) => {
    if (KIND_LABELS.has(part)) {
      kind ??= part;
      return false;
    }
    if (POPULARITY_PATTERN.test(part)) return false;
    if (COUNT_LABEL_PATTERN.test(part)) return false;
    if (DATE_LABEL_PATTERN.test(part)) return false;
    if (DURATION_PATTERN.test(part)) {
      durationMs = parseTimestamp(part);
      return false;
    }
    return true;
  });

  return {
    artist: artistParts.join(' • ') || null,
    durationMs,
    kind,
  };
}

function itemVideoId(node) {
  const titleText =
    node?.flexColumns?.[0]?.musicResponsiveListItemFlexColumnRenderer?.text;
  const fromTitle =
    titleText?.runs?.[0]?.navigationEndpoint?.watchEndpoint?.videoId;

  return (
    fromTitle ??
    node?.overlay?.musicItemThumbnailOverlayRenderer?.content
      ?.musicPlayButtonRenderer?.playNavigationEndpoint?.watchEndpoint
      ?.videoId ??
    node?.playlistItemData?.videoId ??
    null
  );
}

function itemPlaylistId(node) {
  const playEndpoint =
    node?.overlay?.musicItemThumbnailOverlayRenderer?.content
      ?.musicPlayButtonRenderer?.playNavigationEndpoint;
  return (
    playEndpoint?.watchEndpoint?.playlistId ??
    playEndpoint?.watchPlaylistEndpoint?.playlistId ??
    node?.flexColumns?.[0]?.musicResponsiveListItemFlexColumnRenderer?.text
      ?.runs?.[0]?.navigationEndpoint?.watchEndpoint?.playlistId ??
    null
  );
}

function itemBrowseId(node) {
  return (
    node?.navigationEndpoint?.browseEndpoint?.browseId ??
    node?.flexColumns?.[0]?.musicResponsiveListItemFlexColumnRenderer?.text
      ?.runs?.[0]?.navigationEndpoint?.browseEndpoint?.browseId ??
    null
  );
}

function itemDurationMs(node) {
  for (const col of node?.fixedColumns ?? []) {
    const text = textOf(
      col?.musicResponsiveListItemFixedColumnRenderer?.text,
    ).trim();
    if (DURATION_PATTERN.test(text)) {
      return parseTimestamp(text);
    }
  }
  return null;
}

function cardVideoId(node) {
  const fromTitle =
    node?.title?.runs?.[0]?.navigationEndpoint?.watchEndpoint?.videoId ??
    node?.onTap?.watchEndpoint?.videoId;
  if (fromTitle) return fromTitle;

  for (const button of node?.buttons ?? []) {
    const videoId =
      button?.buttonRenderer?.navigationEndpoint?.watchEndpoint?.videoId;
    if (videoId) return videoId;
  }

  return null;
}

function buildResult({ title, videoId, meta, rank, thumbnail }) {
  const { artist, durationMs } = parseMeta(meta);

  return {
    id: videoId,
    title,
    artist,
    durationMs,
    thumbnail: thumbnail ?? extractThumbnail(null, videoId),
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
          thumbnail: extractThumbnail(card.thumbnail, videoId),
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
      results.push(
        buildResult({
          title,
          videoId,
          meta,
          thumbnail: extractThumbnail(item.thumbnail, videoId),
          rank,
        }),
      );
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
  const headers = await optionalAuthHeaders();
  const response = await postInnertube('search', { query }, { headers });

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
  let fileStat;
  try {
    fileStat = await stat(file);
  } catch {
    throw new UserFacingError(
      `Could not read the cookies file at YTMUSIC_COOKIES_FILE (${file}).`,
    );
  }

  if (
    cookieCache.file === file &&
    cookieCache.mtimeMs === fileStat.mtimeMs &&
    cookieCache.cookies
  ) {
    return cookieCache.cookies;
  }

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

  cookieCache = { file, mtimeMs: fileStat.mtimeMs, cookies };
  return cookies;
}

async function authHeaders() {
  if (!config.youtubeMusicCookiesFile) {
    throw new UserFacingError(
      'Set YTMUSIC_COOKIES_FILE to a cookies.txt from your signed-in YouTube Music account.',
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

async function optionalAuthHeaders() {
  if (!config.youtubeMusicCookiesFile) return {};
  try {
    return await authHeaders();
  } catch {
    return {};
  }
}

export async function getAuthStatus() {
  if (!config.youtubeMusicCookiesFile) {
    return {
      authenticated: false,
      expired: false,
      reason: 'No cookies.txt configured (set YTMUSIC_COOKIES_FILE in .env).',
    };
  }

  let headers;
  try {
    headers = await authHeaders();
  } catch (error) {
    return {
      authenticated: false,
      expired: false,
      reason: error.message ?? 'Invalid YouTube Music cookies.',
    };
  }

  if (
    authCheckCache.file === cookieCache.file &&
    authCheckCache.mtimeMs === cookieCache.mtimeMs &&
    authCheckCache.result &&
    Date.now() - authCheckCache.checkedAt < AUTH_CHECK_TTL_MS
  ) {
    return authCheckCache.result;
  }

  try {
    const response = await postInnertube(
      'browse',
      { browseId: 'FEmusic_liked_playlists' },
      { headers, timeoutMs: BROWSE_TIMEOUT_MS },
    );

    if (response.status === 401 || response.status === 403) {
      return markSessionExpired();
    }

    if (response.ok) {
      const data = await response.json();
      if (isResponseLoggedIn(data) === false) {
        return markSessionExpired();
      }
    }

    return cacheAuthResult({
      authenticated: true,
      expired: false,
      reason: null,
    });
  } catch {
    return {
      authenticated: true,
      expired: false,
      reason: null,
    };
  }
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

export async function getLatestPlayed() {
  const headers = await authHeaders();

  let response;
  try {
    response = await postInnertube(
      'browse',
      { browseId: 'FEmusic_history' },
      { headers, timeoutMs: BROWSE_TIMEOUT_MS },
    );
  } catch (error) {
    logError('YouTube Music history request failed:', error.message ?? error);
    throw new UserFacingError('Could not reach YouTube Music. Try again.');
  }

  if (response.status === 401 || response.status === 403) {
    markSessionExpired();
    throw new UserFacingError(EXPIRED_COOKIES_MESSAGE);
  }

  if (!response.ok) {
    throw new UserFacingError(
      `YouTube Music returned HTTP ${response.status} for your history.`,
    );
  }

  const data = await response.json();
  if (isResponseLoggedIn(data) === false) {
    markSessionExpired();
    throw new UserFacingError(EXPIRED_COOKIES_MESSAGE);
  }

  const latest = firstHistoryItem(data?.contents);

  if (!latest) {
    throw new UserFacingError(
      'Your YouTube Music history is empty. Play a song there (with history turned on) and try again.',
    );
  }

  return latest;
}

function parseListItem(item, { fallbackArtists = null } = {}) {
  const columns = (item.flexColumns ?? []).map((column) =>
    textOf(column?.musicResponsiveListItemFlexColumnRenderer?.text).trim(),
  );
  const title = columns[0];
  if (!title) return null;

  const metaRuns = (item.flexColumns ?? [])
    .slice(1)
    .flatMap(
      (column) =>
        column?.musicResponsiveListItemFlexColumnRenderer?.text?.runs ?? [],
    );
  const extractedArtists = extractArtistsFromRuns(metaRuns);
  const artists =
    extractedArtists.length > 0
      ? extractedArtists
      : Array.isArray(fallbackArtists) && fallbackArtists.length > 0
        ? fallbackArtists
        : [];

  const videoId = itemVideoId(item);
  const browseId = itemBrowseId(item);
  const playlistId = itemPlaylistId(item);
  const metaText = columns.slice(1).filter(Boolean).join(' • ');
  const parsed = parseMeta(metaText);
  const durationMs = parsed.durationMs ?? itemDurationMs(item);
  const thumbnail = extractThumbnail(item.thumbnail, videoId);
  const artistLabel =
    artists.length > 0
      ? artists.map((a) => a.name).join(', ')
      : parsed.artist;

  if (videoId) {
    return {
      kind: 'track',
      id: videoId,
      title,
      artist: artistLabel,
      artists,
      artistId: artists[0]?.id ?? null,
      subtitle: metaText || artistLabel || '',
      durationMs,
      thumbnail,
      playlistId,
      url: `https://music.youtube.com/watch?v=${videoId}`,
    };
  }

  if (browseId || playlistId) {
    const browseEndpoint =
      item.navigationEndpoint?.browseEndpoint ??
      item.flexColumns?.[0]?.musicResponsiveListItemFlexColumnRenderer?.text
        ?.runs?.[0]?.navigationEndpoint?.browseEndpoint ??
      null;
    const pageType =
      browseEndpoint?.browseEndpointContextSupportedConfigs
        ?.browseEndpointContextMusicConfig?.pageType ?? '';
    const isArtist =
      isArtistBrowseEndpoint(browseEndpoint) ||
      browseId?.startsWith('UC') ||
      browseId?.startsWith('MPLAUC');
    if (isArtist) {
      const normalizedArtistId = normalizeArtistId(browseId);
      if (!normalizedArtistId) return null;
      return {
        kind: 'artist',
        browseId: normalizedArtistId,
        title,
        subtitle: metaText || 'Artist',
        thumbnail,
      };
    }

    const isAlbum =
      pageType === 'MUSIC_PAGE_TYPE_ALBUM' ||
      browseId?.startsWith('MPREb_') ||
      parsed.kind === 'Album' ||
      parsed.kind === 'EP' ||
      parsed.kind === 'Single';

    return {
      kind: isAlbum ? 'album' : 'playlist',
      browseId: browseId ?? (playlistId ? `VL${playlistId}` : null),
      playlistId,
      title,
      artist: artists.length > 0 ? artists.map((a) => a.name).join(', ') : null,
      artists,
      artistId: artists[0]?.id ?? null,
      subtitle: metaText,
      thumbnail,
    };
  }

  return null;
}

function parseTwoRowItem(item) {
  const title = textOf(item.title).trim();
  if (!title) return null;

  const subtitle = textOf(item.subtitle).trim();
  const artists = extractArtistsFromRuns(item.subtitle?.runs);
  const nav = item.navigationEndpoint;
  const playEndpoint =
    item.thumbnailOverlay?.musicItemThumbnailOverlayRenderer?.content
      ?.musicPlayButtonRenderer?.playNavigationEndpoint;

  const videoId =
    nav?.watchEndpoint?.videoId ?? playEndpoint?.watchEndpoint?.videoId ?? null;
  const browseId = nav?.browseEndpoint?.browseId ?? null;
  const playlistId =
    nav?.watchEndpoint?.playlistId ??
    playEndpoint?.watchEndpoint?.playlistId ??
    playEndpoint?.watchPlaylistEndpoint?.playlistId ??
    null;

  const thumbnail = extractThumbnail(item.thumbnailRenderer, videoId);

  if (videoId) {
    const { artist, durationMs } = parseMeta(subtitle);
    const artistLabel =
      artists.length > 0
        ? artists.map((a) => a.name).join(', ')
        : (artist ?? subtitle);
    return {
      kind: 'track',
      id: videoId,
      title,
      artist: artistLabel,
      artists,
      artistId: artists[0]?.id ?? null,
      subtitle,
      durationMs,
      thumbnail,
      playlistId,
      url: `https://music.youtube.com/watch?v=${videoId}`,
    };
  }

  if (!browseId && !playlistId) return null;

  const pageType =
    nav?.browseEndpoint?.browseEndpointContextSupportedConfigs
      ?.browseEndpointContextMusicConfig?.pageType ?? '';
  if (
    isArtistBrowseEndpoint(nav?.browseEndpoint) ||
    browseId?.startsWith('UC') ||
    browseId?.startsWith('MPLAUC')
  ) {
    const normalizedArtistId = normalizeArtistId(browseId);
    if (!normalizedArtistId) return null;
    return {
      kind: 'artist',
      browseId: normalizedArtistId,
      title,
      subtitle: subtitle || 'Artist',
      thumbnail,
    };
  }

  const isAlbum =
    pageType === 'MUSIC_PAGE_TYPE_ALBUM' || browseId?.startsWith('MPREb_');

  return {
    kind: isAlbum ? 'album' : 'playlist',
    browseId: browseId ?? `VL${playlistId}`,
    playlistId,
    title,
    artists,
    artistId: artists[0]?.id ?? null,
    subtitle,
    thumbnail,
  };
}

function parseShelf(section) {
  const shelf =
    section?.musicCarouselShelfRenderer ?? section?.musicShelfRenderer;
  if (!shelf) return null;

  const title = textOf(
    shelf.header?.musicCarouselShelfBasicHeaderRenderer?.title ?? shelf.title,
  ).trim();
  if (!title) return null;

  const rawItems = shelf.contents ?? [];
  const items = [];
  let listCount = 0;

  for (const entry of rawItems) {
    if (entry.musicResponsiveListItemRenderer) {
      const parsed = parseListItem(entry.musicResponsiveListItemRenderer);
      if (parsed) {
        items.push(parsed);
        listCount += 1;
      }
    } else if (entry.musicTwoRowItemRenderer) {
      const parsed = parseTwoRowItem(entry.musicTwoRowItemRenderer);
      if (parsed) items.push(parsed);
    }
  }

  if (items.length === 0) return null;

  return {
    title,
    layout: listCount >= items.length / 2 ? 'list' : 'cards',
    items,
  };
}

function extractContinuation(node) {
  const continuations = node?.continuations ?? [];
  for (const entry of continuations) {
    const token =
      entry?.nextContinuationData?.continuation ??
      entry?.nextRadioContinuationData?.continuation;
    if (token) return token;
  }
  return null;
}

export async function getHome({ continuation = null } = {}) {
  const headers = await optionalAuthHeaders();
  const body = continuation ? { continuation } : { browseId: 'FEmusic_home' };

  const response = await postInnertube('browse', body, {
    headers,
    timeoutMs: BROWSE_TIMEOUT_MS,
  });

  if (!response.ok) {
    throw new UserFacingError(
      `YouTube Music Home returned HTTP ${response.status}.`,
    );
  }

  const data = await response.json();
  const loggedIn = isResponseLoggedIn(data);
  if (headers.authorization && loggedIn === false) {
    markSessionExpired();
  }

  const sectionList = continuation
    ? data?.continuationContents?.sectionListContinuation
    : data?.contents?.singleColumnBrowseResultsRenderer?.tabs?.[0]?.tabRenderer
        ?.content?.sectionListRenderer;

  const shelves = [];
  for (const section of sectionList?.contents ?? []) {
    const parsed = parseShelf(section);
    if (parsed) shelves.push(parsed);
  }

  return {
    authenticated: Boolean(headers.authorization) && loggedIn !== false,
    shelves,
    continuation: extractContinuation(sectionList),
  };
}

export async function getLibraryPlaylists() {
  const headers = await authHeaders();
  const response = await postInnertube(
    'browse',
    { browseId: 'FEmusic_liked_playlists' },
    { headers, timeoutMs: BROWSE_TIMEOUT_MS },
  );

  if (response.status === 401 || response.status === 403) {
    markSessionExpired();
    throw new UserFacingError(EXPIRED_COOKIES_MESSAGE);
  }

  if (!response.ok) {
    throw new UserFacingError(
      `YouTube Music Library returned HTTP ${response.status}.`,
    );
  }

  const data = await response.json();
  if (isResponseLoggedIn(data) === false) {
    markSessionExpired();
    throw new UserFacingError(EXPIRED_COOKIES_MESSAGE);
  }
  const sections =
    data?.contents?.singleColumnBrowseResultsRenderer?.tabs?.[0]?.tabRenderer
      ?.content?.sectionListRenderer?.contents ?? [];

  const playlists = [];
  for (const section of sections) {
    const gridItems = section?.gridRenderer?.items ?? [];
    for (const entry of gridItems) {
      if (!entry.musicTwoRowItemRenderer) continue;
      const parsed = parseTwoRowItem(entry.musicTwoRowItemRenderer);
      if (
        parsed &&
        parsed.kind !== 'artist' &&
        (parsed.browseId || parsed.playlistId)
      ) {
        playlists.push(parsed);
      }
    }
  }

  return playlists;
}

export async function getHistory() {
  const headers = await authHeaders();
  const response = await postInnertube(
    'browse',
    { browseId: 'FEmusic_history' },
    { headers, timeoutMs: BROWSE_TIMEOUT_MS },
  );

  if (response.status === 401 || response.status === 403) {
    markSessionExpired();
    throw new UserFacingError(EXPIRED_COOKIES_MESSAGE);
  }

  if (!response.ok) {
    throw new UserFacingError(
      `YouTube Music History returned HTTP ${response.status}.`,
    );
  }

  const data = await response.json();
  if (isResponseLoggedIn(data) === false) {
    markSessionExpired();
    throw new UserFacingError(EXPIRED_COOKIES_MESSAGE);
  }
  const sections =
    data?.contents?.singleColumnBrowseResultsRenderer?.tabs?.[0]?.tabRenderer
      ?.content?.sectionListRenderer?.contents ?? [];

  const groups = [];
  for (const section of sections) {
    const shelf = section?.musicShelfRenderer;
    if (!shelf) continue;
    const title = textOf(shelf.title).trim() || 'Recent';
    const tracks = [];
    for (const entry of shelf.contents ?? []) {
      const item = entry.musicResponsiveListItemRenderer;
      if (!item) continue;
      const parsed = parseListItem(item);
      if (parsed?.kind === 'track') tracks.push(parsed);
    }
    if (tracks.length > 0) groups.push({ title, tracks });
  }

  return groups;
}

export async function getPlaylist(browseId, { continuation = null } = {}) {
  const headers = await optionalAuthHeaders();
  const normalizedId =
    browseId.startsWith('VL') ||
    browseId.startsWith('MPREb_') ||
    browseId.startsWith('FE')
      ? browseId
      : `VL${browseId}`;

  const body = continuation ? { continuation } : { browseId: normalizedId };
  const response = await postInnertube('browse', body, {
    headers,
    timeoutMs: BROWSE_TIMEOUT_MS,
  });

  if (!response.ok) {
    throw new UserFacingError(
      `Could not load playlist (HTTP ${response.status}).`,
    );
  }

  const data = await response.json();

  if (continuation) {
    const contShelf =
      data?.continuationContents?.musicPlaylistShelfContinuation ??
      data?.continuationContents?.musicShelfContinuation;
    const tracks = [];
    for (const entry of contShelf?.contents ?? []) {
      const parsed = entry.musicResponsiveListItemRenderer
        ? parseListItem(entry.musicResponsiveListItemRenderer)
        : null;
      if (parsed?.kind === 'track') tracks.push(parsed);
    }
    return {
      tracks,
      continuation: extractContinuation(contShelf),
    };
  }

  const twoCol = data?.contents?.twoColumnBrowseResultsRenderer;
  const headerNode =
    twoCol?.tabs?.[0]?.tabRenderer?.content?.sectionListRenderer?.contents?.[0]
      ?.musicResponsiveHeaderRenderer ??
    twoCol?.tabs?.[0]?.tabRenderer?.content?.sectionListRenderer?.contents?.[0]
      ?.musicEditablePlaylistDetailHeaderRenderer?.header
      ?.musicResponsiveHeaderRenderer ??
    data?.header?.musicDetailHeaderRenderer ??
    data?.header?.musicEditablePlaylistDetailHeaderRenderer?.header
      ?.musicDetailHeaderRenderer;

  const title = textOf(headerNode?.title).trim() || 'Playlist';
  const headerArtists = extractArtistsFromRuns([
    ...(headerNode?.straplineTextOne?.runs ?? []),
    ...(headerNode?.subtitle?.runs ?? []),
  ]);
  const subtitle = [
    textOf(headerNode?.straplineTextOne).trim(),
    textOf(headerNode?.subtitle).trim(),
    textOf(headerNode?.secondSubtitle).trim(),
  ]
    .filter(Boolean)
    .join(' • ');
  const thumbnail = extractThumbnail(headerNode?.thumbnail);

  const secondaryContents =
    twoCol?.secondaryContents?.sectionListRenderer?.contents ??
    data?.contents?.singleColumnBrowseResultsRenderer?.tabs?.[0]?.tabRenderer
      ?.content?.sectionListRenderer?.contents ??
    [];

  let playlistShelf = null;
  for (const section of secondaryContents) {
    const candidate =
      section?.musicPlaylistShelfRenderer ?? section?.musicShelfRenderer;
    if (candidate) {
      playlistShelf = candidate;
      break;
    }
  }

  const tracks = [];
  for (const entry of playlistShelf?.contents ?? []) {
    const item = entry.musicResponsiveListItemRenderer;
    if (!item) continue;
    const parsed = parseListItem(item, { fallbackArtists: headerArtists });
    if (parsed?.kind === 'track') {
      if (!parsed.thumbnail && thumbnail) parsed.thumbnail = thumbnail;
      tracks.push(parsed);
    }
  }

  const playlistId =
    playlistShelf?.playlistId ??
    (normalizedId.startsWith('VL') ? normalizedId.slice(2) : null);

  return {
    browseId: normalizedId,
    playlistId,
    title,
    artists: headerArtists,
    subtitle,
    thumbnail,
    tracks,
    continuation: extractContinuation(playlistShelf),
  };
}

function parsePanelVideo(renderer) {
  const videoId = renderer?.videoId;
  if (!videoId) return null;

  const title = textOf(renderer.title).trim();
  if (!title) return null;

  const bylineRuns =
    renderer.longBylineText?.runs ?? renderer.shortBylineText?.runs ?? [];
  const artists = extractArtistsFromRuns(bylineRuns);

  const artistParts = [];
  for (const run of bylineRuns) {
    const text = run.text?.trim();
    if (!text || text === '•' || text === '&' || text === ',') continue;
    if (/^\d{4}$/.test(text)) continue;
    if (POPULARITY_PATTERN.test(text) || /^\d[\d.,]*\s*[KMB]?\s+likes$/i.test(text)) {
      continue;
    }
    if (run.navigationEndpoint?.browseEndpoint?.browseId?.startsWith('MPREb_')) {
      continue;
    }
    if (artistParts.length < 2) artistParts.push(text);
  }

  const lengthText = textOf(renderer.lengthText).trim();
  const durationMs = DURATION_PATTERN.test(lengthText)
    ? parseTimestamp(lengthText)
    : null;

  const artistLabel =
    artists.length > 0
      ? artists.map((a) => a.name).join(', ')
      : artistParts.join(', ') || textOf(renderer.shortBylineText).trim() || null;

  return {
    id: videoId,
    title,
    artist: artistLabel,
    artists,
    artistId: artists[0]?.id ?? null,
    durationMs,
    thumbnail: extractThumbnail(renderer.thumbnail, videoId),
    url: `https://music.youtube.com/watch?v=${videoId}`,
  };
}

function parseRadioChips(musicQueueRenderer) {
  const rawChips =
    musicQueueRenderer?.subHeaderChipCloud?.chipCloudRenderer?.chips ?? [];
  const chips = [];

  for (const entry of rawChips) {
    const chip = entry?.chipCloudChipRenderer;
    if (!chip) continue;
    const label = textOf(chip.text).trim();
    const watchEndpoint =
      chip.navigationEndpoint?.queueUpdateCommand?.fetchContentsCommand
        ?.watchEndpoint ?? chip.navigationEndpoint?.watchEndpoint;
    if (!label || !watchEndpoint) continue;

    chips.push({
      label,
      playlistId: watchEndpoint.playlistId ?? null,
      params: watchEndpoint.params ?? null,
      selected: Boolean(chip.isSelected),
    });
  }

  return chips;
}

export async function getRadioUpNext({
  videoId = null,
  playlistId = null,
  params = null,
  continuation = null,
} = {}) {
  const headers = await optionalAuthHeaders();
  const body = {
    isAudioOnly: true,
    enablePersistentPlaylistPanel: true,
  };

  if (continuation) {
    body.continuation = continuation;
  } else {
    if (videoId) body.videoId = videoId;
    body.playlistId = playlistId ?? (videoId ? `RDAMVM${videoId}` : undefined);
    if (params) body.params = params;
  }

  const response = await postInnertube('next', body, {
    headers,
    timeoutMs: BROWSE_TIMEOUT_MS,
  });

  if (!response.ok) {
    throw new UserFacingError(
      `YouTube Music radio returned HTTP ${response.status}.`,
    );
  }

  const data = await response.json();

  if (continuation) {
    const contPanel = data?.continuationContents?.playlistPanelContinuation;
    const tracks = [];
    for (const entry of contPanel?.contents ?? []) {
      const parsed = parsePanelVideo(
        entry?.playlistPanelVideoRenderer ??
          entry?.playlistPanelVideoWrapperRenderer?.primaryRenderer
            ?.playlistPanelVideoRenderer,
      );
      if (parsed) tracks.push(parsed);
    }

    return {
      tracks,
      continuation: extractContinuation(contPanel),
      chips: null,
      playlistId: body.playlistId ?? null,
    };
  }

  const musicQueue =
    data?.contents?.singleColumnMusicWatchNextResultsRenderer?.tabbedRenderer
      ?.watchNextTabbedResultsRenderer?.tabs?.[0]?.tabRenderer?.content
      ?.musicQueueRenderer;
  const panel = musicQueue?.content?.playlistPanelRenderer;

  const tracks = [];
  for (const entry of panel?.contents ?? []) {
    const parsed = parsePanelVideo(
      entry?.playlistPanelVideoRenderer ??
        entry?.playlistPanelVideoWrapperRenderer?.primaryRenderer
          ?.playlistPanelVideoRenderer,
    );
    if (parsed) tracks.push(parsed);
  }

  return {
    tracks,
    continuation: extractContinuation(panel),
    chips: parseRadioChips(musicQueue),
    playlistId: panel?.playlistId ?? body.playlistId ?? null,
  };
}

function extractWatchSeed(buttonNode) {
  const nav = buttonNode?.buttonRenderer?.navigationEndpoint;
  const watch = nav?.watchEndpoint ?? nav?.watchPlaylistEndpoint;
  if (!watch?.playlistId && !watch?.videoId) return null;
  return {
    videoId: watch.videoId ?? null,
    playlistId: watch.playlistId ?? null,
    params: watch.params ?? null,
  };
}

export async function getArtist(rawBrowseId) {
  const browseId = normalizeArtistId(String(rawBrowseId ?? '').trim());
  if (!browseId) {
    throw new UserFacingError('Invalid artist ID.');
  }

  const headers = await optionalAuthHeaders();
  const response = await postInnertube(
    'browse',
    { browseId },
    { headers, timeoutMs: BROWSE_TIMEOUT_MS },
  );

  if (!response.ok) {
    throw new UserFacingError(
      `Could not load artist profile (HTTP ${response.status}).`,
    );
  }

  const data = await response.json();
  const header =
    data?.header?.musicImmersiveHeaderRenderer ??
    data?.header?.musicVisualHeaderRenderer ??
    data?.header?.musicHeaderRenderer ??
    data?.contents?.twoColumnBrowseResultsRenderer?.tabs?.[0]?.tabRenderer
      ?.content?.sectionListRenderer?.contents?.[0]
      ?.musicResponsiveHeaderRenderer ??
    null;

  const name = textOf(header?.title).trim() || 'Artist';
  const subscribers =
    textOf(
      header?.subscriptionButton?.subscribeButtonRenderer?.subscriberCountText,
    ).trim() ||
    textOf(header?.subtitle).trim() ||
    null;
  const thumbnail = extractThumbnail(
    header?.thumbnail ?? header?.foregroundThumbnail,
  );

  const shuffleEndpoint = extractWatchSeed(header?.playButton);
  const radioEndpoint = extractWatchSeed(header?.startRadioButton);

  const sections =
    data?.contents?.singleColumnBrowseResultsRenderer?.tabs?.[0]?.tabRenderer
      ?.content?.sectionListRenderer?.contents ??
    data?.contents?.twoColumnBrowseResultsRenderer?.secondaryContents
      ?.sectionListRenderer?.contents ??
    [];

  const fallbackArtists = [{ name, id: browseId }];
  let topSongs = [];
  let topSongsBrowseId = null;
  const shelves = [];

  for (const section of sections) {
    if (section.musicDescriptionShelfRenderer) {
      continue;
    }

    if (section.musicShelfRenderer && topSongs.length === 0) {
      const shelf = section.musicShelfRenderer;
      const tracks = [];
      for (const entry of shelf.contents ?? []) {
        const item = entry.musicResponsiveListItemRenderer;
        if (!item) continue;
        const parsed = parseListItem(item, { fallbackArtists });
        if (parsed?.kind === 'track') tracks.push(parsed);
      }
      if (tracks.length > 0) {
        topSongs = tracks;
        const candidateBrowseId =
          shelf.bottomEndpoint?.browseEndpoint?.browseId ??
          shelf.title?.runs?.[0]?.navigationEndpoint?.browseEndpoint
            ?.browseId ??
          null;
        if (
          candidateBrowseId &&
          (candidateBrowseId.startsWith('VL') ||
            candidateBrowseId.startsWith('OLAK'))
        ) {
          topSongsBrowseId = candidateBrowseId.startsWith('VL')
            ? candidateBrowseId
            : `VL${candidateBrowseId}`;
        }
        continue;
      }
    }

    const parsedShelf = parseShelf(section);
    if (parsedShelf && parsedShelf.title.trim().toLowerCase() !== 'about') {
      for (const item of parsedShelf.items) {
        if (
          item.kind === 'track' &&
          (!item.artists || item.artists.length === 0)
        ) {
          item.artists = fallbackArtists;
          item.artistId = browseId;
          item.artist ||= name;
        }
      }
      shelves.push(parsedShelf);
    }
  }

  return {
    browseId,
    name,
    subscribers,
    thumbnail,
    shuffleEndpoint,
    radioEndpoint,
    topSongs,
    topSongsBrowseId,
    shelves,
  };
}

export async function getSearchSuggestions(query) {
  const trimmed = query.trim();
  if (!trimmed) {
    return { queries: [], items: [] };
  }

  const normalized = normalizeQuery(trimmed);
  const cached = suggestCache.get(normalized);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.data;
  }
  suggestCache.delete(normalized);

  let pending = suggestInFlight.get(normalized);
  if (!pending) {
    pending = (async () => {
      const headers = await optionalAuthHeaders();
      const response = await postInnertube(
        'music/get_search_suggestions',
        { input: trimmed },
        { headers, timeoutMs: SUGGEST_TIMEOUT_MS },
      );

      if (!response.ok) {
        throw new UserFacingError(
          `Search suggestions returned HTTP ${response.status}.`,
        );
      }

      const payload = await response.json();
      const queries = [];
      const items = [];
      const seenQueries = new Set();
      const seenItems = new Set();

      for (const section of payload?.contents ?? []) {
        const entries =
          section?.searchSuggestionsSectionRenderer?.contents ?? [];
        for (const entry of entries) {
          const sug =
            entry.searchSuggestionRenderer ?? entry.historySuggestionRenderer;
          if (sug) {
            const text =
              sug.navigationEndpoint?.searchEndpoint?.query?.trim() ||
              textOf(sug.suggestion).trim();
            const key = text.toLowerCase();
            if (text && !seenQueries.has(key) && queries.length < 6) {
              seenQueries.add(key);
              queries.push({
                query: text,
                isHistory: Boolean(entry.historySuggestionRenderer),
              });
            }
            continue;
          }

          if (entry.musicResponsiveListItemRenderer) {
            const parsed = parseListItem(entry.musicResponsiveListItemRenderer);
            if (!parsed) continue;
            const itemKey = `${parsed.kind}:${parsed.id ?? parsed.browseId ?? parsed.title}`;
            if (!seenItems.has(itemKey) && items.length < 6) {
              seenItems.add(itemKey);
              items.push(parsed);
            }
          }
        }
      }

      const result = { queries, items };
      suggestCache.set(normalized, {
        data: result,
        expiresAt: Date.now() + SUGGEST_CACHE_TTL_MS,
      });
      while (suggestCache.size > MAX_CACHE_ENTRIES) {
        suggestCache.delete(suggestCache.keys().next().value);
      }
      return result;
    })().finally(() => {
      suggestInFlight.delete(normalized);
    });

    suggestInFlight.set(normalized, pending);
  }

  return pending;
}

export async function searchMusicRich(query) {
  const trimmed = query.trim();
  if (!trimmed) {
    return { topResult: null, artists: [], songs: [], playlists: [], albums: [] };
  }

  const headers = await optionalAuthHeaders();
  const response = await postInnertube(
    'search',
    { query: trimmed },
    { headers, timeoutMs: BROWSE_TIMEOUT_MS },
  );

  if (!response.ok) {
    throw new UserFacingError(
      `YouTube Music search returned HTTP ${response.status}.`,
    );
  }

  const data = await response.json();
  const sections =
    data?.contents?.tabbedSearchResultsRenderer?.tabs?.[0]?.tabRenderer?.content
      ?.sectionListRenderer?.contents ?? [];

  let topResult = null;
  const artists = [];
  const songs = [];
  const playlists = [];
  const albums = [];
  const seenTracks = new Set();
  const seenBrowse = new Set();

  for (const section of sections) {
    if (section.musicCardShelfRenderer && !topResult) {
      const card = section.musicCardShelfRenderer;
      const videoId = cardVideoId(card);
      const title = textOf(card.title).trim();
      const subtitle = textOf(card.subtitle).trim();
      const cardArtists = extractArtistsFromRuns(card.subtitle?.runs);
      const browseEndpoint =
        card.title?.runs?.[0]?.navigationEndpoint?.browseEndpoint ??
        card.onTap?.browseEndpoint ??
        null;
      const browseId = browseEndpoint?.browseId ?? null;

      if (videoId && title) {
        const { artist, durationMs } = parseMeta(subtitle);
        const artistLabel =
          cardArtists.length > 0
            ? cardArtists.map((a) => a.name).join(', ')
            : (artist ?? subtitle);
        topResult = {
          kind: 'track',
          id: videoId,
          title,
          artist: artistLabel,
          artists: cardArtists,
          artistId: cardArtists[0]?.id ?? null,
          subtitle,
          durationMs,
          thumbnail: extractThumbnail(card.thumbnail, videoId),
          url: `https://music.youtube.com/watch?v=${videoId}`,
        };
        seenTracks.add(videoId);
      } else if (
        browseId &&
        title &&
        (isArtistBrowseEndpoint(browseEndpoint) ||
          browseId.startsWith('UC') ||
          browseId.startsWith('MPLAUC'))
      ) {
        const normalizedArtistId = normalizeArtistId(browseId);
        topResult = {
          kind: 'artist',
          browseId: normalizedArtistId,
          title,
          subtitle: subtitle || 'Artist',
          thumbnail: extractThumbnail(card.thumbnail),
        };
        seenBrowse.add(normalizedArtistId);
      } else if (browseId && title) {
        topResult = {
          kind: browseId.startsWith('MPREb_') ? 'album' : 'playlist',
          browseId,
          playlistId: browseId.startsWith('VL') ? browseId.slice(2) : null,
          title,
          artists: cardArtists,
          artistId: cardArtists[0]?.id ?? null,
          subtitle,
          thumbnail: extractThumbnail(card.thumbnail),
        };
        seenBrowse.add(browseId);
      }

      const extraFallbackArtists =
        topResult?.kind === 'artist' && topResult.browseId
          ? [{ name: topResult.title, id: topResult.browseId }]
          : cardArtists;

      for (const extra of card.contents ?? []) {
        const item = extra.musicResponsiveListItemRenderer;
        if (!item) continue;
        const parsed = parseListItem(item, {
          fallbackArtists: extraFallbackArtists,
        });
        if (parsed?.kind === 'track' && !seenTracks.has(parsed.id)) {
          seenTracks.add(parsed.id);
          songs.push(parsed);
        } else if (
          parsed?.kind === 'album' &&
          parsed.browseId &&
          !seenBrowse.has(parsed.browseId)
        ) {
          seenBrowse.add(parsed.browseId);
          albums.push(parsed);
        }
      }
      continue;
    }

    const shelf = section.musicShelfRenderer ?? section.itemSectionRenderer;
    if (!shelf) continue;

    for (const entry of shelf.contents ?? []) {
      const item = entry.musicResponsiveListItemRenderer;
      if (!item) continue;
      const parsed = parseListItem(item);
      if (!parsed) continue;

      if (parsed.kind === 'track' && !seenTracks.has(parsed.id)) {
        seenTracks.add(parsed.id);
        songs.push(parsed);
      } else if (
        parsed.kind === 'artist' &&
        parsed.browseId &&
        !seenBrowse.has(parsed.browseId)
      ) {
        seenBrowse.add(parsed.browseId);
        artists.push(parsed);
      } else if (
        parsed.kind === 'album' &&
        parsed.browseId &&
        !seenBrowse.has(parsed.browseId)
      ) {
        seenBrowse.add(parsed.browseId);
        albums.push(parsed);
      } else if (
        parsed.kind === 'playlist' &&
        parsed.browseId &&
        !seenBrowse.has(parsed.browseId)
      ) {
        seenBrowse.add(parsed.browseId);
        playlists.push(parsed);
      }
    }
  }

  return {
    topResult,
    artists: artists.slice(0, 12),
    songs: songs.slice(0, 20),
    albums: albums.slice(0, 12),
    playlists: playlists.slice(0, 12),
  };
}

export async function resolveArtistByName(rawName) {
  const trimmed = String(rawName ?? '').trim();
  if (!trimmed) return null;

  const cleaned = trimmed
    .replace(/\s*-\s*Topic$/i, '')
    .replace(/\s+Official$/i, '')
    .trim();
  const query = cleaned || trimmed;
  const targetLower = query.toLowerCase();

  const results = await searchMusicRich(query);
  if (results.topResult?.kind === 'artist' && results.topResult.browseId) {
    return results.topResult;
  }

  const exactArtist = results.artists.find(
    (a) => a.title?.trim().toLowerCase() === targetLower,
  );
  if (exactArtist) return exactArtist;

  if (results.artists.length > 0) {
    return results.artists[0];
  }

  for (const song of results.songs) {
    for (const artist of song.artists ?? []) {
      if (artist.name.toLowerCase() === targetLower && artist.id) {
        return {
          kind: 'artist',
          browseId: artist.id,
          title: artist.name,
          subtitle: 'Artist',
          thumbnail: song.thumbnail ?? null,
        };
      }
    }
  }

  const firstLinkedArtist = results.songs
    .flatMap((s) => s.artists ?? [])
    .find((a) => a.id);
  if (firstLinkedArtist) {
    return {
      kind: 'artist',
      browseId: firstLinkedArtist.id,
      title: firstLinkedArtist.name,
      subtitle: 'Artist',
      thumbnail: null,
    };
  }

  return null;
}

export async function setLikeStatus(videoId, status = 'LIKE') {
  const headers = await authHeaders();
  const endpoint =
    status === 'LIKE'
      ? 'like/like'
      : status === 'DISLIKE'
        ? 'like/dislike'
        : 'like/removelike';

  const response = await postInnertube(
    endpoint,
    { target: { videoId } },
    { headers, timeoutMs: BROWSE_TIMEOUT_MS },
  );

  if (response.status === 401 || response.status === 403) {
    throw new UserFacingError(
      'YouTube Music rejected your cookies. Re-export cookies.txt while signed in.',
    );
  }

  if (!response.ok) {
    throw new UserFacingError(
      `Could not update like status (HTTP ${response.status}).`,
    );
  }

  return { videoId, status };
}

function buildStatsUrl(baseUrl, params) {
  const url = new URL(baseUrl);
  for (const [key, value] of Object.entries(params)) {
    if (value != null) url.searchParams.set(key, String(value));
  }
  return url;
}

function currentClientVersion() {
  const now = new Date();
  const y = now.getUTCFullYear();
  const m = String(now.getUTCMonth() + 1).padStart(2, '0');
  const d = String(now.getUTCDate()).padStart(2, '0');
  return `1.${y}${m}${d}.01.00`;
}

export async function startPlaybackHistory(
  videoId,
  { positionSec = 5, durationSec = null } = {},
) {
  const headers = await optionalAuthHeaders();
  if (!headers.authorization) return null;

  const clientVersion = currentClientVersion();
  const response = await postInnertube(
    'player',
    {
      context: {
        client: {
          clientName: 'WEB_REMIX',
          clientVersion,
          hl: 'en',
          gl: 'US',
        },
      },
      videoId,
    },
    { headers, timeoutMs: BROWSE_TIMEOUT_MS },
  );
  if (!response.ok) return null;

  const data = await response.json();
  const playbackBase = data?.playbackTracking?.videostatsPlaybackUrl?.baseUrl;
  const watchtimeBase = data?.playbackTracking?.videostatsWatchtimeUrl?.baseUrl;
  if (!playbackBase) return null;

  const cpn = randomBytes(12).toString('base64url').slice(0, 16);
  const startedAt = Date.now();
  const initialPos = Math.max(0, positionSec);
  const lengthSec =
    durationSec ??
    (Number(data?.videoDetails?.lengthSeconds) || null);
  const visitorData = data?.responseContext?.visitorData ?? null;

  const statHeaders = {
    'user-agent':
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ' +
      '(KHTML, like Gecko) Chrome/124.0 Safari/537.36',
    origin: ORIGIN,
    referer: `${ORIGIN}/`,
    ...(visitorData ? { 'x-goog-visitor-id': visitorData } : {}),
    ...headers,
  };

  const playbackUrl = buildStatsUrl(playbackBase, {
    ver: '2',
    c: 'WEB_REMIX',
    cver: clientVersion,
    cpn,
  });

  const pbRes = await fetch(playbackUrl, {
    method: 'GET',
    headers: statHeaders,
    signal: AbortSignal.timeout(BROWSE_TIMEOUT_MS),
  });
  if (!pbRes.ok) return null;

  const sendWatchtime = async ({
    startSec = 0,
    endSec = initialPos,
    final = false,
  } = {}) => {
    if (!watchtimeBase) return;
    const freshHeaders = await optionalAuthHeaders();
    if (!freshHeaders.authorization) return;

    const rt = Math.max(
      endSec - startSec,
      (Date.now() - startedAt) / 1000 + initialPos,
    );
    const watchtimeUrl = buildStatsUrl(watchtimeBase, {
      ver: '2',
      c: 'WEB_REMIX',
      cver: clientVersion,
      cpn,
      st: Math.max(0, startSec).toFixed(3),
      et: Math.max(startSec, endSec).toFixed(3),
      cmt: Math.max(0, endSec).toFixed(3),
      rt: Math.max(0, rt).toFixed(3),
      len: lengthSec ? Number(lengthSec).toFixed(3) : null,
      state: final ? 'paused' : 'playing',
      final: final ? '1' : '0',
    });

    await fetch(watchtimeUrl, {
      method: 'GET',
      headers: {
        ...statHeaders,
        ...freshHeaders,
      },
      signal: AbortSignal.timeout(BROWSE_TIMEOUT_MS),
    }).catch(() => {});
  };

  let lastReportedSec = initialPos;

  await sendWatchtime({ startSec: 0, endSec: initialPos, final: false });

  return {
    videoId,
    startSec: initialPos,
    async report(currentSec) {
      const endSec = Math.max(lastReportedSec, currentSec);
      if (endSec <= lastReportedSec + 0.5) return;
      const startSec = lastReportedSec;
      lastReportedSec = endSec;
      await sendWatchtime({ startSec, endSec, final: false });
    },
    async finish(endSec) {
      const clampedEnd = Math.max(lastReportedSec, endSec);
      const startSec = lastReportedSec;
      lastReportedSec = clampedEnd;
      await sendWatchtime({ startSec, endSec: clampedEnd, final: true });
    },
  };
}
