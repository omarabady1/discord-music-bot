import { logError } from '../logger.js';
import { entryToTrack } from './youtube.js';
import { getLatestPlayed } from './youtubeMusic.js';

const POLL_INTERVAL_MS = 5_000;
const MAX_CONSECUTIVE_FAILURES = 6;

export class YouTubeMusicSync {
  #timer = null;
  #stopped = false;
  #failures = 0;
  #lastVideoId = null;

  constructor({ player, requestedBy, onFail }) {
    this.player = player;
    this.requestedBy = requestedBy;
    this.onFail = onFail;
  }

  start(latest) {
    this.#play(latest);
    this.#schedule();
  }

  stop() {
    this.#stopped = true;
    clearTimeout(this.#timer);
    this.#timer = null;
  }

  #play({ videoId, title }) {
    this.#lastVideoId = videoId;
    this.player.playNow(entryToTrack({ id: videoId, title }), {
      requestedBy: this.requestedBy,
    });
  }

  #schedule() {
    if (this.#stopped) return;
    this.#timer = setTimeout(() => void this.#poll(), POLL_INTERVAL_MS);
    this.#timer.unref?.();
  }

  async #poll() {
    try {
      const latest = await getLatestPlayed();
      this.#failures = 0;
      if (!this.#stopped && latest.videoId !== this.#lastVideoId) {
        this.#play(latest);
      }
    } catch (error) {
      if (this.#stopped) return;

      this.#failures += 1;
      logError(
        `[${this.player.guildId}] YouTube Music sync check failed:`,
        error.message ?? error,
      );

      if (this.#failures >= MAX_CONSECUTIVE_FAILURES) {
        this.onFail(error);
        return;
      }
    }

    this.#schedule();
  }
}
