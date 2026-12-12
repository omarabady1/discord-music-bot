import {
  AudioPlayerStatus,
  StreamType,
  VoiceConnectionStatus,
  createAudioPlayer,
  createAudioResource,
  entersState,
  joinVoiceChannel,
} from '@discordjs/voice';
import { config } from '../config.js';
import { UserFacingError, describeError } from '../errors.js';
import { log, logError } from '../logger.js';
import { createPcmStream } from './audio.js';
import { entryToTrack, resolveStream } from './youtube.js';
import { getRadioUpNext, startPlaybackHistory } from './youtubeMusic.js';
import { buildIdlePayload, buildPlayerPayload } from '../ui/nowPlaying.js';
import { formatDuration, truncate } from '../utils/time.js';

const MAX_HISTORY = 50;
const PREVIOUS_RESTART_THRESHOLD_MS = 3000;
const MAX_CONSECUTIVE_FAILURES = 3;
const MAX_MISSED_FRAMES = 250;
const DEFAULT_VOLUME = 0.15;
const RADIO_REFILL_THRESHOLD = 5;
const MAX_SEEN_RADIO_IDS = 300;
const HISTORY_START_DELAY_MS = 5_000;
const HISTORY_FLUSH_INTERVAL_MS = 25_000;

function serializeTrack(track) {
  if (!track) return null;
  const artists =
    Array.isArray(track.artists) && track.artists.length > 0
      ? track.artists
      : [];
  return {
    id: track.id ?? null,
    title: track.title,
    artist: track.uploader ?? null,
    artists,
    artistId: track.artistId ?? artists[0]?.id ?? null,
    url: track.url,
    durationMs: track.durationMs ?? null,
    thumbnail: track.thumbnail ?? null,
    isLive: Boolean(track.isLive),
    source: track.source ?? 'manual',
    prefetched: Boolean(track.stream && track.stream.expiresAt > Date.now()),
  };
}

export class GuildPlayer {
  constructor({ guildId, adapterCreator, client, onDestroy, onStateChange }) {
    this.guildId = guildId;
    this.adapterCreator = adapterCreator;
    this.client = client;
    this.onDestroy = onDestroy;
    this.onStateChange = onStateChange;

    this.queue = [];
    this.history = [];
    this.current = null;
    this.textChannel = null;
    this.voiceChannelId = null;

    this.connection = null;
    this.audioProcess = null;
    this.nowPlayingMessage = null;
    this.idleTimer = null;
    this.destroyed = false;
    this.generation = 0;
    this.radioGeneration = 0;
    this.suppressIdle = false;
    this.failures = 0;
    this.loadingTrack = false;

    this.autoplay = true;
    this.saveHistory = true;
    this.historyTimer = null;
    this.historyInterval = null;
    this.activeHistorySession = null;
    this.trackStartedAtMs = null;
    this.pausedAccumulatedMs = 0;
    this.pausedAtMs = null;
    this.radio = {
      seedVideoId: null,
      playlistId: null,
      continuation: null,
      chips: [],
      activeChipLabel: 'All',
      seenIds: new Set(),
      loading: false,
    };

    this.offsetMs = 0;
    this.volume = DEFAULT_VOLUME;
    this.usedCachedStream = false;
    this.retriedCurrentStart = false;
    this.renderChain = Promise.resolve();

    this.audioPlayer = createAudioPlayer({
      behaviors: {
        maxMissedFrames: MAX_MISSED_FRAMES,
      },
    });
    this.audioPlayer.on(AudioPlayerStatus.Idle, (oldState) =>
      this.#onIdle(oldState),
    );
    this.audioPlayer.on(AudioPlayerStatus.Playing, (oldState) => {
      if (this.destroyed || !this.current) return;
      if (oldState.status === AudioPlayerStatus.Buffering) {
        this.trackStartedAtMs = Date.now();
        this.pausedAccumulatedMs = 0;
        this.pausedAtMs = null;
        this.#emitState();
      }
    });
    this.audioPlayer.on('error', (error) => {
      logError(`[${guildId}] audio player error:`, error);
    });

    this.progressTimer = setInterval(() => {
      if (
        this.current &&
        this.audioPlayer.state.status === AudioPlayerStatus.Playing
      ) {
        void this.refreshNowPlaying();
      }
    }, 15_000);
    this.progressTimer.unref?.();
  }

