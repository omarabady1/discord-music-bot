const state = {
  guilds: [],
  selectedGuildId: localStorage.getItem('selectedGuildId') || null,
  ytmAuth: { authenticated: false, reason: null },
  view: 'home',
  playlistBrowseId: null,
  searchQuery: '',
  home: { shelves: [], continuation: null, loaded: false },
  library: { playlists: [], loaded: false },
  history: { groups: [], loaded: false },
  playlistCache: new Map(),
  likedIds: new Set(),
  seeking: false,
  lastVolumeBeforeMute: 15,
  ws: null,
  dragIndex: null,
};

const el = {
  authGate: document.getElementById('auth-gate'),
  authForm: document.getElementById('auth-form'),
  authPassword: document.getElementById('auth-password'),
  authError: document.getElementById('auth-error'),
  wsIndicator: document.getElementById('ws-indicator'),
  guildSelect: document.getElementById('guild-select'),
  voiceChannels: document.getElementById('voice-channels'),
  disconnectBtn: document.getElementById('disconnect-btn'),
  ytmBanner: document.getElementById('ytm-auth-banner'),
  searchForm: document.getElementById('search-form'),
  searchInput: document.getElementById('search-input'),
  themeToggleBtn: document.getElementById('theme-toggle-btn'),
  themeSunIcon: document.getElementById('theme-sun-icon'),
  themeMoonIcon: document.getElementById('theme-moon-icon'),
  themeCycloramaIcon: document.getElementById('theme-cyclorama-icon'),
  themeToggleLabel: document.getElementById('theme-toggle-label'),
  themeMenu: document.getElementById('theme-menu'),
  themeControl: document.querySelector('.theme-control'),
  sidebarListeners: document.getElementById('sidebar-listeners'),
  mainContent: document.getElementById('main-content'),
  queueDock: document.getElementById('queue-dock'),
  queueCount: document.getElementById('queue-count'),
  mobileQueueCount: document.getElementById('mobile-queue-count'),
  queueList: document.getElementById('queue-list'),
  clearQueueBtn: document.getElementById('clear-queue-btn'),
  autoplayToggle: document.getElementById('autoplay-toggle'),
  historyToggle: document.getElementById('history-toggle'),
  radioChips: document.getElementById('radio-chips'),
  nowArt: document.getElementById('now-art'),
  nowArtImg: document.getElementById('now-art-img'),
  nowTitle: document.getElementById('now-title'),
  nowArtist: document.getElementById('now-artist'),
  likeBtn: document.getElementById('like-btn'),
  prevBtn: document.getElementById('prev-btn'),
  playPauseBtn: document.getElementById('play-pause-btn'),
  playIcon: document.getElementById('play-icon'),
  pauseIcon: document.getElementById('pause-icon'),
  loadingSpinner: document.getElementById('loading-spinner'),
  nextBtn: document.getElementById('next-btn'),
  seekSlider: document.getElementById('seek-slider'),
  seekFill: document.getElementById('seek-fill'),
  timeCurrent: document.getElementById('time-current'),
  timeTotal: document.getElementById('time-total'),
  muteBtn: document.getElementById('mute-btn'),
  volumeSlider: document.getElementById('volume-slider'),
  volumeFill: document.getElementById('volume-fill'),
  volumeValue: document.getElementById('volume-value'),
  toastContainer: document.getElementById('toast-container'),
  sidebar: document.querySelector('.sidebar'),
  mobileVoiceBtn: document.getElementById('mobile-voice-btn'),
  mobileQueueBtn: document.getElementById('mobile-queue-btn'),
  closeQueueBtn: document.getElementById('close-queue-btn'),
};

const THEME_LABELS = {
  dark: 'Deep Dive',
  light: 'Blueprint',
  cyclorama: 'Cyclorama',
};

function currentTheme() {
  const mode = document.documentElement.dataset.theme;
  return Object.hasOwn(THEME_LABELS, mode) ? mode : 'dark';
}

function setThemeMenuOpen(open) {
  if (!el.themeMenu || !el.themeToggleBtn) return;
  el.themeMenu.classList.toggle('hidden', !open);
  el.themeToggleBtn.setAttribute('aria-expanded', String(open));
}

function applyTheme(mode) {
  const next = Object.hasOwn(THEME_LABELS, mode) ? mode : 'dark';
  document.documentElement.dataset.theme = next;
  localStorage.setItem('themeMode', next);
  el.themeMoonIcon?.classList.toggle('hidden', next !== 'dark');
  el.themeSunIcon?.classList.toggle('hidden', next !== 'light');
  el.themeCycloramaIcon?.classList.toggle('hidden', next !== 'cyclorama');
  if (el.themeToggleLabel) {
    el.themeToggleLabel.textContent = THEME_LABELS[next];
  }
  el.themeToggleBtn?.setAttribute(
    'aria-label',
    `Theme: ${THEME_LABELS[next]}. Choose theme`,
  );
  if (el.themeMenu) {
    for (const option of el.themeMenu.querySelectorAll('[data-theme-choice]')) {
      const isSelected = option.dataset.themeChoice === next;
      option.classList.toggle('active', isSelected);
      option.setAttribute('aria-checked', String(isSelected));
    }
  }
  renderVoicePanel();
  if (state.view === 'home') {
    renderHomeSpotlight();
  }
}

