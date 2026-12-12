const state = {
  guilds: [],
  selectedGuildId: localStorage.getItem('selectedGuildId') || null,
  ytmAuth: { authenticated: false, reason: null },
  view: 'home',
  playlistBrowseId: null,
  artistBrowseId: null,
  searchQuery: '',
  home: { shelves: [], continuation: null, loaded: false },
  library: { playlists: [], loaded: false },
  history: { groups: [], loaded: false },
  playlistCache: new Map(),
  artistCache: new Map(),
  artistNameCache: new Map(),
  suggest: {
    open: false,
    activeIndex: -1,
    entries: [],
    query: '',
    timer: null,
    spinnerTimer: null,
    controller: null,
    seq: 0,
  },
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
  searchDropdown: document.getElementById('search-dropdown'),
  searchClearBtn: document.getElementById('search-clear-btn'),
  searchSpinner: document.getElementById('search-spinner'),
  searchKbdHint: document.getElementById('search-kbd-hint'),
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

function buildArtistAnchorHtml(name, id = null) {
  const cleanName = String(name ?? '').trim();
  const idAttr = id ? ` data-artist-id="${escapeHtml(id)}"` : '';
  const href = id
    ? `#artist/${encodeURIComponent(id)}`
    : `#artist-search/${encodeURIComponent(cleanName)}`;
  return `<a href="${escapeHtml(href)}" class="artist-link" draggable="false"${idAttr} data-artist-name="${escapeHtml(cleanName)}" title="View artist ${escapeHtml(cleanName)}">${escapeHtml(cleanName)}</a>`;
}

const NON_ARTIST_LABELS = new Set([
  'youtube music',
  'podcast',
  'episode',
  'playlist',
  'album',
  'single',
  'ep',
  'video',
  'song',
]);

function isLinkableArtistName(raw) {
  const clean = String(raw ?? '').trim();
  if (!clean) return false;
  return !NON_ARTIST_LABELS.has(clean.toLowerCase());
}

function renderArtistLinksHtml(track, { emptyText = 'YouTube Music' } = {}) {
  if (!track) return escapeHtml(emptyText);

  const structured = Array.isArray(track.artists)
    ? track.artists.filter((a) => a && isLinkableArtistName(a.name))
    : [];

  if (structured.length > 0) {
    return structured.map((a) => buildArtistAnchorHtml(a.name, a.id)).join(', ');
  }

  const rawArtist = String(track.artist ?? '').trim();
  const primaryArtist = rawArtist.includes('•')
    ? rawArtist.split('•')[0].trim()
    : rawArtist;
  if (isLinkableArtistName(primaryArtist)) {
    const rest = rawArtist.includes('•')
      ? ` • ${escapeHtml(rawArtist.split('•').slice(1).map((s) => s.trim()).filter(Boolean).join(' • '))}`
      : '';
    return `${buildArtistAnchorHtml(primaryArtist, track.artistId ?? null)}${rest}`;
  }

  return escapeHtml(rawArtist || emptyText);
}

function escapeRegExp(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function renderSubtitleWithArtistLinks(item, fallbackText = '') {
  if (!item) return escapeHtml(fallbackText);

  const rawSub = String(item.subtitle ?? '').trim();
  const structured = Array.isArray(item.artists)
    ? item.artists.filter((a) => a && isLinkableArtistName(a.name))
    : [];
  const rawArtist = String(item.artist ?? '').trim();
  const primaryArtist = rawArtist.includes('•')
    ? rawArtist.split('•')[0].trim()
    : rawArtist;
  const candidates =
    structured.length > 0
      ? structured
      : item.kind === 'track' && isLinkableArtistName(primaryArtist)
        ? [{ name: primaryArtist, id: item.artistId ?? null }]
        : [];

  if (candidates.length === 0) {
    return escapeHtml(rawSub || fallbackText);
  }

  if (!rawSub) {
    return candidates.map((a) => buildArtistAnchorHtml(a.name, a.id)).join(', ');
  }

  const sorted = [...candidates].sort((a, b) => b.name.length - a.name.length);
  const byLower = new Map(sorted.map((a) => [a.name.trim().toLowerCase(), a]));
  const pattern = new RegExp(
    sorted.map((a) => escapeRegExp(a.name.trim())).join('|'),
    'gi',
  );

  let lastIndex = 0;
  let matched = false;
  let html = '';

  for (const match of rawSub.matchAll(pattern)) {
    const idx = match.index ?? 0;
    const text = match[0];
    const entry = byLower.get(text.toLowerCase());
    if (!entry) continue;
    matched = true;
    html += escapeHtml(rawSub.slice(lastIndex, idx));
    html += buildArtistAnchorHtml(text, entry.id);
    lastIndex = idx + text.length;
  }

  if (!matched) {
    const links = candidates
      .map((a) => buildArtistAnchorHtml(a.name, a.id))
      .join(', ');
    return `${links} · ${escapeHtml(rawSub)}`;
  }

  html += escapeHtml(rawSub.slice(lastIndex));
  return html;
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
  if (track) {
    el.nowArtist.innerHTML = renderArtistLinksHtml(track, {
      emptyText: 'YouTube Music',
    });
  } else {
    el.nowArtist.textContent = 'Pick a song to start radio in Discord';
  }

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

    const artistHtml = renderArtistLinksHtml(track, { emptyText: '' });
    const durHtml = track.durationMs
      ? `${artistHtml ? ' · ' : ''}${escapeHtml(formatTime(track.durationMs))}`
      : '';

    html += `
      <div class="queue-item" data-queue-index="${idx}" draggable="true">
        <span class="queue-idx num">${String(idx + 1).padStart(2, '0')}</span>
        <img src="${escapeHtml(track.thumbnail || '')}" alt="" loading="lazy" />
        <div class="queue-item-meta">
          <div class="queue-item-title">
            ${idx === 0 && track.prefetched ? '<span class="prefetch-dot" title="Stream ready for instant playback"></span>' : ''}
            <span>${escapeHtml(track.title)}</span>
          </div>
          <div class="queue-item-sub">${artistHtml}${durHtml}</div>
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
  const artists = Array.isArray(track.artists) ? track.artists : [];
  return escapeHtml(
    JSON.stringify({
      id: track.id,
      title: track.title,
      artist: track.artist ?? track.subtitle ?? null,
      artists,
      artistId: track.artistId ?? artists[0]?.id ?? null,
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
        <div class="track-artist" title="${escapeHtml(track.artist || track.subtitle || '')}">${renderArtistLinksHtml(track, { emptyText: track.subtitle || '' })}</div>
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
  if (item.kind === 'artist') {
    return `
      <div class="media-card" data-artist-id="${escapeHtml(item.browseId)}">
        <div class="card-art-wrap">
          ${
            item.thumbnail
              ? `<img src="${escapeHtml(item.thumbnail)}" alt="" referrerpolicy="no-referrer" loading="lazy" />`
              : `<svg class="card-art-fallback" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true">
                  <circle cx="12" cy="8" r="4" />
                  <path d="M4 20c1.8-3.8 5-6 8-6s6.2 2.2 8 6" />
                </svg>`
          }
          <span class="card-play-fab" aria-hidden="true">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" style="fill:none;margin-left:0"><path d="M5 12h14"/><path d="m13 6 6 6-6 6"/></svg>
          </span>
        </div>
        <div class="card-title">${escapeHtml(item.title)}</div>
        <div class="card-sub">${escapeHtml(item.subtitle || 'Artist')}</div>
      </div>
    `;
  }

  if (item.kind === 'track') {
    return `
      <div class="media-card" data-card-track="${trackDataAttr(item)}">
        <div class="card-art-wrap">
          <img src="${escapeHtml(item.thumbnail || '')}" alt="" referrerpolicy="no-referrer" loading="lazy" />
          <button class="card-play-fab" type="button" aria-label="Play ${escapeHtml(item.title)}">
            <svg viewBox="0 0 24 24"><path d="M8 5.1v13.8L19 12 8 5.1Z"/></svg>
          </button>
        </div>
        <div class="card-title">${escapeHtml(item.title)}</div>
        <div class="card-sub">${renderArtistLinksHtml(item, { emptyText: item.subtitle || '' })}</div>
      </div>
    `;
  }

  return `
    <div class="media-card" data-browse-id="${escapeHtml(item.browseId)}">
      <div class="card-art-wrap">
        <img src="${escapeHtml(item.thumbnail || '')}" alt="" referrerpolicy="no-referrer" loading="lazy" />
        <button class="card-play-fab" data-play-browse="${escapeHtml(item.browseId)}" type="button" aria-label="Play ${escapeHtml(item.title)}">
          <svg viewBox="0 0 24 24"><path d="M8 5.1v13.8L19 12 8 5.1Z"/></svg>
        </button>
      </div>
      <div class="card-title">${escapeHtml(item.title)}</div>
      <div class="card-sub">${renderSubtitleWithArtistLinks(item, item.kind === 'album' ? 'Album' : 'Playlist')}</div>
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
        ${
          track
            ? renderArtistLinksHtml(track, { emptyText: 'YouTube Music' })
            : 'Pick a song below or search to start Discord radio'
        }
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
  el.mainContent.scrollTop = 0;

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

  const subtitleHtml = renderSubtitleWithArtistLinks(
    { subtitle: playlist.subtitle, artists: playlist.artists },
    `${playlist.tracks.length} tracks`,
  );

  el.mainContent.innerHTML = `
    <div class="playlist-hero">
      <img class="playlist-hero-art" src="${escapeHtml(playlist.thumbnail || '')}" alt="" referrerpolicy="no-referrer" />
      <div class="playlist-hero-meta">
        <h1>${escapeHtml(playlist.title)}</h1>
        <div class="muted">${subtitleHtml}</div>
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

function formatSubscriberLabel(subscribers) {
  if (!subscribers) return '';
  if (/subscriber|audience|listener/i.test(subscribers)) {
    return subscribers;
  }
  return `${subscribers} subscribers`;
}

async function openArtistView(browseId, { force = false } = {}) {
  if (!browseId) return;
  closeSearchDropdown();
  el.sidebar?.classList.remove('open');
  el.queueDock?.classList.remove('open');

  state.view = 'artist';
  state.artistBrowseId = browseId;
  setActiveNav('');
  el.mainContent.scrollTop = 0;

  let artist = !force ? state.artistCache.get(browseId) : null;
  if (!artist) {
    showSkeleton();
    try {
      artist = await api(`/api/ytm/artist/${encodeURIComponent(browseId)}`);
      state.artistCache.set(browseId, artist);
      if (artist?.name) {
        state.artistNameCache.set(artist.name.trim().toLowerCase(), browseId);
      }
    } catch (error) {
      el.mainContent.innerHTML = `<div class="empty-state"><h3>Could not load artist profile</h3><p>${escapeHtml(error.message)}</p></div>`;
      return;
    }
  }

  const subLabel = formatSubscriberLabel(artist.subscribers);
  const hasTopSongs = Array.isArray(artist.topSongs) && artist.topSongs.length > 0;
  const canPlay = hasTopSongs || Boolean(artist.radioEndpoint) || Boolean(artist.shuffleEndpoint);
  const canShuffle = Boolean(artist.shuffleEndpoint) || hasTopSongs;

  const heroArtHtml = artist.thumbnail
    ? `<img src="${escapeHtml(artist.thumbnail)}" alt="" referrerpolicy="no-referrer" />`
    : `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true">
        <circle cx="12" cy="8" r="4" />
        <path d="M4 20c1.8-3.8 5-6 8-6s6.2 2.2 8 6" />
      </svg>`;

  const parts = [
    `
      <section class="artist-hero" aria-label="${escapeHtml(artist.name)} profile">
        <div class="artist-hero-art">${heroArtHtml}</div>
        <div class="artist-hero-meta">
          <h1>${escapeHtml(artist.name)}</h1>
          <div class="artist-hero-stats">
            <span class="artist-role-pill">Artist</span>
            ${subLabel ? `<span class="num">${escapeHtml(subLabel)}</span>` : ''}
          </div>
          <div class="hero-actions">
            ${
              canPlay
                ? '<button id="artist-play-btn" class="btn-primary" type="button">Play top songs</button>'
                : ''
            }
            ${
              canShuffle
                ? '<button id="artist-shuffle-btn" class="btn-secondary" type="button">Shuffle</button>'
                : ''
            }
            ${
              artist.radioEndpoint
                ? '<button id="artist-radio-btn" class="btn-secondary" type="button">Start mix</button>'
                : ''
            }
          </div>
        </div>
      </section>
    `,
  ];

  if (hasTopSongs) {
    parts.push(`
      <section class="shelf">
        <div class="shelf-header">
          <h2 class="shelf-title">Top songs</h2>
          ${
            artist.topSongsBrowseId
              ? `<button class="text-btn" data-browse-id="${escapeHtml(artist.topSongsBrowseId)}" type="button">See all</button>`
              : ''
          }
        </div>
        <div class="track-list" data-artist-top="${escapeHtml(browseId)}">
          ${artist.topSongs.map((track, idx) => renderTrackRow(track, { playlistIndex: idx })).join('')}
        </div>
      </section>
    `);
  }

  for (const shelf of artist.shelves ?? []) {
    const body =
      shelf.layout === 'list'
        ? `<div class="quick-grid">${shelf.items.map((item) => (item.kind === 'track' ? renderTrackRow(item) : renderMediaCard(item))).join('')}</div>`
        : `<div class="card-rail">${shelf.items.map(renderMediaCard).join('')}</div>`;
    parts.push(`
      <section class="shelf">
        <div class="shelf-header"><h2 class="shelf-title">${escapeHtml(shelf.title)}</h2></div>
        ${body}
      </section>
    `);
  }

  if (!hasTopSongs && !(artist.shelves?.length > 0)) {
    parts.push(
      '<div class="empty-state"><h3>No releases listed</h3><p>This artist profile has no public tracks or albums available right now.</p></div>',
    );
  }

  el.mainContent.innerHTML = parts.join('');
  highlightPlayingRows();
}

async function openArtistByName(rawName) {
  const name = String(rawName ?? '').trim();
  if (!name) return;

  const key = name.toLowerCase();
  const cachedId = state.artistNameCache.get(key);
  if (cachedId) {
    await openArtistView(cachedId);
    return;
  }

  closeSearchDropdown();
  el.sidebar?.classList.remove('open');
  el.queueDock?.classList.remove('open');
  state.view = 'artist';
  setActiveNav('');
  el.mainContent.scrollTop = 0;
  showSkeleton();

  try {
    const data = await api(`/api/ytm/artist/resolve?name=${encodeURIComponent(name)}`);
    if (data?.artist?.browseId) {
      state.artistNameCache.set(key, data.artist.browseId);
      await openArtistView(data.artist.browseId);
      return;
    }
  } catch (error) {
    toast(error.message, { error: true });
  }

  el.searchInput.value = name;
  syncSearchInputChrome();
  state.searchQuery = name;
  await openView('search');
}

async function renderSearchView(query) {
  const trimmed = query.trim();
  if (!trimmed) {
    await openView('home');
    return;
  }

  closeSearchDropdown();
  el.mainContent.scrollTop = 0;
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
        : tr.kind === 'artist'
          ? `data-artist-id="${escapeHtml(tr.browseId)}"`
          : `data-browse-id="${escapeHtml(tr.browseId)}"`;
    const kindLabel =
      tr.kind === 'artist'
        ? 'Artist'
        : tr.kind === 'track'
          ? 'Song'
          : tr.kind === 'album'
            ? 'Album'
            : 'Playlist';
    const artHtml = tr.thumbnail
      ? `<img src="${escapeHtml(tr.thumbnail)}" alt="" referrerpolicy="no-referrer" />`
      : `<div class="top-result-art-fallback" aria-hidden="true">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6">
            <circle cx="12" cy="8" r="4" />
            <path d="M4 20c1.8-3.8 5-6 8-6s6.2 2.2 8 6" />
          </svg>
        </div>`;

    parts.push(`
      <section class="shelf">
        <h2 class="shelf-title">Top result</h2>
        <div class="top-result-card" ${attrs}>
          ${artHtml}
          <div class="top-result-body">
            <div class="top-result-head">
              <span class="suggest-kind-tag ${tr.kind === 'artist' ? 'artist' : ''}">${escapeHtml(kindLabel)}</span>
            </div>
            <div class="card-title">${escapeHtml(tr.title)}</div>
            <div class="muted">${
              tr.kind === 'artist'
                ? escapeHtml(tr.subtitle || 'Artist')
                : renderSubtitleWithArtistLinks(tr, tr.artist || '')
            }</div>
          </div>
        </div>
      </section>
    `);
  }

  if (results.artists?.length) {
    parts.push(`
      <section class="shelf">
        <h2 class="shelf-title">Artists</h2>
        <div class="card-rail">${results.artists.map(renderMediaCard).join('')}</div>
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
  highlightPlayingRows();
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

async function playTrackList(tracks, { startIndex = 0, shuffle = false } = {}) {
  const guildId = requireGuildId();
  if (!guildId || !Array.isArray(tracks) || tracks.length === 0) return;
  try {
    const list = [...tracks];
    let index = startIndex;
    if (shuffle) {
      for (let i = list.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [list[i], list[j]] = [list[j], list[i]];
      }
      index = 0;
    }
    const data = await api(`/api/guilds/${encodeURIComponent(guildId)}/play`, {
      method: 'POST',
      body: { tracks: list, startIndex: index, enableAutoplay: true },
    });
    setPlayerSnapshot(guildId, data.player);
  } catch (error) {
    toast(error.message, { error: true });
  }
}

async function playRadioSeed(radioSeed, label = 'Starting artist mix') {
  const guildId = requireGuildId();
  if (!guildId || !radioSeed) return;
  try {
    toast(label);
    const data = await api(`/api/guilds/${encodeURIComponent(guildId)}/play`, {
      method: 'POST',
      body: { radioSeed, enableAutoplay: true },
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

/* ---------- Instant Search Dropdown ---------- */

function syncSearchInputChrome() {
  const hasValue = Boolean(el.searchInput.value.length > 0);
  el.searchClearBtn?.classList.toggle('hidden', !hasValue);
  el.searchKbdHint?.classList.toggle('hidden', hasValue);
}

function setSearchLoading(loading) {
  clearTimeout(state.suggest.spinnerTimer);
  if (loading) {
    state.suggest.spinnerTimer = setTimeout(() => {
      el.searchSpinner?.classList.remove('hidden');
    }, 120);
  } else {
    el.searchSpinner?.classList.add('hidden');
  }
}

function closeSearchDropdown() {
  clearTimeout(state.suggest.timer);
  setSearchLoading(false);
  if (state.suggest.controller) {
    state.suggest.controller.abort();
    state.suggest.controller = null;
  }
  state.suggest.open = false;
  state.suggest.activeIndex = -1;
  if (el.searchDropdown) {
    el.searchDropdown.classList.add('hidden');
  }
  el.searchInput?.setAttribute('aria-expanded', 'false');
  el.searchInput?.removeAttribute('aria-activedescendant');
}

function formatSuggestionQueryHtml(suggestion, typed) {
  const cleanTyped = typed.trim();
  if (
    cleanTyped &&
    suggestion.toLowerCase().startsWith(cleanTyped.toLowerCase())
  ) {
    const prefix = suggestion.slice(0, cleanTyped.length);
    const rest = suggestion.slice(cleanTyped.length);
    return `<span class="suggest-query-prefix">${escapeHtml(prefix)}</span><span class="suggest-query-match">${escapeHtml(rest)}</span>`;
  }
  return `<span class="suggest-query-match">${escapeHtml(suggestion)}</span>`;
}

function renderSearchDropdown(query, { items = [], queries = [] } = {}) {
  if (!el.searchDropdown) return;
  const trimmed = query.trim();
  if (!trimmed) {
    closeSearchDropdown();
    return;
  }

  const entries = [];
  let html = '';

  if (items.length > 0) {
    html += '<div class="suggest-group-label">Direct matches</div>';
    for (const item of items) {
      const idx = entries.length;
      entries.push({ type: 'item', item });

      const kindLabel =
        item.kind === 'artist'
          ? 'Artist'
          : item.kind === 'track'
            ? 'Song'
            : item.kind === 'album'
              ? 'Album'
              : 'Playlist';

      const thumbHtml = item.thumbnail
        ? `<img src="${escapeHtml(item.thumbnail)}" alt="" referrerpolicy="no-referrer" />`
        : `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true">
            ${
              item.kind === 'artist'
                ? '<circle cx="12" cy="8" r="4" /><path d="M4 20c1.8-3.8 5-6 8-6s6.2 2.2 8 6" />'
                : '<circle cx="12" cy="12" r="8" /><circle cx="12" cy="12" r="2" />'
            }
          </svg>`;

      const subHtml =
        item.kind === 'track'
          ? (() => {
              const artistHtml = renderArtistLinksHtml(item, { emptyText: '' });
              const durHtml = item.durationMs
                ? `${artistHtml ? ' · ' : ''}${escapeHtml(formatTime(item.durationMs))}`
                : '';
              return artistHtml || durHtml
                ? `${artistHtml}${durHtml}`
                : escapeHtml(item.subtitle || 'Song');
            })()
          : item.kind === 'artist'
            ? escapeHtml(item.subtitle || kindLabel)
            : renderSubtitleWithArtistLinks(item, kindLabel);

      const rightHtml =
        item.kind === 'track'
          ? `<span class="suggest-queue-btn" role="button" tabindex="-1" data-suggest-queue="${idx}" title="Add to queue">+ Queue</span>`
          : `<span class="suggest-kind-tag ${item.kind === 'artist' ? 'artist' : ''}">${escapeHtml(kindLabel)}</span>`;

      html += `
        <div
          id="suggest-opt-${idx}"
          class="suggest-row"
          role="option"
          aria-selected="false"
          data-suggest-idx="${idx}"
        >
          <div class="suggest-thumb">${thumbHtml}</div>
          <div class="suggest-meta">
            <div class="suggest-title">${escapeHtml(item.title)}</div>
            <div class="suggest-sub">${subHtml}</div>
          </div>
          <div class="suggest-right">${rightHtml}</div>
        </div>
      `;
    }
  }

  if (queries.length > 0) {
    html += '<div class="suggest-group-label">Suggestions</div>';
    for (const q of queries) {
      const idx = entries.length;
      entries.push({ type: 'query', query: q.query });
      const iconSvg = q.isHistory
        ? `<svg class="suggest-query-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M3 12a9 9 0 1 0 3-6.7L3 8" /><path d="M3 3v5h5" /><path d="M12 7v5l3.5 2" />
          </svg>`
        : `<svg class="suggest-query-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" />
          </svg>`;

      html += `
        <div
          id="suggest-opt-${idx}"
          class="suggest-row suggest-query-row"
          role="option"
          aria-selected="false"
          data-suggest-idx="${idx}"
        >
          ${iconSvg}
          <span class="suggest-query-text">${formatSuggestionQueryHtml(q.query, trimmed)}</span>
        </div>
      `;
    }
  }

  const footerIdx = entries.length;
  entries.push({ type: 'all', query: trimmed });
  html += `
    <div
      id="suggest-opt-${footerIdx}"
      class="suggest-row suggest-footer-row"
      role="option"
      aria-selected="false"
      data-suggest-idx="${footerIdx}"
    >
      <span>See all results for “${escapeHtml(trimmed)}”</span>
      <span class="suggest-enter-hint">Enter ↵</span>
    </div>
  `;

  state.suggest.entries = entries;
  state.suggest.query = trimmed;
  state.suggest.activeIndex = -1;
  state.suggest.open = true;
  el.searchDropdown.innerHTML = html;
  el.searchDropdown.classList.remove('hidden');
  el.searchInput.setAttribute('aria-expanded', 'true');
  el.searchInput.removeAttribute('aria-activedescendant');
}

function setActiveSuggestion(nextIndex) {
  const count = state.suggest.entries.length;
  if (!state.suggest.open || count === 0) return;

  const clamped =
    nextIndex < 0 ? count - 1 : nextIndex >= count ? 0 : nextIndex;
  state.suggest.activeIndex = clamped;

  const rows = el.searchDropdown.querySelectorAll('[data-suggest-idx]');
  for (const row of rows) {
    const isSelected = Number(row.dataset.suggestIdx) === clamped;
    row.classList.toggle('is-active', isSelected);
    row.setAttribute('aria-selected', String(isSelected));
    if (isSelected) {
      row.scrollIntoView({ block: 'nearest' });
      el.searchInput.setAttribute('aria-activedescendant', row.id);
    }
  }
}

async function selectSuggestionEntry(index) {
  const entry = state.suggest.entries[index];
  if (!entry) return;

  if (entry.type === 'query' || entry.type === 'all') {
    el.searchInput.value = entry.query;
    syncSearchInputChrome();
    state.searchQuery = entry.query;
    closeSearchDropdown();
    await openView('search');
    return;
  }

  if (entry.type === 'item') {
    const item = entry.item;
    closeSearchDropdown();
    if (item.kind === 'artist' && item.browseId) {
      await openArtistView(item.browseId);
    } else if (item.kind === 'track') {
      await playTrack(item, { radio: true });
    } else if (item.browseId) {
      await openPlaylistView(item.browseId);
    }
  }
}

async function fetchSearchSuggestions(rawQuery) {
  const trimmed = rawQuery.trim();
  if (!trimmed) {
    closeSearchDropdown();
    return;
  }

  if (state.suggest.controller) {
    state.suggest.controller.abort();
  }
  const controller = new AbortController();
  state.suggest.controller = controller;
  const seq = ++state.suggest.seq;
  setSearchLoading(true);

  try {
    const res = await fetch(
      `/api/ytm/suggestions?q=${encodeURIComponent(trimmed)}`,
      { signal: controller.signal },
    );
    if (res.status === 401) {
      closeSearchDropdown();
      el.authGate.classList.remove('hidden');
      return;
    }
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    if (seq !== state.suggest.seq) return;
    if (document.activeElement !== el.searchInput && !state.suggest.open) {
      return;
    }
    renderSearchDropdown(trimmed, data);
  } catch (error) {
    if (error?.name === 'AbortError') return;
  } finally {
    if (seq === state.suggest.seq) {
      setSearchLoading(false);
    }
  }
}

function scheduleSearchSuggestions() {
  syncSearchInputChrome();
  const value = el.searchInput.value.trim();
  clearTimeout(state.suggest.timer);

  if (!value) {
    closeSearchDropdown();
    return;
  }

  state.suggest.timer = setTimeout(() => {
    void fetchSearchSuggestions(value);
  }, 150);
}

el.searchInput.addEventListener('input', () => {
  scheduleSearchSuggestions();
});

el.searchInput.addEventListener('focus', () => {
  syncSearchInputChrome();
  const value = el.searchInput.value.trim();
  if (value) {
    if (state.suggest.query === value && state.suggest.entries.length > 0) {
      state.suggest.open = true;
      el.searchDropdown?.classList.remove('hidden');
      el.searchInput.setAttribute('aria-expanded', 'true');
    } else {
      scheduleSearchSuggestions();
    }
  }
});

el.searchInput.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && state.suggest.open) {
    event.preventDefault();
    event.stopPropagation();
    closeSearchDropdown();
    return;
  }

  if (!state.suggest.open) {
    if (event.key === 'ArrowDown' && el.searchInput.value.trim()) {
      event.preventDefault();
      void fetchSearchSuggestions(el.searchInput.value);
    }
    return;
  }

  if (event.key === 'ArrowDown') {
    event.preventDefault();
    setActiveSuggestion(state.suggest.activeIndex + 1);
  } else if (event.key === 'ArrowUp') {
    event.preventDefault();
    setActiveSuggestion(state.suggest.activeIndex - 1);
  } else if (event.key === 'Enter' && state.suggest.activeIndex >= 0) {
    event.preventDefault();
    void selectSuggestionEntry(state.suggest.activeIndex);
  }
});

el.searchClearBtn?.addEventListener('click', () => {
  el.searchInput.value = '';
  syncSearchInputChrome();
  closeSearchDropdown();
  el.searchInput.focus();
});

el.searchDropdown?.addEventListener('mousedown', (event) => {
  event.preventDefault();
});

el.searchDropdown?.addEventListener('click', (event) => {
  if (handleArtistLinkClick(event)) {
    return;
  }
  const queueBtn = event.target.closest('[data-suggest-queue]');
  if (queueBtn) {
    event.stopPropagation();
    const idx = Number(queueBtn.dataset.suggestQueue);
    const entry = state.suggest.entries[idx];
    if (entry?.type === 'item' && entry.item.kind === 'track') {
      void enqueueTrack(entry.item, { next: false });
    }
    return;
  }

  const row = event.target.closest('[data-suggest-idx]');
  if (!row) return;
  void selectSuggestionEntry(Number(row.dataset.suggestIdx));
});

el.searchForm.addEventListener('focusout', (event) => {
  if (event.relatedTarget && el.searchForm.contains(event.relatedTarget)) {
    return;
  }
  closeSearchDropdown();
});

document.addEventListener('pointerdown', (event) => {
  if (state.suggest.open && !el.searchForm.contains(event.target)) {
    closeSearchDropdown();
  }
});

el.searchForm.addEventListener('submit', (event) => {
  event.preventDefault();
  closeSearchDropdown();
  state.searchQuery = el.searchInput.value;
  void openView('search');
});

function handleArtistLinkClick(event) {
  const link = event.target.closest('.artist-link');
  if (!link) return false;
  event.preventDefault();
  event.stopPropagation();
  const artistId = link.dataset.artistId;
  const artistName = link.dataset.artistName;
  if (artistId) {
    void openArtistView(artistId);
  } else if (artistName) {
    void openArtistByName(artistName);
  }
  return true;
}

el.nowArtist.addEventListener('click', (event) => {
  handleArtistLinkClick(event);
});

el.mainContent.addEventListener('click', (event) => {
  if (handleArtistLinkClick(event)) {
    return;
  }
  if (event.target.id === 'artist-play-btn' && state.artistBrowseId) {
    const artist = state.artistCache.get(state.artistBrowseId);
    if (artist?.topSongs?.length) {
      void playTrackList(artist.topSongs, { startIndex: 0 });
    } else if (artist?.radioEndpoint || artist?.shuffleEndpoint) {
      void playRadioSeed(
        artist.radioEndpoint ?? artist.shuffleEndpoint,
        `Playing ${artist.name}`,
      );
    }
    return;
  }
  if (event.target.id === 'artist-shuffle-btn' && state.artistBrowseId) {
    const artist = state.artistCache.get(state.artistBrowseId);
    if (artist?.shuffleEndpoint) {
      void playRadioSeed(artist.shuffleEndpoint, `Shuffling ${artist.name}`);
    } else if (artist?.topSongs?.length) {
      void playTrackList(artist.topSongs, { shuffle: true });
    }
    return;
  }
  if (event.target.id === 'artist-radio-btn' && state.artistBrowseId) {
    const artist = state.artistCache.get(state.artistBrowseId);
    if (artist?.radioEndpoint) {
      void playRadioSeed(artist.radioEndpoint, `Starting ${artist.name} mix`);
    }
    return;
  }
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
    const artistTopContainer = trackRow.closest('[data-artist-top]');
    if (artistTopContainer && trackRow.dataset.playlistIndex != null) {
      const artist = state.artistCache.get(artistTopContainer.dataset.artistTop);
      if (artist?.topSongs?.length) {
        void playTrackList(artist.topSongs, {
          startIndex: Number(trackRow.dataset.playlistIndex),
        });
        return;
      }
    }
    const track = JSON.parse(trackRow.dataset.track);
    void playTrack(track, { radio: true });
    return;
  }

  const artistCard = event.target.closest('[data-artist-id]');
  if (artistCard) {
    void openArtistView(artistCard.dataset.artistId);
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
  if (handleArtistLinkClick(event)) {
    return;
  }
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
