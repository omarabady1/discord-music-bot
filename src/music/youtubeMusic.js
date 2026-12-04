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
    return url.replace(/=w\d+-h\d+[^&]*/, '=w544-h544-l90-rj');
  }
  return url;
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

function parseListItem(item) {
  const columns = (item.flexColumns ?? []).map((column) =>
    textOf(column?.musicResponsiveListItemFlexColumnRenderer?.text).trim(),
  );
  const title = columns[0];
  if (!title) return null;

  const videoId = itemVideoId(item);
  const browseId = itemBrowseId(item);
  const playlistId = itemPlaylistId(item);
  const metaText = columns.slice(1).filter(Boolean).join(' • ');
  const parsed = parseMeta(metaText);
  const durationMs = parsed.durationMs ?? itemDurationMs(item);
  const thumbnail = extractThumbnail(item.thumbnail, videoId);

  if (videoId) {
    return {
      kind: 'track',
      id: videoId,
      title,
      artist: parsed.artist,
      subtitle: metaText || parsed.artist || '',
      durationMs,
      thumbnail,
      playlistId,
      url: `https://music.youtube.com/watch?v=${videoId}`,
    };
  }

  if (browseId || playlistId) {
    const pageType =
      item.navigationEndpoint?.browseEndpoint
        ?.browseEndpointContextSupportedConfigs?.browseEndpointContextMusicConfig
        ?.pageType ?? '';
    const isAlbum =
      pageType === 'MUSIC_PAGE_TYPE_ALBUM' ||
      browseId?.startsWith('MPREb_') ||
      parsed.kind === 'Album' ||
      parsed.kind === 'EP' ||
      parsed.kind === 'Single';
    const isArtist =
      pageType === 'MUSIC_PAGE_TYPE_ARTIST' || browseId?.startsWith('UC');
    if (isArtist) return null;

    return {
      kind: isAlbum ? 'album' : 'playlist',
      browseId: browseId ?? (playlistId ? `VL${playlistId}` : null),
      playlistId,
      title,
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
    return {
      kind: 'track',
      id: videoId,
      title,
      artist: artist ?? subtitle,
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
  if (pageType === 'MUSIC_PAGE_TYPE_ARTIST') return null;

  const isAlbum =
    pageType === 'MUSIC_PAGE_TYPE_ALBUM' || browseId?.startsWith('MPREb_');

  return {
    kind: isAlbum ? 'album' : 'playlist',
    browseId: browseId ?? `VL${playlistId}`,
    playlistId,
    title,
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
      if (parsed && (parsed.browseId || parsed.playlistId)) {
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
    const parsed = parseListItem(item);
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

  const artistParts = [];
  for (const run of renderer.longBylineText?.runs ??
    renderer.shortBylineText?.runs ??
    []) {
    const text = run.text?.trim();
    if (!text || text === '•' || text === '&' || text === ',') continue;
    if (/^\d{4}$/.test(text)) continue;
    if (run.navigationEndpoint?.browseEndpoint?.browseId?.startsWith('MPREb_')) {
      continue;
    }
    if (artistParts.length < 2) artistParts.push(text);
  }

  const lengthText = textOf(renderer.lengthText).trim();
  const durationMs = DURATION_PATTERN.test(lengthText)
    ? parseTimestamp(lengthText)
    : null;

  return {
    id: videoId,
    title,
    artist: artistParts.join(', ') || textOf(renderer.shortBylineText).trim() || null,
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

export async function searchMusicRich(query) {
  const trimmed = query.trim();
  if (!trimmed) {
    return { topResult: null, songs: [], playlists: [], albums: [] };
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
      const browseId =
        card.title?.runs?.[0]?.navigationEndpoint?.browseEndpoint?.browseId ??
        null;

      if (videoId && title) {
        const { artist, durationMs } = parseMeta(subtitle);
        topResult = {
          kind: 'track',
          id: videoId,
          title,
          artist: artist ?? subtitle,
          subtitle,
          durationMs,
          thumbnail: extractThumbnail(card.thumbnail, videoId),
          url: `https://music.youtube.com/watch?v=${videoId}`,
        };
        seenTracks.add(videoId);
      } else if (browseId && title && !browseId.startsWith('UC')) {
        topResult = {
          kind: browseId.startsWith('MPREb_') ? 'album' : 'playlist',
          browseId,
          playlistId: browseId.startsWith('VL') ? browseId.slice(2) : null,
          title,
          subtitle,
          thumbnail: extractThumbnail(card.thumbnail),
        };
        seenBrowse.add(browseId);
      }

      for (const extra of card.contents ?? []) {
        const item = extra.musicResponsiveListItemRenderer;
        if (!item) continue;
        const parsed = parseListItem(item);
        if (parsed?.kind === 'track' && !seenTracks.has(parsed.id)) {
          seenTracks.add(parsed.id);
          songs.push(parsed);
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
      } else if (parsed.kind === 'album' && parsed.browseId && !seenBrowse.has(parsed.browseId)) {
        seenBrowse.add(parsed.browseId);
        albums.push(parsed);
      } else if (parsed.kind === 'playlist' && parsed.browseId && !seenBrowse.has(parsed.browseId)) {
        seenBrowse.add(parsed.browseId);
        playlists.push(parsed);
      }
    }
  }

  return {
    topResult,
    songs: songs.slice(0, 20),
    albums: albums.slice(0, 12),
    playlists: playlists.slice(0, 12),
  };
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