function formatTime(ms) {
  if (!Number.isFinite(ms) || ms < 0) return '0:00';
  const totalSeconds = Math.floor(ms / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  if (hours > 0) {
    return `${hours}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
  }
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}

function escapeHtml(str) {
  return String(str ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function toast(message, { error = false } = {}) {
  const node = document.createElement('div');
  node.className = `toast${error ? ' error' : ''}`;
  node.textContent = message;
  el.toastContainer.appendChild(node);
  setTimeout(() => node.remove(), 3200);
}

async function api(path, { method = 'GET', body } = {}) {
  const res = await fetch(path, {
    method,
    headers: body ? { 'content-type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
  });

  if (res.status === 401) {
    el.authGate.classList.remove('hidden');
    throw new Error('Authentication required.');
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data;
}

function activeGuild() {
  if (!state.guilds.length) return null;
  const found = state.guilds.find((g) => g.id === state.selectedGuildId);
  if (found) return found;
  const connected = state.guilds.find((g) => g.connectedChannelId);
  const occupied = state.guilds.find((g) =>
    g.voiceChannels.some((vc) => vc.members.length > 0),
  );
  const picked = connected ?? occupied ?? state.guilds[0];
  state.selectedGuildId = picked.id;
  localStorage.setItem('selectedGuildId', picked.id);
  return picked;
}

function activePlayer() {
  return activeGuild()?.player ?? null;
}

function interpolatedPositionMs(player) {
  if (!player?.current) return 0;
  if (player.isPaused || player.status !== 'playing') {
    return player.positionMs ?? 0;
  }
  const elapsed = Math.max(0, Date.now() - (player.timestamp ?? Date.now()));
  const pos = (player.positionMs ?? 0) + elapsed;
  return player.current.durationMs ? Math.min(pos, player.current.durationMs) : pos;
}

function setPlayerSnapshot(guildId, snapshot) {
  const guild = state.guilds.find((g) => g.id === guildId);
  if (!guild) return;
  const prevTrackId = guild.player?.current?.id ?? null;
  const nextTrackId = snapshot?.current?.id ?? null;
  if (nextTrackId && nextTrackId !== prevTrackId) {
    state.history.loaded = false;
  }
  guild.player = snapshot;
  guild.connectedChannelId = snapshot?.voiceChannelId ?? null;
  if (guild.id === activeGuild()?.id) {
    renderVoicePanel();
    renderTransport();
    renderQueueDock();
    renderHomeSpotlight();
    highlightPlayingRows();
  }
}

/* ---------- WebSocket ---------- */

function connectWs() {
  const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
  const ws = new WebSocket(`${proto}//${location.host}/ws`);
  state.ws = ws;

  ws.addEventListener('open', () => {
    el.wsIndicator.textContent = 'Live';
    el.wsIndicator.title = 'Connected live to Discord bot';
    el.wsIndicator.className = 'ws-pill live';
  });

  ws.addEventListener('message', (event) => {
    let msg;
    try {
      msg = JSON.parse(event.data);
    } catch {
      return;
    }

    if (msg.type === 'init') {
      state.guilds = msg.guilds ?? [];
      state.ytmAuth = msg.ytmAuth ?? state.ytmAuth;
      renderYtmBanner();
      renderVoicePanel();
      renderTransport();
      renderQueueDock();
      renderHomeSpotlight();
      highlightPlayingRows();
    } else if (msg.type === 'guilds') {
      state.guilds = msg.guilds ?? [];
      renderVoicePanel();
      renderTransport();
      renderQueueDock();
      renderHomeSpotlight();
    } else if (msg.type === 'player') {
      setPlayerSnapshot(msg.guildId, msg.player);
    }
  });

  ws.addEventListener('close', () => {
    el.wsIndicator.textContent = 'Syncing';
    el.wsIndicator.title = 'Reconnecting to Discord bot...';
    el.wsIndicator.className = 'ws-pill offline';
    setTimeout(connectWs, 2000);
  });
}

/* ---------- Rendering: Sidebar & Voice ---------- */

function renderYtmBanner() {
  if (state.ytmAuth?.authenticated) {
    el.ytmBanner.classList.add('hidden');
    return;
  }
  el.ytmBanner.classList.remove('hidden');
  el.ytmBanner.textContent =
    state.ytmAuth?.reason ||
    'Add cookies.txt to personalize recommendations and load your Library.';
}

function renderSidebarListeners(guild) {
  if (!el.sidebarListeners) return;

  if (!guild) {
    el.sidebarListeners.innerHTML = '';
    return;
  }

  const connectedVc = guild.voiceChannels?.find((vc) => vc.id === guild.connectedChannelId) ?? null;
  const occupiedVc = guild.voiceChannels?.find((vc) => vc.members.length > 0) ?? null;
  const targetVc = connectedVc ?? occupiedVc ?? guild.voiceChannels?.[0] ?? null;

  const members = targetVc?.members ?? [];
  const visibleMembers = members.slice(0, 4);
  const extraCount = members.length > 4 ? members.length - 4 : 0;

  const listenersHtml = visibleMembers.length
    ? visibleMembers
        .map((m, i) => {
          const pal = listenerChipPalette(m.name || 'Listener', i);
          const initial = (m.name || '?').trim().charAt(0).toUpperCase();
          return `
            <span class="listener-chip" style="background:${pal.bg};color:${pal.fg}">
              <span class="listener-initial" style="background:${pal.badgeBg};color:${pal.fg}">${escapeHtml(initial)}</span>
              <span>${escapeHtml(m.name)}</span>
            </span>
          `;
        })
        .join('') +
      (extraCount > 0 ? `<span class="listener-empty num">+${extraCount}</span>` : '')
    : `<span class="listener-empty">${connectedVc ? 'Listening solo' : 'No listeners in channel'}</span>`;

  const channelLabel = connectedVc
    ? connectedVc.name
    : targetVc
      ? targetVc.name
      : 'No voice channel';
  const statusPill = connectedVc
    ? '<span class="room-status-pill live">Connected</span>'
    : targetVc
      ? `<button class="btn-outline-sm" data-sidebar-join="${escapeHtml(targetVc.id)}" type="button">Join</button>`
      : '<span class="room-status-pill">Standby</span>';

  el.sidebarListeners.innerHTML = `
    <div class="sidebar-listeners-head">
      <span class="rail-heading">Listeners · ${String(members.length).padStart(2, '0')}</span>
      ${statusPill}
    </div>
    <div class="sidebar-listeners-meta">
      <span class="sidebar-channel-name">${escapeHtml(channelLabel)}</span>
    </div>
    <div class="listener-strip">${listenersHtml}</div>
  `;
}

function renderVoicePanel() {
  const guild = activeGuild();

  el.guildSelect.innerHTML = state.guilds.length
    ? state.guilds
        .map(
          (g) =>
            `<option value="${escapeHtml(g.id)}" ${g.id === guild?.id ? 'selected' : ''}>${escapeHtml(g.name)}</option>`,
        )
        .join('')
    : '<option value="">No Discord servers</option>';

  if (!guild) {
    el.voiceChannels.innerHTML =
      '<div class="muted" style="font-size:12px;padding:10px 14px">Invite the bot to a server to start.</div>';
    el.disconnectBtn.classList.add('hidden');
    renderSidebarListeners(null);
    return;
  }

  el.disconnectBtn.classList.toggle('hidden', !guild.connectedChannelId);

  if (!guild.voiceChannels.length) {
    el.voiceChannels.innerHTML =
      '<div class="muted" style="font-size:12px;padding:10px 14px">No accessible voice channels.</div>';
    renderSidebarListeners(guild);
    return;
  }

  el.voiceChannels.innerHTML = guild.voiceChannels
    .map((vc) => {
      const isConnected = guild.connectedChannelId === vc.id;
      const isOccupied = vc.members.length > 0;
      const memberLabel = isOccupied
        ? vc.members.map((m) => m.name).slice(0, 2).join(', ') +
          (vc.members.length > 2 ? ` +${vc.members.length - 2}` : '')
        : '';

      return `
        <button
          class="voice-item spine-row ${isConnected ? 'connected' : ''} ${isOccupied ? 'occupied' : ''}"
          data-vc-id="${escapeHtml(vc.id)}"
          type="button"
        >
          <span class="voice-item-main">
            <span class="voice-name">${escapeHtml(vc.name)}</span>
          </span>
          <span class="voice-members">${escapeHtml(isConnected ? 'Active' : memberLabel)}</span>
        </button>
      `;
    })
    .join('');

  renderSidebarListeners(guild);
}

/* ---------- Rendering: Transport & Queue Dock ---------- */

function renderTransport() {
  const player = activePlayer();
  const track = player?.current ?? null;

  if (track?.thumbnail) {
    el.nowArtImg.src = track.thumbnail;
    el.nowArtImg.classList.remove('hidden');
  } else {
    el.nowArtImg.classList.add('hidden');
  }

  el.nowTitle.textContent = track ? track.title : 'Nothing playing';
  el.nowArtist.textContent = track
    ? track.artist || 'YouTube Music'
    : 'Pick a song to start radio in Discord';

  const hasTrack = Boolean(track);
  el.prevBtn.disabled = !hasTrack;
  el.playPauseBtn.disabled = !hasTrack;
  el.nextBtn.disabled = !hasTrack;
  el.likeBtn.disabled = !hasTrack || !track.id || !state.ytmAuth.authenticated;
  el.likeBtn.classList.toggle('liked', Boolean(track?.id && state.likedIds.has(track.id)));

  const isLoading = player?.status === 'loading';
  const isPlaying = player?.status === 'playing' && !player.isPaused;
  el.loadingSpinner.classList.toggle('hidden', !isLoading);
  el.playIcon.classList.toggle('hidden', isLoading || isPlaying);
  el.pauseIcon.classList.toggle('hidden', isLoading || !isPlaying);

  const canSeek = hasTrack && !track.isLive && Boolean(track.durationMs);
  el.seekSlider.disabled = !canSeek;
  if (!state.seeking) {
    updateSeekVisual();
  }

  if (player) {
    const vol = player.volumePercent ?? 15;
    el.volumeSlider.value = String(vol);
    el.volumeValue.textContent = `${vol}%`;
    if (el.volumeFill) el.volumeFill.style.width = `${vol}%`;
    el.autoplayToggle.checked = Boolean(player.autoplay);
    el.historyToggle.checked = player.saveHistory !== false;
  } else {
    const vol = Number(el.volumeSlider.value || 15);
    if (el.volumeFill) el.volumeFill.style.width = `${vol}%`;
  }
  el.historyToggle.disabled = !state.ytmAuth.authenticated;
}

function updateSeekVisual() {
  const player = activePlayer();
  const track = player?.current;
  const spotFill = document.getElementById('spotlight-progress-fill');
  const spotElapsed = document.getElementById('spotlight-elapsed');
  const spotDuration = document.getElementById('spotlight-duration');
  const spotSlider = document.getElementById('spotlight-seek-slider');

  if (!track) {
    el.seekSlider.value = '0';
    el.timeCurrent.textContent = '0:00';
    el.timeTotal.textContent = '0:00';
    if (el.seekFill) el.seekFill.style.width = '0%';
    if (spotFill) spotFill.style.width = '0%';
    if (spotSlider) spotSlider.value = '0';
    if (spotElapsed) spotElapsed.textContent = '0:00';
    if (spotDuration) spotDuration.textContent = '/ 0:00';
    return;
  }

  const pos = interpolatedPositionMs(player);
  const dur = track.durationMs ?? 0;
  const curText = formatTime(pos);
  const totText = dur ? formatTime(dur) : '--:--';
  el.timeCurrent.textContent = curText;
  el.timeTotal.textContent = totText;

  const pct = dur > 0 ? Math.min(100, Math.max(0, (pos / dur) * 100)) : 0;
  const sliderVal = dur > 0 ? String(Math.round((pos / dur) * 1000)) : '0';
  el.seekSlider.value = sliderVal;
  if (el.seekFill) el.seekFill.style.width = `${pct.toFixed(2)}%`;
  if (spotFill) spotFill.style.width = `${pct.toFixed(2)}%`;
  if (spotSlider) spotSlider.value = sliderVal;
  if (spotElapsed) spotElapsed.textContent = curText;
  if (spotDuration) spotDuration.textContent = `/ ${totText}`;
}

function renderQueueDock() {
  const player = activePlayer();
  const queue = player?.queue ?? [];
  const chips = player?.radio?.chips ?? [];

  el.queueCount.textContent = String(queue.length);
  el.mobileQueueCount.textContent = String(queue.length);
  el.clearQueueBtn.disabled = queue.length === 0;

  if (chips.length > 0) {
    el.radioChips.classList.remove('hidden');
    el.radioChips.innerHTML = chips
      .map(
        (chip) => `
        <button
          class="chip-btn ${chip.selected ? 'active' : ''}"
          data-chip="${escapeHtml(chip.label)}"
          type="button"
        >${escapeHtml(chip.label)}</button>
      `,
      )
      .join('');
  } else {
    el.radioChips.classList.add('hidden');
    el.radioChips.innerHTML = '';
  }

  if (!queue.length) {
    el.queueList.innerHTML = player?.radio?.loading
      ? '<div class="empty-state"><p>Loading YouTube Music radio...</p></div>'
      : '<div class="empty-state"><h3>Queue is empty</h3><p>Click any song to start playing with automatic YouTube Music recommendations.</p></div>';
    return;
  }

  let html = '';
  let shownManualHeader = false;
  let shownRadioHeader = false;

  queue.forEach((track, idx) => {
    if (track.source !== 'radio' && !shownManualHeader) {
      shownManualHeader = true;
      html += '<div class="queue-group-title">Next in queue</div>';
    } else if (track.source === 'radio' && !shownRadioHeader) {
      shownRadioHeader = true;
      const label = player?.radio?.activeChipLabel
        ? `Autoplay radio · ${player.radio.activeChipLabel}`
        : 'Autoplay radio';
      html += `<div class="queue-group-title">${escapeHtml(label)}</div>`;
    }

    html += `
      <div class="queue-item" data-queue-index="${idx}" draggable="true">
        <span class="queue-idx num">${String(idx + 1).padStart(2, '0')}</span>
        <img src="${escapeHtml(track.thumbnail || '')}" alt="" loading="lazy" />
        <div class="queue-item-meta">
          <div class="queue-item-title">
            ${idx === 0 && track.prefetched ? '<span class="prefetch-dot" title="Stream ready for instant playback"></span>' : ''}
            <span>${escapeHtml(track.title)}</span>
          </div>
          <div class="queue-item-sub">${escapeHtml(track.artist || '')}${track.durationMs ? ` · ${formatTime(track.durationMs)}` : ''}</div>
        </div>
        <button class="queue-remove" data-remove-index="${idx}" type="button" title="Remove" aria-label="Remove ${escapeHtml(track.title)}">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true">
            <path d="M18 6 6 18M6 6l12 12" />
          </svg>
        </button>
      </div>
    `;
  });

  if (player?.radio?.loading) {
    html += '<div class="queue-group-title">Loading more recommendations...</div>';
  }

  el.queueList.innerHTML = html;
}

function highlightPlayingRows() {
  const currentId = activePlayer()?.current?.id ?? null;
  for (const row of el.mainContent.querySelectorAll('[data-track-id]')) {
    row.classList.toggle('playing', Boolean(currentId && row.dataset.trackId === currentId));
  }
}

/* ---------- Reusable Track & Card Renderers ---------- */

function trackDataAttr(track) {
  return escapeHtml(
    JSON.stringify({
      id: track.id,
      title: track.title,
      artist: track.artist ?? track.subtitle ?? null,
      durationMs: track.durationMs ?? null,
      thumbnail: track.thumbnail ?? null,
      playlistId: track.playlistId ?? null,
      url: track.url ?? (track.id ? `https://music.youtube.com/watch?v=${track.id}` : null),
    }),
  );
}

function renderTrackRow(track, { playlistIndex = null } = {}) {
  const playing = activePlayer()?.current?.id === track.id;
  return `
    <div
      class="track-row ${playing ? 'playing' : ''}"
      data-track-id="${escapeHtml(track.id)}"
      data-track="${trackDataAttr(track)}"
      ${playlistIndex !== null ? `data-playlist-index="${playlistIndex}"` : ''}
    >
      <div class="track-thumb">
        <img src="${escapeHtml(track.thumbnail || '')}" alt="" loading="lazy" />
      </div>
      <div class="track-info">
        <div class="track-title" title="${escapeHtml(track.title)}">
          <span class="track-playing-dot" aria-hidden="true"></span>
          <span class="track-title-text">${escapeHtml(track.title)}</span>
        </div>
        <div class="track-artist" title="${escapeHtml(track.artist || track.subtitle || '')}">${escapeHtml(track.artist || track.subtitle || '')}</div>
      </div>
      <div class="track-actions">
        <button class="mini-action" data-action="play-next" type="button">Play next</button>
        <button class="mini-action" data-action="add-queue" type="button">+ Queue</button>
      </div>
      <div class="track-duration num">${track.durationMs ? formatTime(track.durationMs) : ''}</div>
    </div>
  `;
}

function renderMediaCard(item) {
  if (item.kind === 'track') {
    return `
      <div class="media-card" data-card-track="${trackDataAttr(item)}">
        <div class="card-art-wrap">
          <img src="${escapeHtml(item.thumbnail || '')}" alt="" loading="lazy" />
          <button class="card-play-fab" type="button" aria-label="Play ${escapeHtml(item.title)}">
            <svg viewBox="0 0 24 24"><path d="M8 5.1v13.8L19 12 8 5.1Z"/></svg>
          </button>
        </div>
        <div class="card-title">${escapeHtml(item.title)}</div>
        <div class="card-sub">${escapeHtml(item.artist || item.subtitle || '')}</div>
      </div>
    `;
  }

  return `
    <div class="media-card" data-browse-id="${escapeHtml(item.browseId)}">
      <div class="card-art-wrap">
        <img src="${escapeHtml(item.thumbnail || '')}" alt="" loading="lazy" />
        <button class="card-play-fab" data-play-browse="${escapeHtml(item.browseId)}" type="button" aria-label="Play ${escapeHtml(item.title)}">
          <svg viewBox="0 0 24 24"><path d="M8 5.1v13.8L19 12 8 5.1Z"/></svg>
        </button>
      </div>
      <div class="card-title">${escapeHtml(item.title)}</div>
      <div class="card-sub">${escapeHtml(item.subtitle || (item.kind === 'album' ? 'Album' : 'Playlist'))}</div>
    </div>
  `;
}

function showSkeleton() {
  el.mainContent.innerHTML = `
    <div class="skeleton-wrap" aria-hidden="true">
      <div class="skeleton-spotlight"></div>
      <div class="skeleton-grid">
        <div class="skeleton-box"></div>
        <div class="skeleton-box"></div>
        <div class="skeleton-box"></div>
        <div class="skeleton-box"></div>
        <div class="skeleton-box"></div>
        <div class="skeleton-box"></div>
      </div>
    </div>
  `;
}

function listenerChipPalette(name, index) {
  let hash = 0;
  for (let i = 0; i < name.length; i++) {
    hash = (hash * 31 + name.charCodeAt(i)) % 360;
  }
  const theme = currentTheme();
  if (theme === 'cyclorama') {
    const cycHues = [232, 332, 266, 244, 344];
    const cycHue = cycHues[(hash + index) % cycHues.length];
    return {
      bg: `hsl(${cycHue} 44% 16%)`,
      fg: `hsl(${cycHue} 88% 90%)`,
      badgeBg: `hsl(${cycHue} 56% 27%)`,
    };
  }
  const hues = [189, 174, 202, 160, 214];
  const hue = hues[(hash + index) % hues.length];
  if (theme === 'light') {
    return {
      bg: `hsl(${hue} 36% 90%)`,
      fg: `hsl(${hue} 58% 20%)`,
      badgeBg: `hsl(${hue} 38% 80%)`,
    };
  }
  return {
    bg: `hsl(${hue} 42% 13%)`,
    fg: `hsl(${hue} 68% 84%)`,
    badgeBg: `hsl(${hue} 52% 20%)`,
  };
}

function renderHomeSpotlight() {
  const container = document.getElementById('home-spotlight');
  if (!container) return;

  const guild = activeGuild();
  const player = activePlayer();
  const track = player?.current ?? null;
  const connectedVc = guild?.voiceChannels?.find((vc) => vc.id === guild.connectedChannelId) ?? null;

  const isPlaying = player?.status === 'playing' && !player.isPaused;
  const isLoading = player?.status === 'loading';
  const statusLabel = isLoading
    ? 'Buffering stream'
    : isPlaying
      ? 'Active audio stream'
      : track
        ? 'Stream paused'
        : 'Standby · awaiting track';

  const pos = track ? interpolatedPositionMs(player) : 0;
  const dur = track?.durationMs ?? 0;
  const pct = dur > 0 ? Math.min(100, Math.max(0, (pos / dur) * 100)) : 0;
  const sliderVal = dur > 0 ? String(Math.round((pos / dur) * 1000)) : '0';
  const canSeek = Boolean(track && !track.isLive && dur);
  const curText = track ? formatTime(pos) : '0:00';
  const totText = track ? (dur ? formatTime(dur) : '--:--') : '0:00';
  const volText = `${player?.volumePercent ?? Number(el.volumeSlider.value || 15)}%`;
  const queueLen = String(player?.queue?.length ?? 0).padStart(2, '0');
  const isLiked = Boolean(track?.id && state.likedIds.has(track.id));
  const canLike = Boolean(track?.id && state.ytmAuth.authenticated);

  const txBadgeHtml = connectedVc
    ? `<span class="spotlight-tx-badge live">TX // ${escapeHtml(connectedVc.name)}</span>`
    : `<span class="spotlight-tx-badge">${escapeHtml(guild?.name || 'Standby')}</span>`;

  container.innerHTML = `
    <div class="spotlight-art">
      ${
        track?.thumbnail
          ? `<img src="${escapeHtml(track.thumbnail)}" alt="" />`
          : `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true">
              <circle cx="12" cy="12" r="8" />
              <circle cx="12" cy="12" r="2" />
            </svg>`
      }
    </div>
    <div class="spotlight-body">
      <div class="spotlight-header-row">
        <div class="spotlight-status-row">
          <span class="${track && isPlaying ? 'live-dot' : 'idle-dot'}" aria-hidden="true"></span>
          <span>${escapeHtml(statusLabel)}</span>
        </div>
        ${txBadgeHtml}
      </div>
      <div class="spotlight-title" title="${escapeHtml(track ? track.title : 'Nothing queued yet')}">
        ${escapeHtml(track ? track.title : 'Nothing queued yet')}
      </div>
      <div class="spotlight-artist">
        ${escapeHtml(track ? track.artist || 'YouTube Music' : 'Pick a song below or search to start Discord radio')}
      </div>
      <div class="spotlight-telemetry">
        <div class="telemetry-cell">
          <span class="telemetry-key">Elapsed</span>
          <span class="telemetry-val"><span id="spotlight-elapsed">${escapeHtml(curText)}</span> <span id="spotlight-duration" class="telemetry-sub">/ ${escapeHtml(totText)}</span></span>
        </div>
        <div class="telemetry-cell">
          <span class="telemetry-key">Output Gain</span>
          <span class="telemetry-val">${escapeHtml(volText)}</span>
        </div>
        <div class="telemetry-cell">
          <span class="telemetry-key">Queued</span>
          <span class="telemetry-val neutral">${escapeHtml(queueLen)}</span>
        </div>
        <div class="telemetry-cell">
          <span class="telemetry-key">Autoplay</span>
          <span class="telemetry-val ${player?.autoplay ? '' : 'neutral'}">${player?.autoplay ? 'ON' : 'OFF'}</span>
        </div>
      </div>
      ${
        track
          ? `
        <div class="spotlight-progress-row">
          <div class="spotlight-seek-wrap">
            <div class="spotlight-track">
              <div id="spotlight-progress-fill" class="spotlight-fill" style="width:${pct.toFixed(2)}%"></div>
            </div>
            <input
              id="spotlight-seek-slider"
              class="range-slider"
              type="range"
              min="0"
              max="1000"
              value="${sliderVal}"
              aria-label="Seek track position in spotlight"
              ${canSeek ? '' : 'disabled'}
            />
          </div>
        </div>
        <div class="spotlight-controls">
          <button class="btn-primary-sm" data-spotlight-action="toggle" type="button">${isPlaying ? 'Pause' : 'Play'}</button>
          <button class="btn-outline-sm" data-spotlight-action="previous" type="button">Prev</button>
          <button class="btn-outline-sm" data-spotlight-action="next" type="button">Skip</button>
          <button class="btn-outline-sm ${isLiked ? 'liked' : ''}" data-spotlight-like="1" type="button" ${canLike ? '' : 'disabled'}>${isLiked ? 'Liked' : 'Like'}</button>
        </div>
      `
          : ''
      }
    </div>
  `;

  const subtitle = document.getElementById('home-room-subtitle');
  if (subtitle) {
    subtitle.textContent = guild?.name || 'Select a Discord server';
  }
}

/* ---------- Views ---------- */

function setActiveNav(view) {
  for (const btn of document.querySelectorAll('[data-view]')) {
    btn.classList.toggle('active', btn.dataset.view === view);
  }
}

async function openView(view, { force = false } = {}) {
  state.view = view;
  setActiveNav(view);

  if (view === 'home') {
    await renderHomeView({ force });
  } else if (view === 'library') {
    await renderLibraryView({ force });
  } else if (view === 'liked') {
    await openPlaylistView('VLLM', { navView: 'liked', force });
  } else if (view === 'history') {
    await renderHistoryView({ force });
  } else if (view === 'search') {
    await renderSearchView(state.searchQuery);
  }
}

async function renderHomeView({ force = false } = {}) {
  if (!state.home.loaded || force) {
    showSkeleton();
    try {
      const data = await api('/api/ytm/home');
      if (data.authenticated === false && state.ytmAuth.authenticated) {
        state.ytmAuth = {
          authenticated: false,
          expired: true,
          reason:
            'Your YouTube Music session expired. Export a fresh cookies.txt from an Incognito window (then close it without signing out) and refresh.',
        };
        renderYtmBanner();
        renderTransport();
      }
      state.home = {
        shelves: data.shelves ?? [],
        continuation: data.continuation ?? null,
        loaded: true,
      };
    } catch (error) {
      el.mainContent.innerHTML = `
        <div class="view-header"><h1>Home</h1></div>
        <div class="empty-state"><h3>Could not load Home</h3><p>${escapeHtml(error.message)}</p></div>
      `;
      return;
    }
  }

  if (!state.home.shelves.length) {
    el.mainContent.innerHTML = `
      <div class="view-header"><h1>Home</h1></div>
      <div class="empty-state"><h3>No recommendations returned</h3><p>Check your internet connection or refresh your YouTube Music cookies.txt.</p></div>
    `;
    return;
  }

  el.mainContent.innerHTML =
    `
      <div class="view-header">
        <h1>Home</h1>
        <span id="home-room-subtitle" class="view-subtitle"></span>
      </div>
      <section id="home-spotlight" class="home-spotlight" aria-label="Now playing"></section>
    ` +
    state.home.shelves
      .map((shelf) => {
        const body =
          shelf.layout === 'list'
            ? `<div class="quick-grid">${shelf.items.map((item) => (item.kind === 'track' ? renderTrackRow(item) : renderMediaCard(item))).join('')}</div>`
            : `<div class="card-rail">${shelf.items.map(renderMediaCard).join('')}</div>`;
        return `
          <section class="shelf">
            <div class="shelf-header"><h2 class="shelf-title">${escapeHtml(shelf.title)}</h2></div>
            ${body}
          </section>
        `;
      })
      .join('') +
    (state.home.continuation
      ? '<div><button id="load-more-home" class="btn-secondary" type="button">Load more recommendations</button></div>'
      : '');

  renderHomeSpotlight();
}

async function loadMoreHome() {
  if (!state.home.continuation) return;
  const btn = document.getElementById('load-more-home');
  if (btn) {
    btn.disabled = true;
    btn.textContent = 'Loading...';
  }
  try {
    const data = await api(
      `/api/ytm/home?continuation=${encodeURIComponent(state.home.continuation)}`,
    );
    state.home.shelves.push(...(data.shelves ?? []));
    state.home.continuation = data.continuation ?? null;
    await renderHomeView();
  } catch (error) {
    toast(error.message, { error: true });
    if (btn) {
      btn.disabled = false;
      btn.textContent = 'Load more recommendations';
    }
  }
}

async function renderLibraryView({ force = false } = {}) {
  if (!state.library.loaded || force) {
    showSkeleton();
    try {
      const data = await api('/api/ytm/library');
      state.library = { playlists: data.playlists ?? [], loaded: true };
    } catch (error) {
      el.mainContent.innerHTML = `<div class="empty-state"><h3>Connect YouTube Music</h3><p>${escapeHtml(error.message)}</p></div>`;
      return;
    }
  }

  el.mainContent.innerHTML = `
    <div class="view-header">
      <h1>Your library</h1>
      <button id="refresh-library-btn" class="btn-secondary" type="button">Refresh</button>
    </div>
    ${
      state.library.playlists.length
        ? `<div class="card-grid">${state.library.playlists.map(renderMediaCard).join('')}</div>`
        : '<div class="empty-state"><h3>No playlists found</h3><p>Save or create playlists on YouTube Music and refresh.</p></div>'
    }
  `;
}

async function renderHistoryView({ force = false } = {}) {
  if (!state.history.loaded || force) {
    showSkeleton();
    try {
      const data = await api('/api/ytm/history');
      state.history = { groups: data.groups ?? [], loaded: true };
    } catch (error) {
      el.mainContent.innerHTML = `<div class="empty-state"><h3>Could not load history</h3><p>${escapeHtml(error.message)}</p></div>`;
      return;
    }
  }

  el.mainContent.innerHTML = `
    <div class="view-header">
      <h1>Listening history</h1>
      <button id="refresh-history-btn" class="btn-secondary" type="button">Refresh</button>
    </div>
    ${
      state.history.groups.length
        ? state.history.groups
            .map(
              (group) => `
            <section class="shelf">
              <h2 class="shelf-title">${escapeHtml(group.title)}</h2>
              <div class="track-list">${group.tracks.map((t) => renderTrackRow(t)).join('')}</div>
            </section>
          `,
            )
            .join('')
        : '<div class="empty-state"><h3>History is empty</h3><p>Songs you listen to on YouTube Music appear here.</p></div>'
    }
  `;
}

async function openPlaylistView(browseId, { navView = 'playlist', force = false } = {}) {
  state.view = navView;
  state.playlistBrowseId = browseId;
  setActiveNav(navView);

  let playlist = !force ? state.playlistCache.get(browseId) : null;
  if (!playlist) {
    showSkeleton();
    try {
      playlist = await api(`/api/ytm/playlist/${encodeURIComponent(browseId)}`);
      state.playlistCache.set(browseId, playlist);
    } catch (error) {
      el.mainContent.innerHTML = `<div class="empty-state"><h3>Could not open playlist</h3><p>${escapeHtml(error.message)}</p></div>`;
      return;
    }
  }

  el.mainContent.innerHTML = `
    <div class="playlist-hero">
      <img class="playlist-hero-art" src="${escapeHtml(playlist.thumbnail || '')}" alt="" />
      <div class="playlist-hero-meta">
        <h1>${escapeHtml(playlist.title)}</h1>
        <div class="muted">${escapeHtml(playlist.subtitle || `${playlist.tracks.length} tracks`)}</div>
        <div class="hero-actions">
          <button id="play-all-btn" class="btn-primary" type="button">Play all</button>
          <button id="shuffle-all-btn" class="btn-secondary" type="button">Shuffle</button>
        </div>
      </div>
    </div>
    <div class="track-list" data-active-playlist="${escapeHtml(browseId)}">
      ${playlist.tracks.map((track, idx) => renderTrackRow(track, { playlistIndex: idx })).join('')}
    </div>
  `;
}

async function renderSearchView(query) {
  const trimmed = query.trim();
  if (!trimmed) {
    await openView('home');
    return;
  }

  showSkeleton();
  let results;
  try {
    results = await api(`/api/ytm/search?q=${encodeURIComponent(trimmed)}`);
  } catch (error) {
    el.mainContent.innerHTML = `<div class="empty-state"><h3>Search failed</h3><p>${escapeHtml(error.message)}</p></div>`;
    return;
  }

  const parts = [
    `<div class="view-header"><h1>Search results</h1><span class="view-subtitle">“${escapeHtml(trimmed)}”</span></div>`,
  ];
  if (results.topResult) {
    const tr = results.topResult;
    const attrs =
      tr.kind === 'track'
        ? `data-card-track="${trackDataAttr(tr)}"`
        : `data-browse-id="${escapeHtml(tr.browseId)}"`;
    parts.push(`
      <section class="shelf">
        <h2 class="shelf-title">Top result</h2>
        <div class="top-result-card" ${attrs}>
          <img src="${escapeHtml(tr.thumbnail || '')}" alt="" />
          <div>
            <div class="card-title">${escapeHtml(tr.title)}</div>
            <div class="muted">${escapeHtml(tr.subtitle || tr.artist || '')}</div>
          </div>
        </div>
      </section>
    `);
  }

  if (results.songs?.length) {
    parts.push(`
      <section class="shelf">
        <h2 class="shelf-title">Songs & videos</h2>
        <div class="track-list">${results.songs.map((t) => renderTrackRow(t)).join('')}</div>
      </section>
    `);
  }

  if (results.albums?.length) {
    parts.push(`
      <section class="shelf">
        <h2 class="shelf-title">Albums</h2>
        <div class="card-rail">${results.albums.map(renderMediaCard).join('')}</div>
      </section>
    `);
  }

  if (results.playlists?.length) {
    parts.push(`
      <section class="shelf">
        <h2 class="shelf-title">Playlists</h2>
        <div class="card-rail">${results.playlists.map(renderMediaCard).join('')}</div>
      </section>
    `);
  }

  el.mainContent.innerHTML = parts.length > 1
    ? parts.join('')
    : `<div class="view-header"><h1>Search results</h1></div><div class="empty-state"><h3>No results for "${escapeHtml(trimmed)}"</h3><p>Try a different song title or artist.</p></div>`;
}

/* ---------- Bot Control Actions ---------- */

function requireGuildId() {
  const guild = activeGuild();
  if (!guild) {
    toast('No Discord server available.', { error: true });
    return null;
  }
  return guild.id;
}

async function joinVoiceChannel(voiceChannelId) {
  const guildId = requireGuildId();
  if (!guildId) return;
  try {
    const data = await api(`/api/guilds/${encodeURIComponent(guildId)}/connect`, {
      method: 'POST',
      body: { voiceChannelId },
    });
    setPlayerSnapshot(guildId, data.player);
    toast('Joined voice channel');
    el.sidebar?.classList.remove('open');
  } catch (error) {
    toast(error.message, { error: true });
  }
}

async function playTrack(track, { radio = true } = {}) {
  const guildId = requireGuildId();
  if (!guildId) return;
  try {
    const data = await api(`/api/guilds/${encodeURIComponent(guildId)}/play`, {
      method: 'POST',
      body: { track, radio },
    });
    setPlayerSnapshot(guildId, data.player);
  } catch (error) {
    toast(error.message, { error: true });
  }
}

async function playBrowsePlaylist(browseId, { startIndex = 0, shuffle = false } = {}) {
  const guildId = requireGuildId();
  if (!guildId) return;
  try {
    let body;
    const cached = state.playlistCache.get(browseId);
    if (cached && shuffle) {
      const tracks = [...cached.tracks];
      for (let i = tracks.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [tracks[i], tracks[j]] = [tracks[j], tracks[i]];
      }
      body = { tracks, startIndex: 0, enableAutoplay: true };
    } else if (cached) {
      body = { tracks: cached.tracks, startIndex, enableAutoplay: true };
    } else {
      body = { browseId, startIndex, enableAutoplay: true };
    }

    const data = await api(`/api/guilds/${encodeURIComponent(guildId)}/play`, {
      method: 'POST',
      body,
    });
    setPlayerSnapshot(guildId, data.player);
  } catch (error) {
    toast(error.message, { error: true });
  }
}

async function enqueueTrack(track, { next = false } = {}) {
  const guildId = requireGuildId();
  if (!guildId) return;
  try {
    const data = await api(`/api/guilds/${encodeURIComponent(guildId)}/queue`, {
      method: 'POST',
      body: { track, next },
    });
    setPlayerSnapshot(guildId, data.player);
    toast(next ? 'Playing next' : 'Added to queue');
  } catch (error) {
    toast(error.message, { error: true });
  }
}

async function sendControl(action, value) {
  const guildId = requireGuildId();
  if (!guildId) return;
  try {
    const data = await api(`/api/guilds/${encodeURIComponent(guildId)}/control`, {
      method: 'POST',
      body: { action, value },
    });
    setPlayerSnapshot(guildId, data.player);
  } catch (error) {
    toast(error.message, { error: true });
  }
}

/* ---------- Event Wiring ---------- */

el.authForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  el.authError.classList.add('hidden');
  try {
    await api('/api/auth/login', {
      method: 'POST',
      body: { password: el.authPassword.value },
    });
    el.authPassword.value = '';
    el.authGate.classList.add('hidden');
    await bootstrap();
  } catch (error) {
    el.authError.textContent = error.message;
    el.authError.classList.remove('hidden');
  }
});

