import 'dotenv/config';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { projectRoot } from './paths.js';

const idleMinutes = Number.parseInt(
  process.env.IDLE_DISCONNECT_MINUTES ?? '5',
  10,
);

const webPortRaw = Number.parseInt(process.env.WEB_PORT ?? '3000', 10);

const defaultCookiesPath = path.join(projectRoot, 'cookies.txt');
const configuredYtmCookies = process.env.YTMUSIC_COOKIES_FILE?.trim() || null;

export const config = {
  token: process.env.DISCORD_TOKEN?.trim() ?? '',
  youtubeMusicApiKey: process.env.YOUTUBE_MUSIC_API_KEY?.trim() ?? '',
  cookiesFile: process.env.YTDLP_COOKIES_FILE?.trim() || null,
  youtubeMusicCookiesFile:
    configuredYtmCookies ??
    (existsSync(defaultCookiesPath) ? defaultCookiesPath : null),
  idleDisconnectMs:
    Number.isFinite(idleMinutes) && idleMinutes >= 0
      ? idleMinutes * 60_000
      : 5 * 60_000,
  maxPlaylistItems: 100,
  webPort: Number.isFinite(webPortRaw) && webPortRaw >= 0 ? webPortRaw : 3000,
  webHost: process.env.WEB_HOST?.trim() || '127.0.0.1',
  webPassword: process.env.WEB_PASSWORD?.trim() || null,
};
