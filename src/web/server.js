import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocket, WebSocketServer } from 'ws';
import { config } from '../config.js';
import { UserFacingError, describeError } from '../errors.js';
import { log, logError } from '../logger.js';
import { entryToTrack } from '../music/youtube.js';
import {
  getArtist,
  getAuthStatus,
  getHistory,
  getHome,
  getLibraryPlaylists,
  getPlaylist,
  getRadioUpNext,
  getSearchSuggestions,
  resolveArtistByName,
  searchMusicRich,
  setLikeStatus,
} from '../music/youtubeMusic.js';

const PUBLIC_DIR = fileURLToPath(new URL('./public', import.meta.url));
const SESSION_COOKIE = 'ytm_remote_session';
const SESSION_SECRET = randomBytes(32);
const MAX_BODY_BYTES = 1024 * 1024;

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
};

function signSession() {
  return createHmac('sha256', SESSION_SECRET)
    .update(config.webPassword ?? '')
    .digest('hex');
}

function safeCompare(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

function parseCookies(header) {
  const map = new Map();
  if (!header) return map;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    map.set(part.slice(0, idx).trim(), decodeURIComponent(part.slice(idx + 1).trim()));
  }
  return map;
}

function isAuthorized(req) {
  if (!config.webPassword) return true;

  const authHeader = req.headers.authorization;
  if (authHeader?.startsWith('Bearer ')) {
    const token = authHeader.slice(7).trim();
    if (safeCompare(token, config.webPassword)) return true;
  }

  const cookies = parseCookies(req.headers.cookie);
  const session = cookies.get(SESSION_COOKIE);
  if (session && safeCompare(session, signSession())) return true;

  return false;
}

function sendJson(res, status, data, extraHeaders = {}) {
  const payload = JSON.stringify(data);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    ...extraHeaders,
  });
  res.end(payload);
}

async function readJsonBody(req) {
  const chunks = [];
  let total = 0;

  for await (const chunk of req) {
    total += chunk.length;
    if (total > MAX_BODY_BYTES) {
      throw new UserFacingError('Request body too large.');
    }
    chunks.push(chunk);
  }

  if (chunks.length === 0) return {};
  const text = Buffer.concat(chunks).toString('utf8').trim();
  if (!text) return {};

  try {
    return JSON.parse(text);
  } catch {
    throw new UserFacingError('Invalid JSON request body.');
  }
}

async function serveStatic(res, pathname) {
  const target = pathname === '/' ? '/index.html' : pathname;
  const resolved = path.resolve(PUBLIC_DIR, `.${target}`);
  if (!resolved.startsWith(PUBLIC_DIR)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }

  try {
    const content = await readFile(resolved);
    const ext = path.extname(resolved).toLowerCase();
    res.writeHead(200, {
      'content-type': MIME_TYPES[ext] ?? 'application/octet-stream',
      'cache-control': 'no-cache',
    });
    res.end(content);
  } catch {
    if (!path.extname(target)) {
      const html = await readFile(path.join(PUBLIC_DIR, 'index.html'));
      res.writeHead(200, {
        'content-type': 'text/html; charset=utf-8',
        'cache-control': 'no-cache',
      });
      res.end(html);
      return;
    }
    res.writeHead(404);
    res.end('Not found');
  }
}

async function ensurePlayer(players, guildId, voiceChannelId) {
  const existing = players.get(guildId);
  if (existing && (!voiceChannelId || existing.voiceChannelId === voiceChannelId)) {
    return existing;
  }

  let targetChannelId = voiceChannelId;
  if (!targetChannelId) {
    const guildInfo = players.listGuilds().find((g) => g.id === guildId);
    const occupied = guildInfo?.voiceChannels.find((vc) => vc.members.length > 0);
    targetChannelId = occupied?.id ?? guildInfo?.voiceChannels[0]?.id ?? null;
  }

  if (!targetChannelId) {
    throw new UserFacingError(
      'Pick a Discord voice channel first so the bot knows where to join.',
    );
  }

  return players.getOrCreateForVoiceChannel(guildId, targetChannelId);
}