el.guildSelect.addEventListener('change', () => {
  state.selectedGuildId = el.guildSelect.value;
  localStorage.setItem('selectedGuildId', state.selectedGuildId);
  renderVoicePanel();
  renderTransport();
  renderQueueDock();
  renderHomeSpotlight();
  highlightPlayingRows();
});

el.sidebarListeners?.addEventListener('click', (event) => {
  const joinBtn = event.target.closest('[data-sidebar-join]');
  if (joinBtn) {
    void joinVoiceChannel(joinBtn.dataset.sidebarJoin);
  }
});

el.themeToggleBtn?.addEventListener('click', (event) => {
  event.stopPropagation();
  const isOpen = !el.themeMenu?.classList.contains('hidden');
  setThemeMenuOpen(!isOpen);
  if (!isOpen) {
    const activeOpt = el.themeMenu?.querySelector('.theme-option.active');
    activeOpt?.focus();
  }
});

el.themeMenu?.addEventListener('click', (event) => {
  const option = event.target.closest('[data-theme-choice]');
  if (!option) return;
  applyTheme(option.dataset.themeChoice);
  setThemeMenuOpen(false);
  el.themeToggleBtn?.focus();
});

el.themeMenu?.addEventListener('keydown', (event) => {
  if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
  const options = [...el.themeMenu.querySelectorAll('[data-theme-choice]')];
  if (!options.length) return;
  event.preventDefault();
  const currentIdx = options.indexOf(document.activeElement);
  const delta = event.key === 'ArrowDown' ? 1 : -1;
  const nextIdx =
    currentIdx === -1
      ? 0
      : (currentIdx + delta + options.length) % options.length;
  options[nextIdx].focus();
});