  get isPaused() {
    return (
      this.audioPlayer.state.status === AudioPlayerStatus.Paused ||
      this.audioPlayer.state.status === AudioPlayerStatus.AutoPaused
    );
  }

  get volumePercent() {
    return Math.round(this.volume * 100);
  }

  get positionMs() {
    if (!this.current) return 0;

    const state = this.audioPlayer.state;
    const played =
      state.status === AudioPlayerStatus.Playing ||
      state.status === AudioPlayerStatus.Paused ||
      state.status === AudioPlayerStatus.AutoPaused
        ? (state.playbackDuration ?? 0)
        : 0;

    const position = this.offsetMs + played;
    return this.current.durationMs
      ? Math.min(position, this.current.durationMs)
      : position;
  }

  getSnapshot() {
    const isBuffering =
      this.audioPlayer.state.status === AudioPlayerStatus.Buffering;
    const status = this.destroyed
      ? 'disconnected'
      : this.loadingTrack || isBuffering
        ? 'loading'
        : this.current
          ? this.isPaused
            ? 'paused'
            : 'playing'
          : 'idle';

    return {
      guildId: this.guildId,
      voiceChannelId: this.voiceChannelId,
      textChannelId: this.textChannel?.id ?? null,
      status,
      isPaused: this.isPaused,
      volumePercent: this.volumePercent,
      positionMs: this.positionMs,
      timestamp: Date.now(),
      current: serializeTrack(this.current),
      queue: this.queue.map(serializeTrack),
      historyCount: this.history.length,
      autoplay: this.autoplay,
      saveHistory: this.saveHistory,
      radio: {
        loading: this.radio.loading,
        activeChipLabel: this.radio.activeChipLabel,
        chips: this.radio.chips.map((chip) => ({
          label: chip.label,
          selected: chip.label === this.radio.activeChipLabel,
        })),
      },
    };
  }