export function startWebServer({ players }) {
  if (!config.webPort) {
    log('Web remote disabled (WEB_PORT=0).');
    return null;
  }

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`);
    const pathname = url.pathname;
    const method = req.method ?? 'GET';

    if (!pathname.startsWith('/api/')) {
      if (method !== 'GET' && method !== 'HEAD') {
        res.writeHead(405);
        res.end();
        return;
      }
      await serveStatic(res, pathname);
      return;
    }

    try {
      if (pathname === '/api/auth/status' && method === 'GET') {
        sendJson(res, 200, {
          required: Boolean(config.webPassword),
          authenticated: isAuthorized(req),
        });
        return;
      }

      if (pathname === '/api/auth/login' && method === 'POST') {
        const body = await readJsonBody(req);
        if (!config.webPassword || safeCompare(String(body.password ?? ''), config.webPassword)) {
          const cookie = config.webPassword
            ? `${SESSION_COOKIE}=${encodeURIComponent(signSession())}; HttpOnly; SameSite=Lax; Path=/`
            : null;
          sendJson(
            res,
            200,
            { authenticated: true },
            cookie ? { 'set-cookie': cookie } : {},
          );
          return;
        }
        sendJson(res, 401, { error: 'Incorrect password.' });
        return;
      }

      if (pathname === '/api/auth/logout' && method === 'POST') {
        sendJson(
          res,
          200,
          { authenticated: false },
          { 'set-cookie': `${SESSION_COOKIE}=; Max-Age=0; HttpOnly; SameSite=Lax; Path=/` },
        );
        return;
      }

      if (!isAuthorized(req)) {
        sendJson(res, 401, { error: 'Authentication required.' });
        return;
      }

      if (pathname === '/api/state' && method === 'GET') {
        const ytmAuth = await getAuthStatus();
        sendJson(res, 200, { guilds: players.listGuilds(), ytmAuth });
        return;
      }

      if (pathname === '/api/ytm/home' && method === 'GET') {
        const continuation = url.searchParams.get('continuation') || null;
        const data = await getHome({ continuation });
        sendJson(res, 200, data);
        return;
      }

      if (pathname === '/api/ytm/library' && method === 'GET') {
        const playlists = await getLibraryPlaylists();
        sendJson(res, 200, { playlists });
        return;
      }

      if (pathname === '/api/ytm/history' && method === 'GET') {
        const groups = await getHistory();
        sendJson(res, 200, { groups });
        return;
      }

      if (pathname.startsWith('/api/ytm/playlist/') && method === 'GET') {
        const browseId = decodeURIComponent(pathname.slice('/api/ytm/playlist/'.length));
        const continuation = url.searchParams.get('continuation') || null;
        const data = await getPlaylist(browseId, { continuation });
        sendJson(res, 200, data);
        return;
      }

      if (pathname === '/api/ytm/suggestions' && method === 'GET') {
        const query = url.searchParams.get('q') ?? '';
        const data = await getSearchSuggestions(query);
        sendJson(res, 200, data);
        return;
      }

      if (pathname === '/api/ytm/search' && method === 'GET') {
        const query = url.searchParams.get('q') ?? '';
        const data = await searchMusicRich(query);
        sendJson(res, 200, data);
        return;
      }

      if (pathname === '/api/ytm/artist/resolve' && method === 'GET') {
        const name = url.searchParams.get('name') ?? '';
        const artist = await resolveArtistByName(name);
        sendJson(res, 200, { artist });
        return;
      }

      if (pathname.startsWith('/api/ytm/artist/') && method === 'GET') {
        const browseId = decodeURIComponent(
          pathname.slice('/api/ytm/artist/'.length),
        );
        const data = await getArtist(browseId);
        sendJson(res, 200, data);
        return;
      }

      if (pathname === '/api/ytm/like' && method === 'POST') {
        const body = await readJsonBody(req);
        if (!body.videoId) throw new UserFacingError('Missing videoId.');
        const status = ['LIKE', 'DISLIKE', 'INDIFFERENT'].includes(body.status)
          ? body.status
          : 'LIKE';
        const result = await setLikeStatus(body.videoId, status);
        sendJson(res, 200, result);
        return;
      }

      const guildMatch = pathname.match(/^\/api\/guilds\/([^/]+)\/(.+)$/);
      if (guildMatch) {
        const guildId = decodeURIComponent(guildMatch[1]);
        const route = guildMatch[2];

        if (route === 'connect' && method === 'POST') {
          const body = await readJsonBody(req);
          if (!body.voiceChannelId) {
            throw new UserFacingError('Choose a voice channel to join.');
          }
          const player = await players.getOrCreateForVoiceChannel(
            guildId,
            body.voiceChannelId,
            body.textChannelId ?? null,
          );
          sendJson(res, 200, { player: player.getSnapshot() });
          return;
        }

        if (route === 'play' && method === 'POST') {
          const body = await readJsonBody(req);
          const player = await ensurePlayer(players, guildId, body.voiceChannelId);

          if (body.radioSeed?.playlistId || body.radioSeed?.videoId) {
            const radio = await getRadioUpNext({
              videoId: body.radioSeed.videoId ?? null,
              playlistId: body.radioSeed.playlistId ?? null,
              params: body.radioSeed.params ?? null,
            });
            player.playPlaylist(radio.tracks, {
              startIndex: 0,
              enableAutoplay: body.enableAutoplay !== false,
            });
          } else if (body.browseId) {
            const playlist = await getPlaylist(body.browseId);
            player.playPlaylist(playlist.tracks, {
              startIndex: Number.isInteger(body.startIndex) ? body.startIndex : 0,
              enableAutoplay: body.enableAutoplay !== false,
            });
          } else if (Array.isArray(body.tracks) && body.tracks.length > 0) {
            player.playPlaylist(body.tracks, {
              startIndex: Number.isInteger(body.startIndex) ? body.startIndex : 0,
              enableAutoplay: body.enableAutoplay !== false,
            });
          } else if (body.track) {
            player.playWithRadio(body.track, {
              playlistId: body.playlistId ?? body.track.playlistId ?? null,
              startRadio: body.radio !== false,
            });
          } else {
            throw new UserFacingError('Nothing to play.');
          }

          sendJson(res, 200, { player: player.getSnapshot() });
          return;
        }

        if (route === 'queue' && method === 'POST') {
          const body = await readJsonBody(req);
          const player = await ensurePlayer(players, guildId, body.voiceChannelId);
          const rawList = Array.isArray(body.tracks)
            ? body.tracks
            : body.track
              ? [body.track]
              : [];
          const tracks = rawList.map((item) =>
            entryToTrack({ ...item, source: 'manual' }),
          );
          player.enqueue(tracks, { next: Boolean(body.next), source: 'manual' });
          sendJson(res, 200, { player: player.getSnapshot() });
          return;
        }

        const player = players.get(guildId);
        if (!player) {
          throw new UserFacingError('Bot is not connected to a voice channel in this server.');
        }

        if (route === 'queue/play' && method === 'POST') {
          const body = await readJsonBody(req);
          player.playQueued(Number(body.index));
          sendJson(res, 200, { player: player.getSnapshot() });
          return;
        }

        if (route === 'queue/move' && method === 'POST') {
          const body = await readJsonBody(req);
          player.moveUpcoming(Number(body.from), Number(body.to));
          sendJson(res, 200, { player: player.getSnapshot() });
          return;
        }

        if (route === 'queue/clear' && method === 'POST') {
          const body = await readJsonBody(req);
          player.clearQueue({ radioOnly: Boolean(body.radioOnly) });
          sendJson(res, 200, { player: player.getSnapshot() });
          return;
        }

        const removeMatch = route.match(/^queue\/(\d+)$/);
        if (removeMatch && method === 'DELETE') {
          const index = Number.parseInt(removeMatch[1], 10);
          player.removeUpcoming(index + 1);
          sendJson(res, 200, { player: player.getSnapshot() });
          return;
        }

        if (route === 'control' && method === 'POST') {
          const body = await readJsonBody(req);
          switch (body.action) {
            case 'toggle':
              player.togglePause();
              break;
            case 'pause':
              player.pause();
              break;
            case 'resume':
              player.resume();
              break;
            case 'next':
              player.skip();
              break;
            case 'previous':
              player.previous();
              break;
            case 'seek':
              player.seek(Number(body.value));
              break;
            case 'volume':
              player.setVolume(Number(body.value));
              break;
            case 'autoplay':
              player.setAutoplay(Boolean(body.value));
              break;
            case 'saveHistory':
              player.setSaveHistory(Boolean(body.value));
              break;
            case 'radioChip':
              await player.applyRadioChip(String(body.value ?? ''));
              break;
            case 'stop':
              await player.stop('Stopped from the web remote.');
              sendJson(res, 200, { player: null });
              return;
            default:
              throw new UserFacingError(`Unknown action: ${body.action}`);
          }

          sendJson(res, 200, { player: player.getSnapshot() });
          return;
        }
      }

      sendJson(res, 404, { error: 'Not found.' });
    } catch (error) {
      if (error instanceof UserFacingError) {
        sendJson(res, 400, { error: error.message });
        return;
      }

      logError(`Web API error (${method} ${pathname}):`, error);
      sendJson(res, 500, { error: describeError(error) });
    }
  });

  const wss = new WebSocketServer({ noServer: true });

  server.on('upgrade', (req, socket, head) => {
    const url = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`);
    if (url.pathname !== '/ws' || !isAuthorized(req)) {
      socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
      socket.destroy();
      return;
    }

    wss.handleUpgrade(req, socket, head, (ws) => {
      wss.emit('connection', ws, req);
    });
  });

  wss.on('connection', async (ws) => {
    ws.isAlive = true;
    ws.on('pong', () => {
      ws.isAlive = true;
    });

    try {
      const ytmAuth = await getAuthStatus();
      ws.send(
        JSON.stringify({
          type: 'init',
          guilds: players.listGuilds(),
          ytmAuth,
        }),
      );
    } catch {
      // Socket closed before init finished.
    }
  });

  const unsubscribe = players.subscribe((event) => {
    const payload = JSON.stringify(event);
    for (const client of wss.clients) {
      if (client.readyState === WebSocket.OPEN) {
        client.send(payload);
      }
    }
  });

  const heartbeat = setInterval(() => {
    for (const client of wss.clients) {
      if (!client.isAlive) {
        client.terminate();
        continue;
      }
      client.isAlive = false;
      client.ping();
    }
  }, 30_000);
  heartbeat.unref?.();

  server.listen(config.webPort, config.webHost, () => {
    const displayHost =
      config.webHost === '0.0.0.0' ? 'localhost' : config.webHost;
    log(`Web remote listening at http://${displayHost}:${config.webPort}`);
  });

  server.on('error', (error) => {
    logError('Web remote server error:', error.message ?? error);
  });

  return {
    server,
    close() {
      unsubscribe();
      clearInterval(heartbeat);
      for (const client of wss.clients) client.terminate();
      wss.close();
      server.close();
      server.closeAllConnections?.();
    },
  };
}