document.addEventListener('click', (event) => {
  if (!el.themeMenu || el.themeMenu.classList.contains('hidden')) return;
  if (el.themeControl && !el.themeControl.contains(event.target)) {
    setThemeMenuOpen(false);
  }
});

el.voiceChannels.addEventListener('click', (event) => {
  const btn = event.target.closest('[data-vc-id]');
  if (!btn) return;
  void joinVoiceChannel(btn.dataset.vcId);
});

el.disconnectBtn.addEventListener('click', () => {
  void sendControl('stop');
});

for (const btn of document.querySelectorAll('[data-view]')) {
  btn.addEventListener('click', () => {
    el.sidebar?.classList.remove('open');
    void openView(btn.dataset.view);
  });
}

el.searchForm.addEventListener('submit', (event) => {
  event.preventDefault();
  state.searchQuery = el.searchInput.value;
  void openView('search');
});

el.mainContent.addEventListener('click', (event) => {
  if (event.target.id === 'load-more-home') {
    void loadMoreHome();
    return;
  }
  if (event.target.id === 'refresh-library-btn') {
    void renderLibraryView({ force: true });
    return;
  }
  if (event.target.id === 'refresh-history-btn') {
    void renderHistoryView({ force: true });
    return;
  }
  if (event.target.id === 'play-all-btn' && state.playlistBrowseId) {
    void playBrowsePlaylist(state.playlistBrowseId, { startIndex: 0 });
    return;
  }
  if (event.target.id === 'shuffle-all-btn' && state.playlistBrowseId) {
    void playBrowsePlaylist(state.playlistBrowseId, { shuffle: true });
    return;
  }

  const spotlightActionBtn = event.target.closest('[data-spotlight-action]');
  if (spotlightActionBtn) {
    void sendControl(spotlightActionBtn.dataset.spotlightAction);
    return;
  }

  const spotlightLikeBtn = event.target.closest('[data-spotlight-like]');
  if (spotlightLikeBtn) {
    void toggleCurrentTrackLike();
    return;
  }

  const playBrowseBtn = event.target.closest('[data-play-browse]');
  if (playBrowseBtn) {
    event.stopPropagation();
    void playBrowsePlaylist(playBrowseBtn.dataset.playBrowse);
    return;
  }

  const actionBtn = event.target.closest('[data-action]');
  if (actionBtn) {
    event.stopPropagation();
    const row = actionBtn.closest('[data-track]');
    if (!row) return;
    const track = JSON.parse(row.dataset.track);
    void enqueueTrack(track, { next: actionBtn.dataset.action === 'play-next' });
    return;
  }

  const trackRow = event.target.closest('[data-track]');
  if (trackRow) {
    const playlistContainer = trackRow.closest('[data-active-playlist]');
    if (playlistContainer && trackRow.dataset.playlistIndex != null) {
      void playBrowsePlaylist(playlistContainer.dataset.activePlaylist, {
        startIndex: Number(trackRow.dataset.playlistIndex),
      });
      return;
    }
    const track = JSON.parse(trackRow.dataset.track);
    void playTrack(track, { radio: true });
    return;
  }

  const cardTrack = event.target.closest('[data-card-track]');
  if (cardTrack) {
    const track = JSON.parse(cardTrack.dataset.cardTrack);
    void playTrack(track, { radio: true });
    return;
  }

  const browseCard = event.target.closest('[data-browse-id]');
  if (browseCard) {
    void openPlaylistView(browseCard.dataset.browseId);
  }
});