  #emitState() {
    this.onStateChange?.(this.guildId, this.getSnapshot());
  }

  async connect(voiceChannel, textChannel = null) {
    if (textChannel) this.setTextChannel(textChannel);
    this.voiceChannelId = voiceChannel.id;

    const existing = this.connection;
    if (existing && existing.state.status !== VoiceConnectionStatus.Destroyed) {
      if (existing.joinConfig.channelId !== voiceChannel.id) {
        existing.rejoin({
          channelId: voiceChannel.id,
          selfDeaf: true,
          selfMute: false,
        });
      }

      await this.#waitUntilReady(existing);
      this.#emitState();
      return;
    }

    let connection;
    try {
      connection = joinVoiceChannel({
        channelId: voiceChannel.id,
        guildId: this.guildId,
        adapterCreator: this.adapterCreator,
        selfDeaf: true,
        selfMute: false,
      });
    } catch (error) {
      throw new UserFacingError(
        `Could not join that voice channel: ${describeError(error)}`,
      );
    }

    this.connection = connection;
    this.#attachConnection(connection);
    await this.#waitUntilReady(connection);
    this.#emitState();
  }

  async #waitUntilReady(connection) {
    try {
      await entersState(connection, VoiceConnectionStatus.Ready, 20_000);
    } catch {
      await this.destroy('I could not join the voice channel.');
      throw new UserFacingError(
        'Could not join the voice channel. Check my Connect and Speak permissions.',
      );
    }
  }

  #attachConnection(connection) {
    connection.on(VoiceConnectionStatus.Disconnected, async () => {
      if (this.destroyed) return;

      try {
        await Promise.race([
          entersState(connection, VoiceConnectionStatus.Signalling, 5_000),
          entersState(connection, VoiceConnectionStatus.Connecting, 5_000),
        ]);
      } catch {
        await this.destroy('I was disconnected from the voice channel.');
      }
    });

    connection.on(VoiceConnectionStatus.Destroyed, () => {
      if (!this.destroyed) {
        void this.destroy('The voice connection was closed.');
      }
    });

    connection.subscribe(this.audioPlayer);
  }

  setTextChannel(channel) {
    if (!channel || this.textChannel?.id === channel.id) return;

    if (this.nowPlayingMessage) {
      const previous = this.nowPlayingMessage;
      this.nowPlayingMessage = null;
      previous
        .edit(buildIdlePayload('I moved the player to another channel.'))
        .catch(() => {});
    }

    this.textChannel = channel;
  }

  enqueue(tracks, { requestedBy, next = false, source = 'manual' } = {}) {
    if (!Array.isArray(tracks) || tracks.length === 0) {
      throw new UserFacingError('There is nothing to queue.');
    }

    for (const track of tracks) {
      track.requestedById = requestedBy?.id ?? null;
      track.source = track.source ?? source;
      if (track.id) this.#markSeen(track.id);
    }

    if (next) {
      this.queue.unshift(...tracks);
    } else if (source === 'manual') {
      const firstRadioIndex = this.queue.findIndex(
        (item) => item.source === 'radio',
      );
      if (firstRadioIndex === -1) {
        this.queue.push(...tracks);
      } else {
        this.queue.splice(firstRadioIndex, 0, ...tracks);
      }
    } else {
      this.queue.push(...tracks);
    }

    this.#clearIdleTimer();

    if (!this.current) {
      this.#advance();
    } else {
      this.#prefetchNext();
      void this.refreshNowPlaying();
      this.#emitState();
    }
  }

  playNow(track, { requestedBy } = {}) {
    if (this.destroyed) return;

    track.requestedById = requestedBy?.id ?? null;
    track.source = track.source ?? 'manual';
    if (track.id) this.#markSeen(track.id);
    this.#remember(this.current);
    void this.#startTrack(track, 0);
  }

  playWithRadio(
    rawTrack,
    { requestedBy, playlistId = null, startRadio = true } = {},
  ) {
    if (this.destroyed) return;

    const track = entryToTrack({ ...rawTrack, source: 'manual' });
    track.requestedById = requestedBy?.id ?? null;

    this.queue = [];
    this.autoplay = Boolean(startRadio);
    this.#resetRadioState(track.id, playlistId);
    if (track.id) this.#markSeen(track.id);
    this.#remember(this.current);

    void this.#startTrack(track, 0);

    if (startRadio && track.id) {
      void this.#seedRadio({
        videoId: track.id,
        playlistId: playlistId ?? `RDAMVM${track.id}`,
      });
    }
  }

  playPlaylist(
    rawTracks,
    { startIndex = 0, requestedBy, enableAutoplay = true } = {},
  ) {
    if (this.destroyed) return;
    if (!Array.isArray(rawTracks) || rawTracks.length === 0) {
      throw new UserFacingError('That playlist has no playable tracks.');
    }

    const index = Math.min(Math.max(0, startIndex), rawTracks.length - 1);
    const tracks = rawTracks.map((item) => {
      const track = entryToTrack({ ...item, source: 'manual' });
      track.requestedById = requestedBy?.id ?? null;
      return track;
    });

    const first = tracks[index];
    const rest = tracks.slice(index + 1);

    this.queue = rest;
    this.autoplay = Boolean(enableAutoplay);
    this.#resetRadioState(first.id, null);
    for (const track of tracks) {
      if (track.id) this.#markSeen(track.id);
    }

    this.#remember(this.current);
    void this.#startTrack(first, 0);
  }

  playQueued(index) {
    if (!Number.isInteger(index) || index < 0 || index >= this.queue.length) {
      throw new UserFacingError('Invalid queue position.');
    }

    const target = this.queue[index];
    this.queue.splice(0, index + 1);
    this.#remember(this.current);
    void this.#startTrack(target, 0);
    return target;
  }

  moveUpcoming(fromIndex, toIndex) {
    if (
      !Number.isInteger(fromIndex) ||
      !Number.isInteger(toIndex) ||
      fromIndex < 0 ||
      toIndex < 0 ||
      fromIndex >= this.queue.length ||
      toIndex >= this.queue.length
    ) {
      throw new UserFacingError('Invalid queue move.');
    }

    if (fromIndex === toIndex) return;

    const [moved] = this.queue.splice(fromIndex, 1);
    this.queue.splice(toIndex, 0, moved);
    this.#prefetchNext();
    void this.refreshNowPlaying();
    this.#emitState();
  }

  clearQueue({ radioOnly = false } = {}) {
    if (radioOnly) {
      this.queue = this.queue.filter((item) => item.source !== 'radio');
    } else {
      this.queue = [];
    }

    this.#prefetchNext();
    void this.refreshNowPlaying();
    this.#emitState();
  }

  setAutoplay(enabled) {
    this.autoplay = Boolean(enabled);
    if (!this.autoplay) {
      this.radioGeneration += 1;
      this.radio.loading = false;
    } else if (this.current) {
      void this.#maybeRefillRadio();
    }
    this.#emitState();
    return this.autoplay;
  }

  setSaveHistory(enabled) {
    this.saveHistory = Boolean(enabled);
    if (!this.saveHistory) {
      this.#clearHistoryTimer();
    } else if (
      this.current?.id &&
      !this.isPaused &&
      this.activeHistorySession?.videoId !== this.current.id
    ) {
      this.#scheduleHistoryReport(this.current, this.generation);
    }
    this.#emitState();
    return this.saveHistory;
  }

  async applyRadioChip(label) {
    if (!this.current?.id) {
      throw new UserFacingError('Start playing a song before tuning radio.');
    }

    const chip = this.radio.chips.find((item) => item.label === label);
    if (!chip) {
      throw new UserFacingError(`Radio filter "${label}" is not available.`);
    }

    this.autoplay = true;
    this.radio.activeChipLabel = chip.label;
    this.queue = this.queue.filter((item) => item.source !== 'radio');
    this.radio.continuation = null;
    this.radio.seenIds = new Set([this.current.id]);
    for (const item of this.queue) {
      if (item.id) this.radio.seenIds.add(item.id);
    }

    this.#emitState();

    await this.#seedRadio({
      videoId: this.current.id,
      playlistId: chip.playlistId ?? `RDAMVM${this.current.id}`,
      params: chip.params,
      preserveChips: true,
    });
  }

  removeUpcoming(position) {
    if (this.queue.length === 0) {
      throw new UserFacingError('The queue is empty.');
    }

    if (
      !Number.isInteger(position) ||
      position < 1 ||
      position > this.queue.length
    ) {
      throw new UserFacingError(
        `Pick a queue position from 1 to ${this.queue.length}.`,
      );
    }

    const [removed] = this.queue.splice(position - 1, 1);
    this.#prefetchNext();
    void this.refreshNowPlaying();
    this.#emitState();
    return removed;
  }

  pause() {
    if (
      !this.current ||
      this.audioPlayer.state.status !== AudioPlayerStatus.Playing
    ) {
      return false;
    }

    const paused = this.audioPlayer.pause();
    if (paused) {
      this.pausedAtMs ??= Date.now();
      void this.refreshNowPlaying();
      this.#emitState();
    }
    return paused;
  }

  resume() {
    if (this.audioPlayer.state.status !== AudioPlayerStatus.Paused) {
      return false;
    }

    const resumed = this.audioPlayer.unpause();
    if (resumed) {
      if (this.pausedAtMs != null) {
        this.pausedAccumulatedMs += Date.now() - this.pausedAtMs;
        this.pausedAtMs = null;
      }
      if (
        this.saveHistory &&
        this.current?.id &&
        this.activeHistorySession?.videoId !== this.current.id
      ) {
        this.#scheduleHistoryReport(this.current, this.generation);
      }
      void this.refreshNowPlaying();
      this.#emitState();
    }
    return resumed;
  }

  togglePause() {
    if (this.isPaused) return this.resume() ? 'resumed' : null;
    return this.pause() ? 'paused' : null;
  }

  setVolume(percent) {
    if (!Number.isFinite(percent)) {
      throw new UserFacingError('Volume must be between 0 and 100.');
    }

    const applied = Math.min(100, Math.max(0, Math.round(percent)));
    this.volume = applied / 100;
    this.audioPlayer.state.resource?.volume?.setVolume(this.volume);
    if (this.current) void this.refreshNowPlaying();
    this.#emitState();
    return applied;
  }

  adjustVolume(delta) {
    return this.setVolume(this.volumePercent + delta);
  }

  seek(targetMs) {
    if (!this.current) throw new UserFacingError('Nothing is playing.');
    if (this.current.isLive) {
      throw new UserFacingError('Live streams cannot be seeked.');
    }

    const duration = this.current.durationMs;
    let position = Math.max(0, Math.round(targetMs));
    if (duration) position = Math.min(position, Math.max(0, duration - 1000));

    void this.#startTrack(this.current, position);
    return position;
  }

  skip() {
    if (!this.current) throw new UserFacingError('Nothing is playing.');

    this.#flushHistorySession({ endedNaturally: false });

    if (this.audioPlayer.state.status === AudioPlayerStatus.Idle) {
      this.current = null;
      this.#advance();
      return;
    }

    this.audioPlayer.stop(true);
  }

  previous() {
    if (!this.current) throw new UserFacingError('Nothing is playing.');

    if (
      this.positionMs > PREVIOUS_RESTART_THRESHOLD_MS ||
      this.history.length === 0
    ) {
      const track = this.current;
      void this.#startTrack(track, 0);
      return { track, restarted: true };
    }

    const previousTrack = this.history.pop();
    const discarded = this.current;
    this.queue.unshift(discarded);
    void this.#startTrack(previousTrack, 0);

    return { track: previousTrack, restarted: false };
  }

  async stop(reason = 'Stopped.') {
    await this.destroy(reason);
  }

  async refreshNowPlaying() {
    if (!this.current || this.destroyed) return;

    const generation = this.generation;

    this.renderChain = this.renderChain
      .then(async () => {
        if (
          this.destroyed ||
          generation !== this.generation ||
          !this.current
        ) {
          return;
        }

        const payload = buildPlayerPayload({
          track: this.current,
          positionMs: this.positionMs,
          paused: this.isPaused,
          queue: this.queue,
          volume: this.volume,
        });

        await this.#render(payload);
      })
      .catch((error) => {
        logError(`[${this.guildId}] could not update the player:`, error);
      });

    await this.renderChain;
  }

  async destroy(reason = 'Player closed.') {
    if (this.destroyed) return;

    this.destroyed = true;
    this.generation += 1;
    this.radioGeneration += 1;
    this.onDestroy?.();

    this.#flushHistorySession();
    this.#killAudio();
    this.#clearIdleTimer();
    clearInterval(this.progressTimer);
    this.progressTimer = null;

    this.queue = [];
    this.history = [];
    this.current = null;
    this.loadingTrack = false;

    this.audioPlayer.stop(true);

    if (this.connection) {
      this.connection.destroy();
      this.connection = null;
    }

    this.#emitState();

    if (this.nowPlayingMessage) {
      const message = this.nowPlayingMessage;
      this.nowPlayingMessage = null;
      await this.renderChain.catch(() => {});
      await message.edit(buildIdlePayload(reason)).catch(() => {});
    }
  }

  #resetRadioState(seedVideoId, playlistId) {
    this.radioGeneration += 1;
    this.radio = {
      seedVideoId: seedVideoId ?? null,
      playlistId: playlistId ?? null,
      continuation: null,
      chips: [],
      activeChipLabel: 'All',
      seenIds: new Set(),
      loading: false,
    };
  }

  #markSeen(videoId) {
    if (!videoId) return;
    this.radio.seenIds.add(videoId);
    while (this.radio.seenIds.size > MAX_SEEN_RADIO_IDS) {
      this.radio.seenIds.delete(this.radio.seenIds.values().next().value);
    }
  }

  async #seedRadio({
    videoId,
    playlistId = null,
    params = null,
    preserveChips = false,
  }) {
    const radioGen = ++this.radioGeneration;
    this.radio.loading = true;
    this.#emitState();

    try {
      const result = await getRadioUpNext({ videoId, playlistId, params });
      if (this.destroyed || radioGen !== this.radioGeneration) return;

      this.radio.seedVideoId = videoId;
      this.radio.playlistId = result.playlistId ?? playlistId;
      this.radio.continuation = result.continuation;

      if (!preserveChips && Array.isArray(result.chips) && result.chips.length > 0) {
        this.radio.chips = result.chips;
        const selected = result.chips.find((c) => c.selected);
        this.radio.activeChipLabel = selected?.label ?? result.chips[0].label;
      }

      const added = [];
      for (const item of result.tracks) {
        if (!item.id || this.radio.seenIds.has(item.id)) continue;
        this.#markSeen(item.id);
        added.push(entryToTrack({ ...item, source: 'radio' }));
      }

      if (added.length > 0) {
        this.queue.push(...added);
        this.#prefetchNext();
        void this.refreshNowPlaying();
      }
    } catch (error) {
      logError(`[${this.guildId}] YouTube Music radio load failed:`, error.message ?? error);
    } finally {
      if (radioGen === this.radioGeneration) {
        this.radio.loading = false;
        this.#emitState();
      }
    }
  }

  async #maybeRefillRadio() {
    if (
      this.destroyed ||
      !this.autoplay ||
      !this.current ||
      this.radio.loading ||
      this.queue.length >= RADIO_REFILL_THRESHOLD
    ) {
      return;
    }

    if (this.radio.continuation) {
      const radioGen = this.radioGeneration;
      const continuation = this.radio.continuation;
      this.radio.loading = true;
      this.#emitState();

      try {
        const result = await getRadioUpNext({ continuation });
        if (this.destroyed || radioGen !== this.radioGeneration) return;

        this.radio.continuation = result.continuation;
        const added = [];
        for (const item of result.tracks) {
          if (!item.id || this.radio.seenIds.has(item.id)) continue;
          this.#markSeen(item.id);
          added.push(entryToTrack({ ...item, source: 'radio' }));
        }

        if (added.length > 0) {
          this.queue.push(...added);
          this.#prefetchNext();
          void this.refreshNowPlaying();
        }
      } catch (error) {
        logError(
          `[${this.guildId}] YouTube Music radio continuation failed:`,
          error.message ?? error,
        );
        this.radio.continuation = null;
      } finally {
        if (radioGen === this.radioGeneration) {
          this.radio.loading = false;
          this.#emitState();
        }
      }
      return;
    }

    if (this.current.id) {
      await this.#seedRadio({
        videoId: this.current.id,
        playlistId: `RDAMVM${this.current.id}`,
      });
    }
  }

  #prefetchNext() {
    const next = this.queue[0];
    if (!next || next.isLive) return;
    if (next.stream && next.stream.expiresAt > Date.now()) return;

    resolveStream(next)
      .then(() => {
        if (!this.destroyed && this.queue[0] === next) {
          this.#emitState();
        }
      })
      .catch(() => {});
  }

  #estimatedPlayedMs({ endedNaturally = false } = {}) {
    const livePos = this.positionMs;
    if (livePos > 0) return livePos;
    if (endedNaturally && this.current?.durationMs) {
      return this.current.durationMs;
    }
    if (this.trackStartedAtMs == null) return this.offsetMs;
    const now = this.pausedAtMs ?? Date.now();
    const elapsed = Math.max(0, now - this.trackStartedAtMs - this.pausedAccumulatedMs);
    const total = this.offsetMs + elapsed;
    return this.current?.durationMs
      ? Math.min(total, this.current.durationMs)
      : total;
  }

  #clearHistoryTimer() {
    if (this.historyTimer) {
      clearTimeout(this.historyTimer);
      this.historyTimer = null;
    }
    if (this.historyInterval) {
      clearInterval(this.historyInterval);
      this.historyInterval = null;
    }
  }

  #flushHistorySession({ endedNaturally = false } = {}) {
    this.#clearHistoryTimer();
    const session = this.activeHistorySession;
    if (!session) return;
    this.activeHistorySession = null;
    const endSec = this.#estimatedPlayedMs({ endedNaturally }) / 1000;
    void session.finish(endSec);
  }

  #scheduleHistoryReport(track, generation) {
    this.#clearHistoryTimer();
    if (!this.saveHistory || !track?.id || track.isLive) return;

    this.historyTimer = setTimeout(async () => {
      this.historyTimer = null;
      if (
        this.destroyed ||
        !this.saveHistory ||
        generation !== this.generation ||
        this.current?.id !== track.id ||
        this.isPaused
      ) {
        return;
      }

      try {
        const currentSec = this.#estimatedPlayedMs() / 1000;
        const session = await startPlaybackHistory(track.id, {
          positionSec: currentSec,
          durationSec: track.durationMs ? track.durationMs / 1000 : null,
        });
        if (
          session &&
          !this.destroyed &&
          generation === this.generation &&
          this.current?.id === track.id
        ) {
          this.activeHistorySession = session;
          this.historyInterval = setInterval(() => {
            if (
              this.destroyed ||
              !this.saveHistory ||
              generation !== this.generation ||
              this.current?.id !== track.id
            ) {
              this.#clearHistoryTimer();
              return;
            }
            if (this.isPaused) return;
            void session.report(this.#estimatedPlayedMs() / 1000);
          }, HISTORY_FLUSH_INTERVAL_MS);
          this.historyInterval.unref?.();

          log(
            `[${this.guildId}] tracking "${track.title}" in YouTube Music history`,
          );
        }
      } catch (error) {
        logError(
          `[${this.guildId}] failed to report YouTube Music history:`,
          error.message ?? error,
        );
      }
    }, HISTORY_START_DELAY_MS);
    this.historyTimer.unref?.();
  }

  #onIdle(oldState) {
    if (this.destroyed) return;

    if (this.suppressIdle) {
      this.suppressIdle = false;
      return;
    }

    if (
      oldState?.status === AudioPlayerStatus.Buffering &&
      this.current &&
      this.usedCachedStream &&
      !this.retriedCurrentStart
    ) {
      log(
        `[${this.guildId}] stream buffering failed for "${this.current.title}", refreshing stream URL`,
      );
      this.current.stream = null;
      void this.#startTrack(this.current, this.offsetMs, { retried: true });
      return;
    }

    this.#advance({ endedNaturally: true });
  }

  #advance({ endedNaturally = false } = {}) {
    this.#flushHistorySession({ endedNaturally });
    this.generation += 1;
    this.#killAudio();

    const previousTrack = this.current;
    this.#remember(previousTrack);
    this.current = null;

    const next = this.queue.shift();
    if (!next) {
      if (this.autoplay && previousTrack?.id) {
        void this.#advanceFromRadio(previousTrack.id);
        return;
      }
      void this.#finish();
      return;
    }

    void this.#startTrack(next, 0);
  }

  async #advanceFromRadio(seedVideoId) {
    const generation = this.generation;
    await this.#seedRadio({
      videoId: seedVideoId,
      playlistId: `RDAMVM${seedVideoId}`,
    });
    if (this.destroyed || generation !== this.generation) return;

    const next = this.queue.shift();
    if (!next) {
      void this.#finish();
      return;
    }

    void this.#startTrack(next, 0);
  }

  #remember(track) {
    if (!track) return;
    this.history.push(track);
    if (this.history.length > MAX_HISTORY) this.history.shift();
  }

  async #startTrack(track, offsetMs, { retried = false } = {}) {
    const isSameTrackSeek =
      this.current?.id && track?.id && this.current.id === track.id;
    if (!isSameTrackSeek) {
      this.#flushHistorySession();
    } else {
      this.#clearHistoryTimer();
    }

    const generation = ++this.generation;
    const usedCachedStream = Boolean(
      track.stream && track.stream.expiresAt > Date.now(),
    );

    this.current = track;
    this.offsetMs = offsetMs;
    this.usedCachedStream = usedCachedStream;
    this.retriedCurrentStart = retried;
    this.loadingTrack = true;
    this.#clearIdleTimer();
    this.#killAudio();
    this.#silence();
    this.#emitState();

    try {
      const stream = await resolveStream(track);
      if (this.destroyed || generation !== this.generation) return;

      const pcm = createPcmStream({
        url: stream.url,
        headers: stream.headers,
        seekMs: offsetMs,
      });

      this.audioProcess = pcm;

      const resource = createAudioResource(pcm.stream, {
        inputType: StreamType.Raw,
        inlineVolume: true,
        metadata: track,
      });
      resource.volume?.setVolume(this.volume);
      resource.playStream.once('close', () => pcm.kill());

      this.audioPlayer.play(resource);
      this.failures = 0;
      this.loadingTrack = false;
      this.trackStartedAtMs = Date.now();
      this.pausedAccumulatedMs = 0;
      this.pausedAtMs = null;

      if (this.activeHistorySession?.videoId !== track.id) {
        this.#scheduleHistoryReport(track, generation);
      }
      this.#prefetchNext();
      void this.#maybeRefillRadio();
      this.#emitState();
      log(
        `[${this.guildId}] playing "${track.title}" at ${formatDuration(offsetMs)}`,
      );
      await this.refreshNowPlaying();
    } catch (error) {
      if (this.destroyed || generation !== this.generation) return;

      logError(`[${this.guildId}] failed to play "${track.title}":`, error);

      this.failures += 1;
      this.loadingTrack = false;
      this.#killAudio();
      this.current = null;
      this.#emitState();

      const notice = `⚠️ Skipping **${truncate(track.title, 80)}** — ${describeError(error)}`;

      if (this.failures >= MAX_CONSECUTIVE_FAILURES) {
        this.queue = [];
        void this.#notify(notice);
        await this.#finish('Stopped after several tracks failed to play.');
        return;
      }

      void this.#notify(notice);
      this.#advance();
    }
  }

  #silence() {
    this.suppressIdle = true;
    const stopped = this.audioPlayer.stop(true);
    if (!stopped) this.suppressIdle = false;
  }

  async #finish(message) {
    if (this.destroyed) return;

    this.current = null;
    this.loadingTrack = false;
    this.failures = 0;
    this.#emitState();
    await this.#renderIdle(
      message ?? 'Queue finished. Add more songs with `/play` or the web remote.',
    );
    this.#scheduleIdleDisconnect();
  }

  async #render(payload) {
    if (!this.textChannel?.isTextBased()) return;

    if (this.nowPlayingMessage) {
      try {
        await this.nowPlayingMessage.edit(payload);
        return;
      } catch {
        this.nowPlayingMessage = null;
      }
    }

    try {
      this.nowPlayingMessage = await this.textChannel.send(payload);
    } catch (error) {
      logError(`[${this.guildId}] could not send the player message:`, error);
    }
  }

  async #renderIdle(message) {
    if (!this.nowPlayingMessage || this.current) return;

    this.renderChain = this.renderChain
      .then(async () => {
        if (this.destroyed || this.current || !this.nowPlayingMessage) return;

        try {
          await this.nowPlayingMessage.edit(buildIdlePayload(message));
        } catch {
          this.nowPlayingMessage = null;
        }
      })
      .catch(() => {});

    await this.renderChain;
  }

  async #notify(content) {
    if (!this.textChannel?.isTextBased()) return;
    await this.textChannel.send({ content }).catch(() => {});
  }

  #scheduleIdleDisconnect() {
    if (this.destroyed || config.idleDisconnectMs <= 0) return;

    this.#clearIdleTimer();
    this.idleTimer = setTimeout(() => {
      if (this.destroyed || this.current) return;
      void this.destroy('Left the voice channel after being idle.');
    }, config.idleDisconnectMs);

    this.idleTimer.unref?.();
  }

  #clearIdleTimer() {
    if (this.idleTimer) {
      clearTimeout(this.idleTimer);
      this.idleTimer = null;
    }
  }

  #killAudio() {
    if (!this.audioProcess) return;
    const audio = this.audioProcess;
    this.audioProcess = null;
    audio.kill();
  }
}