/* Queue interactions & drag-and-drop */
el.queueList.addEventListener('click', async (event) => {
  const guildId = requireGuildId();
  if (!guildId) return;

  const removeBtn = event.target.closest('[data-remove-index]');
  if (removeBtn) {
    event.stopPropagation();
    const idx = Number(removeBtn.dataset.removeIndex);
    try {
      const data = await api(`/api/guilds/${encodeURIComponent(guildId)}/queue/${idx}`, {
        method: 'DELETE',
      });
      setPlayerSnapshot(guildId, data.player);
    } catch (error) {
      toast(error.message, { error: true });
    }
    return;
  }

  const item = event.target.closest('[data-queue-index]');
  if (!item) return;
  const idx = Number(item.dataset.queueIndex);
  try {
    const data = await api(`/api/guilds/${encodeURIComponent(guildId)}/queue/play`, {
      method: 'POST',
      body: { index: idx },
    });
    setPlayerSnapshot(guildId, data.player);
  } catch (error) {
    toast(error.message, { error: true });
  }
});

el.queueList.addEventListener('dragstart', (event) => {
  const item = event.target.closest('[data-queue-index]');
  if (!item) return;
  state.dragIndex = Number(item.dataset.queueIndex);
  item.classList.add('dragging');
});

el.queueList.addEventListener('dragover', (event) => {
  const item = event.target.closest('[data-queue-index]');
  if (!item) return;
  event.preventDefault();
  for (const node of el.queueList.querySelectorAll('.drag-over')) {
    node.classList.remove('drag-over');
  }
  item.classList.add('drag-over');
});

el.queueList.addEventListener('drop', async (event) => {
  const item = event.target.closest('[data-queue-index]');
  if (!item || state.dragIndex === null) return;
  event.preventDefault();
  const to = Number(item.dataset.queueIndex);
  const from = state.dragIndex;
  state.dragIndex = null;
  if (from === to) return;

  const guildId = requireGuildId();
  if (!guildId) return;
  try {
    const data = await api(`/api/guilds/${encodeURIComponent(guildId)}/queue/move`, {
      method: 'POST',
      body: { from, to },
    });
    setPlayerSnapshot(guildId, data.player);
  } catch (error) {
    toast(error.message, { error: true });
  }
});

el.queueList.addEventListener('dragend', () => {
  state.dragIndex = null;
  for (const node of el.queueList.querySelectorAll('.dragging, .drag-over')) {
    node.classList.remove('dragging', 'drag-over');
  }
});

el.clearQueueBtn.addEventListener('click', async () => {
  const guildId = requireGuildId();
  if (!guildId) return;
  try {
    const data = await api(`/api/guilds/${encodeURIComponent(guildId)}/queue/clear`, {
      method: 'POST',
      body: {},
    });
    setPlayerSnapshot(guildId, data.player);
    toast('Queue cleared');
  } catch (error) {
    toast(error.message, { error: true });
  }
});

el.autoplayToggle.addEventListener('change', () => {
  void sendControl('autoplay', el.autoplayToggle.checked);
});

el.historyToggle.addEventListener('change', () => {
  void sendControl('saveHistory', el.historyToggle.checked);
});

el.radioChips.addEventListener('click', async (event) => {
  const btn = event.target.closest('[data-chip]');
  if (!btn) return;
  const label = btn.dataset.chip;
  toast(`Tuning radio to ${label}`);
  await sendControl('radioChip', label);
});

/* Transport controls */
el.playPauseBtn.addEventListener('click', () => void sendControl('toggle'));
el.nextBtn.addEventListener('click', () => void sendControl('next'));
el.prevBtn.addEventListener('click', () => void sendControl('previous'));

async function toggleCurrentTrackLike() {
  const track = activePlayer()?.current;
  if (!track?.id) return;
  const alreadyLiked = state.likedIds.has(track.id);
  const nextStatus = alreadyLiked ? 'INDIFFERENT' : 'LIKE';
  try {
    await api('/api/ytm/like', {
      method: 'POST',
      body: { videoId: track.id, status: nextStatus },
    });
    if (alreadyLiked) {
      state.likedIds.delete(track.id);
      toast('Removed like on YouTube Music');
    } else {
      state.likedIds.add(track.id);
      toast('Liked on YouTube Music');
    }
    renderTransport();
    renderHomeSpotlight();
  } catch (error) {
    toast(error.message, { error: true });
  }
}

el.likeBtn.addEventListener('click', () => {
  void toggleCurrentTrackLike();
});

function syncSeekPreview(sliderValue) {
  state.seeking = true;
  const dur = activePlayer()?.current?.durationMs ?? 0;
  if (dur > 0) {
    const ratio = Number(sliderValue) / 1000;
    const targetMs = ratio * dur;
    const pct = `${(ratio * 100).toFixed(2)}%`;
    const curText = formatTime(targetMs);
    el.timeCurrent.textContent = curText;
    if (el.seekFill) el.seekFill.style.width = pct;
    el.seekSlider.value = sliderValue;
    const spotFill = document.getElementById('spotlight-progress-fill');
    const spotElapsed = document.getElementById('spotlight-elapsed');
    const spotSlider = document.getElementById('spotlight-seek-slider');
    if (spotFill) spotFill.style.width = pct;
    if (spotElapsed) spotElapsed.textContent = curText;
    if (spotSlider) spotSlider.value = sliderValue;
  }
}

el.mainContent.addEventListener('input', (event) => {
  if (event.target.id !== 'spotlight-seek-slider') return;
  syncSeekPreview(event.target.value);
});

el.mainContent.addEventListener('change', (event) => {
  if (event.target.id !== 'spotlight-seek-slider') return;
  const dur = activePlayer()?.current?.durationMs ?? 0;
  state.seeking = false;
  if (dur > 0) {
    const targetMs = Math.round((Number(event.target.value) / 1000) * dur);
    void sendControl('seek', targetMs);
  }
});

el.seekSlider.addEventListener('input', () => {
  syncSeekPreview(el.seekSlider.value);
});

el.seekSlider.addEventListener('change', () => {
  const dur = activePlayer()?.current?.durationMs ?? 0;
  state.seeking = false;
  if (dur > 0) {
    const targetMs = Math.round((Number(el.seekSlider.value) / 1000) * dur);
    void sendControl('seek', targetMs);
  }
});

let volumeTimer = null;
el.volumeSlider.addEventListener('input', () => {
  const val = Number(el.volumeSlider.value);
  el.volumeValue.textContent = `${val}%`;
  if (el.volumeFill) el.volumeFill.style.width = `${val}%`;
  clearTimeout(volumeTimer);
  volumeTimer = setTimeout(() => {
    void sendControl('volume', val);
  }, 80);
});

el.muteBtn.addEventListener('click', () => {
  const current = Number(el.volumeSlider.value);
  if (current > 0) {
    state.lastVolumeBeforeMute = current;
    el.volumeSlider.value = '0';
    el.volumeValue.textContent = '0%';
    if (el.volumeFill) el.volumeFill.style.width = '0%';
    void sendControl('volume', 0);
  } else {
    const restored = state.lastVolumeBeforeMute || 15;
    el.volumeSlider.value = String(restored);
    el.volumeValue.textContent = `${restored}%`;
    if (el.volumeFill) el.volumeFill.style.width = `${restored}%`;
    void sendControl('volume', restored);
  }
});

/* Mobile drawers */
el.mobileVoiceBtn?.addEventListener('click', () => {
  el.sidebar?.classList.toggle('open');
  el.queueDock.classList.remove('open');
});

el.mobileQueueBtn?.addEventListener('click', () => {
  el.queueDock.classList.toggle('open');
  el.sidebar?.classList.remove('open');
});

el.closeQueueBtn?.addEventListener('click', () => {
  el.queueDock.classList.remove('open');
});

/* Keyboard shortcuts */
document.addEventListener('keydown', (event) => {
  if (
    event.key === 'Escape' &&
    el.themeMenu &&
    !el.themeMenu.classList.contains('hidden')
  ) {
    setThemeMenuOpen(false);
    el.themeToggleBtn?.focus();
    return;
  }

  const tag = event.target?.tagName;
  const typing = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';

  if (event.key === '/' && !typing) {
    event.preventDefault();
    el.searchInput.focus();
    return;
  }

  if (typing) return;

  if (event.code === 'Space') {
    event.preventDefault();
    void sendControl('toggle');
  } else if (event.shiftKey && event.key.toLowerCase() === 'n') {
    event.preventDefault();
    void sendControl('next');
  } else if (event.shiftKey && event.key.toLowerCase() === 'p') {
    event.preventDefault();
    void sendControl('previous');
  }
});

setInterval(() => {
  if (!state.seeking && activePlayer()?.status === 'playing') {
    updateSeekVisual();
  }
}, 250);

async function bootstrap() {
  applyTheme(currentTheme());
  const auth = await fetch('/api/auth/status').then((r) => r.json());
  if (auth.required && !auth.authenticated) {
    el.authGate.classList.remove('hidden');
    el.authPassword.focus();
    return;
  }

  connectWs();
  const initial = await api('/api/state');
  state.guilds = initial.guilds ?? [];
  state.ytmAuth = initial.ytmAuth ?? state.ytmAuth;
  renderYtmBanner();
  renderVoicePanel();
  renderTransport();
  renderQueueDock();

  await openView('home');
}

void bootstrap();
