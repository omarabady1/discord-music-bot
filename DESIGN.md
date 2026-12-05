---
name: Discord Music Remote
description: Bathypelagic Mission Control — a hairline-ruled, tri-polarity audio telemetry desk for Discord voice routing and YouTube Music control across Deep Dive, Blueprint, and Seamless Cyclorama themes.
colors:
  abyssal-ground: "#050b12"
  pelagic-surface: "#08131f"
  bathyal-raised: "#0d1d2e"
  bathyal-raised-hover: "#12273d"
  steel-border: "#162c40"
  steel-border-strong: "#254863"
  hairline-rule: "#122436"
  spine-line: "#1b364d"
  ice-mist-ink: "#e6f1f7"
  slate-muted-ink: "#93b0c4"
  sonar-faint-ink: "#7494ab"
  pelagic-cyan: "#4dc4d8"
  pelagic-cyan-bright: "#70d7e8"
  abyssal-accent-ink: "#041019"
  pelagic-wash: "rgba(77, 196, 216, 0.14)"
  pelagic-wash-strong: "rgba(77, 196, 216, 0.24)"
  signal-emerald: "#3ecf8e"
  signal-emerald-ink: "#6ee7b0"
  signal-emerald-soft: "rgba(62, 207, 142, 0.14)"
  coral-danger: "#f0717a"
  coral-danger-soft: "rgba(240, 113, 122, 0.15)"
  amber-warning-ink: "#f0c46c"
  amber-warning-bg: "rgba(229, 178, 84, 0.12)"
  blueprint-ground: "#eaf1f6"
  blueprint-surface: "#f5f9fc"
  blueprint-raised: "#e1ecf3"
  blueprint-raised-hover: "#d3e2ec"
  blueprint-border: "#bed1de"
  blueprint-border-strong: "#8ba8bc"
  blueprint-rule: "#d4e2ec"
  blueprint-spine: "#aac1d1"
  blueprint-ink: "#071926"
  blueprint-muted-ink: "#2f4d61"
  blueprint-faint-ink: "#46657a"
  ocean-teal: "#0b7388"
  ocean-teal-bright: "#085c6e"
  ocean-teal-ink: "#ffffff"
  kelp-signal: "#127a52"
  kelp-signal-ink: "#0c593b"
  crimson-danger: "#b42b38"
  ochre-warning-ink: "#7d4706"
  cyclorama-ground: "#06060b"
  cyclorama-stage: "#08080f"
  cyclorama-surface: "#0c0d16"
  cyclorama-raised: "#131524"
  cyclorama-raised-hover: "#1b1e33"
  cyclorama-border: "#1d1f30"
  cyclorama-border-strong: "rgba(255, 255, 255, 0.14)"
  cyclorama-rule: "#161826"
  cyclorama-spine: "#23263b"
  cyclorama-ink: "#f5f6fa"
  cyclorama-muted-ink: "#9ca0b8"
  cyclorama-faint-ink: "#8489a6"
  cyclorama-hero-muted: "#b7bad2"
  cyclorama-cobalt: "#2b47ff"
  cyclorama-cobalt-ink: "#7d92ff"
  cyclorama-magenta: "#c9498f"
  cyclorama-rose: "#f06d9b"
  cyclorama-rose-bright: "#ff8ab4"
  cyclorama-dawn-bloom: "#ffd2dc"
  cyclorama-wash: "rgba(201, 73, 143, 0.16)"
  cyclorama-wash-strong: "rgba(43, 71, 255, 0.24)"
  cyclorama-danger: "#ff7a8a"
  cyclorama-warning-ink: "#f5cc7a"
typography:
  display:
    fontFamily: "'Barlow Condensed', 'Barlow', system-ui, sans-serif"
    fontSize: "36px"
    fontWeight: 700
    lineHeight: 1.02
    letterSpacing: "0.01em"
  headline:
    fontFamily: "'Barlow Condensed', 'Barlow', system-ui, sans-serif"
    fontSize: "22px"
    fontWeight: 700
    lineHeight: 1
    letterSpacing: "0.06em"
  title:
    fontFamily: "'Barlow Condensed', 'Barlow', system-ui, sans-serif"
    fontSize: "17px"
    fontWeight: 700
    lineHeight: 1.1
    letterSpacing: "0.04em"
  body:
    fontFamily: "'Barlow', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif"
    fontSize: "14px"
    fontWeight: 400
    lineHeight: 1.45
    letterSpacing: "0em"
  label:
    fontFamily: "'JetBrains Mono', ui-monospace, 'Cascadia Code', monospace"
    fontSize: "11px"
    fontWeight: 500
    lineHeight: 1.2
    letterSpacing: "0.12em"
rounded:
  pane: "0px"
  inner: "1px"
  control: "2px"
  media: "2px"
  track: "0px"
  skeleton: "0px"
  cyclorama-pane: "8px"
  cyclorama-inner: "4px"
  cyclorama-control: "6px"
  cyclorama-media: "6px"
  cyclorama-track: "4px"
  cyclorama-skeleton: "6px"
  full: "50%"
spacing:
  xs: "4px"
  sm: "8px"
  md: "12px"
  lg: "18px"
  xl: "22px"
  2xl: "26px"
  rail: "272px"
  dock: "332px"
  command: "60px"
  transport: "84px"
components:
  button-primary:
    backgroundColor: "{colors.pelagic-cyan}"
    textColor: "{colors.abyssal-accent-ink}"
    typography: "{typography.label}"
    rounded: "{rounded.control}"
    padding: "0 18px"
    height: "36px"
  button-primary-hover:
    backgroundColor: "{colors.pelagic-cyan-bright}"
  button-primary-sm:
    backgroundColor: "{colors.pelagic-cyan}"
    textColor: "{colors.abyssal-accent-ink}"
    typography: "{typography.label}"
    rounded: "{rounded.control}"
    padding: "0 16px"
    height: "32px"
  button-secondary:
    backgroundColor: "{colors.abyssal-ground}"
    textColor: "{colors.ice-mist-ink}"
    typography: "{typography.label}"
    rounded: "{rounded.control}"
    padding: "0 16px"
    height: "36px"
  button-secondary-hover:
    backgroundColor: "{colors.bathyal-raised}"
  input-search:
    backgroundColor: "{colors.abyssal-ground}"
    textColor: "{colors.ice-mist-ink}"
    typography: "{typography.body}"
    rounded: "{rounded.control}"
    padding: "0 38px"
    height: "36px"
  chip-radio:
    backgroundColor: "{colors.abyssal-ground}"
    textColor: "{colors.slate-muted-ink}"
    typography: "{typography.label}"
    rounded: "{rounded.control}"
    padding: "0 10px"
    height: "26px"
  chip-radio-active:
    backgroundColor: "{colors.pelagic-cyan}"
    textColor: "{colors.abyssal-accent-ink}"
  pill-status:
    backgroundColor: "{colors.abyssal-ground}"
    textColor: "{colors.slate-muted-ink}"
    typography: "{typography.label}"
    rounded: "{rounded.control}"
    padding: "2px 6px"
  pill-status-live:
    backgroundColor: "{colors.signal-emerald-soft}"
    textColor: "{colors.signal-emerald-ink}"
  card-media:
    backgroundColor: "{colors.pelagic-surface}"
    textColor: "{colors.ice-mist-ink}"
    rounded: "{rounded.media}"
    padding: "8px"
  card-media-hover:
    backgroundColor: "{colors.bathyal-raised}"
  nav-spine:
    backgroundColor: "{colors.pelagic-surface}"
    textColor: "{colors.slate-muted-ink}"
    typography: "{typography.label}"
    rounded: "{rounded.pane}"
    padding: "8px 16px 8px 18px"
  sidebar-listeners:
    backgroundColor: "{colors.pelagic-surface}"
    textColor: "{colors.ice-mist-ink}"
    rounded: "{rounded.pane}"
    padding: "12px 16px 14px"
  theme-menu:
    backgroundColor: "{colors.pelagic-surface}"
    textColor: "{colors.ice-mist-ink}"
    rounded: "{rounded.pane}"
    padding: "6px"
    width: "248px"
  track-row:
    backgroundColor: "{colors.abyssal-ground}"
    textColor: "{colors.ice-mist-ink}"
    typography: "{typography.body}"
    rounded: "{rounded.pane}"
    padding: "7px 10px"
  seek-bar:
    backgroundColor: "{colors.abyssal-ground}"
    textColor: "{colors.pelagic-cyan}"
    rounded: "{rounded.track}"
    height: "18px"
  home-spotlight:
    backgroundColor: "{colors.pelagic-surface}"
    textColor: "{colors.ice-mist-ink}"
    rounded: "{rounded.pane}"
    padding: "22px 24px"
---

# Design System: Discord Music Remote

## Overview

**Creative North Star: "Bathypelagic Mission Control"**

Discord Music Remote is a zero-build, real-time audio control instrument built to sit cleanly beside a desktop Discord window or operate as a crisp touch console on mobile. Rather than adopting soft, rounded consumer-streaming tropes, the interface treats voice-channel routing, playback transport, and YouTube Music radio tuning as live hydrographic telemetry inside a continuous `1px`-ruled three-column architectural frame: the left navigation and voice-routing rail (including live channel listeners), a full-width center music hero and content stage, and the right Up Next queue and radio dock.

The visual system operates across three calibrated polarities selectable from the command bar theme menu and persisted in `localStorage` (`themeMode`): a default **Deep Dive** dark mode (`#050b12` ground with `#4dc4d8` bioluminescent cyan accents) built for low-glare side-by-side desktop use, a **Blueprint** light mode (`#eaf1f6` ground with `#0b7388` deep ocean-teal accents) tuned for bright ambient environments, and **Seamless Cyclorama** (`data-theme="cyclorama"`), a stage-blackout obsidian polarity (`#06060b` ground, `#0c0d16` obsidian panels, `#1d1f30` / `rgba(255, 255, 255, 0.14)` hairline borders, `6px–8px` architectural radii, and a horizontal electric-cobalt to magenta-rose to warm dawn-bloom horizon wash). In Deep Dive and Blueprint, structural panes remain flat (`0px` radius) and flush against `1px` steel dividers, reserving `2px` micro-chamfered corners for interactive controls and specimen-framed artwork; Seamless Cyclorama softens inner stage panels to `8px` and controls/cards to `6px` while preserving the continuous desktop structural shell.

**Key Characteristics:**
- Continuous `1px` hairline structural grid unifying the command bar, three-column workspace, and aligned three-cell transport deck.
- Full-width center music hero (`148px` artwork frame, `36px` condensed headline, four live telemetry cells, notched seek bar, and inline transport controls) paired with a dedicated left-rail listeners module.
- Tri-polarity color system pairing abyssal Deep Dive dark surfaces, high-legibility Blueprint light surfaces, and Seamless Cyclorama atmospheric stage surfaces.
- Self-hosted three-voice typography pairing condensed architectural headings (`Barlow Condensed`), tabular monospace telemetry (`JetBrains Mono`), and clean multi-script track copy (`Barlow`).
- Vertical linked signal-node spine for view switching and live Discord voice-channel routing, with flat unshadowed resting surfaces and drop shadows restricted strictly to fixed overlays.

## Colors

A disciplined telemetry palette supporting both the maritime cyan/teal Deep Dive & Blueprint pair and the Seamless Cyclorama stage-blackout cobalt-to-dawn spectrum, all paired with an independent emerald live-signal indicator.

### Primary
- **Pelagic Cyan** (`#4dc4d8` dark / `#0b7388` Ocean Teal light): Primary interactive accent in Deep Dive and Blueprint for active control fills, primary action buttons, range progress fills, volume readouts, active radio mood chips, focus outlines, and connected spine beacons.
- **Pelagic Cyan Bright** (`#70d7e8` dark / `#085c6e` light): Hover state for primary filled buttons and central transport play controls in Deep Dive and Blueprint.
- **Abyssal Accent Ink** (`#041019` dark / `#ffffff` light & cyclorama): High-contrast foreground text and icon ink placed inside filled primary buttons, active chips, hover card play triggers, and transport play keys.
- **Pelagic Wash** (`rgba(77, 196, 216, 0.14)` and `0.24` strong in dark; `rgba(11, 115, 136, 0.12)` and `0.2` strong in light): Horizontal active-row gradients, node beacon halos, checked switch tracks, active mobile tabs, and the radial caustic behind the full-width center music hero and playlist hero.
- **Cyclorama Horizon Spectrum** (`#2b47ff` Electric Cobalt → `#c9498f` / `#f06d9b` Magenta-Rose → `#ffd2dc` Warm Dawn Bloom; accessible cobalt ink `#7d92ff` for focus/hover borders and brand mark): Governs Seamless Cyclorama (`data-theme="cyclorama"`) primary CTA gradients (`#2b47ff` → `#c9498f` → `#f06d9b` under a calibrated dark contrast scrim), seek/progress/volume fills, active radio chips, active nav/voice/track washes (`rgba(43, 71, 255, 0.24)` → `rgba(201, 73, 143, 0.15)`), rose active spine beacons, and the horizontal center music hero and playlist hero backdrops.

### Secondary
- **Signal Emerald** (`#3ecf8e` dark & cyclorama / `#127a52` Kelp Signal light; ink `#6ee7b0` dark & cyclorama / `#0c593b` light; soft wash `rgba(62, 207, 142, 0.14)` dark & cyclorama / `rgba(18, 122, 82, 0.12)` light): Dedicated exclusively to live operational telemetry—WebSocket `LIVE` badges, active audio stream dots, occupied voice-channel node cores, connected room pills, `TX //` channel badges, and prefetched next-track indicators.
- **Coral Danger** (`#f0717a` dark / `#ff7a8a` cyclorama / `#b42b38` light; soft wash `rgba(240, 113, 122, 0.15)` dark / `rgba(255, 122, 138, 0.15)` cyclorama / `rgba(180, 43, 56, 0.12)` light): Offline WebSocket alerts, queue-item removal hovers, form errors, and error toast borders.
- **Amber Warning** (`#f0c46c` ink on `rgba(229, 178, 84, 0.12)` dark; `#f5cc7a` on `rgba(240, 196, 108, 0.12)` cyclorama; `#7d4706` on `rgba(154, 91, 12, 0.12)` light): Reserved for YouTube Music authentication and cookie-expiry warning banners.

### Neutral
- **Abyssal / Void Ground** (`#050b12` dark / `#eaf1f6` light / `#06060b` & `#08080f` stage in cyclorama): Base viewport backdrop, recessed input wells, empty artwork frames, queue group headers, and slider tracks.
- **Obsidian / Pelagic Surface** (`#08131f` dark / `#f5f9fc` light / `#0c0d16` cyclorama): Structural rails, command bar, transport deck, queue dock, media cards, theme menu, and the center music hero.
- **Raised & Hover** (`#0d1d2e` and `#12273d` dark; `#e1ecf3` and `#d3e2ec` light; `#131524` and `#1b1e33` cyclorama): Hover fills for spine rows, secondary controls, media cards, queue items, Quick Picks action overlays, and floating toast cards.
- **Structural Rules & Borders** (`#122436` subtle rule, `#162c40` pane border, `#254863` strong control border, `#1b364d` spine line in dark; `#d4e2ec`, `#bed1de`, `#8ba8bc`, `#aac1d1` in light; `#161826`, `#1d1f30`, `rgba(255, 255, 255, 0.14)`, `#23263b` in cyclorama): Continuous `1px` dividers separating every workspace zone and interactive control frame.
- **Inks** (`#e6f1f7` primary, `#93b0c4` muted, `#7494ab` faint in dark; `#071926`, `#2f4d61`, `#46657a` in light; `#f5f6fa` stage-white, `#9ca0b8` silver-lavender muted, `#8489a6` faint, `#b7bad2` hero metadata in cyclorama): Three-step typographic contrast hierarchy tuned for high-density track lists and telemetry labels, keeping all text `>=4.5:1` over dark scrims.

### Named Rules
**The Signal-vs-Action Rule.** Pelagic Cyan (Deep Dive), Ocean Teal (Blueprint), or the Cyclorama Cobalt-to-Rose spectrum (Seamless Cyclorama) governs user agency and active selection; Signal Emerald governs live operational state (WebSocket connectivity, occupied voice rooms, `TX //` stream badges, active stream dots, and prefetched buffers). Never use emerald for clickable primary buttons or cyan/rose for passive connection health.

**The Multi-Polarity Parity Rule.** Every semantic surface, border, radius, and signal role resolves through `:root` custom properties under `data-theme="dark"`, `data-theme="light"`, and `data-theme="cyclorama"` (pre-applied before first paint via the `<head>` `themeMode` FOUC guard). Never hardcode theme-specific hex colors on layout elements without per-theme tokens.

## Typography

**Display Font:** `Barlow Condensed` (fallback: `Barlow`, `system-ui`, `sans-serif`)
**Body Font:** `Barlow` (fallback: `-apple-system`, `BlinkMacSystemFont`, `'Segoe UI'`, `sans-serif`)
**Label/Mono Font:** `JetBrains Mono` (fallback: `ui-monospace`, `'Cascadia Code'`, `monospace`)

**Character:** Compact industrial clarity—narrow `Barlow Condensed` titles maximize horizontal room for long track and channel names, `JetBrains Mono` enforces strict tabular alignment across counters and timestamps, and `Barlow` keeps artist credits and queue metadata effortless to scan.

### Hierarchy
- **Display** (`Barlow Condensed`, 700, `36px` desktop / `26px` mobile spotlight title, line-height `1.02`, letter-spacing `0.01em`; `28px` playlist hero `h1`, line-height `1.05`, letter-spacing `0.02em`, uppercase): Full-width center music hero track title and playlist detail hero headings.
- **Headline** (`Barlow Condensed`, 700, `22px`, line-height `1`, letter-spacing `0.05em`–`0.06em`, uppercase): Primary view headers (`HOME`, `YOUR LIBRARY`, `LISTENING HISTORY`, `SEARCH RESULTS`) and the `22px` auth gate dialog title.
- **Title** (`Barlow Condensed`, 700, `17px` brand mark / `16px` sidebar channel name, line-height `1.1`, letter-spacing `0.03em`–`0.04em`, uppercase): Top-left `MUSIC REMOTE` wordmark and active Discord voice-channel name inside the left-rail listeners module.
- **Body** (`Barlow`, 400–600, `14px` base & track row title / `14.5px` spotlight artist / `13.5px` search input, card title & transport title / `13px` guild select, voice room name, toggle title, queue item title & empty-state prose / `12.5px` track artist, telemetry duration sub & form error / `12px` listener chip, queue sub, transport artist & YTM banner, line-height `1.45` base): Track titles, artist credits, search input text, and control labels; empty-state prose constrains line length to `40ch`.
- **Label** (`JetBrains Mono`, 500–600, `12px` shelf title, spine label, primary/secondary button & toast / `11.5px` view subtitle, dock header, small spotlight/sidebar button, timecode & volume readout / `11px` rail heading, rail unit, status pill, TX badge, keycap hint, theme toggle, theme option name, telemetry key, card subtitle, voice member count, queue group header, queue index, mini-action, radio chip & mobile tab, letter-spacing `0.04em`–`0.12em`, uppercase): Micro-labels and interactive triggers. Larger `24px` (`20px` mobile) `JetBrains Mono` 600 numerals (`-0.02em` tracking, `1.15` line-height) power the Elapsed, Output Gain, Queued, and Autoplay telemetry readouts.

### Named Rules
**The Tabular Telemetry Rule.** All dynamic numeric readouts—timecodes, elapsed counters, volume percentages, queue indices, listener counts, and queue badges—must use `JetBrains Mono` with `font-variant-numeric: tabular-nums` so ticking playback never causes horizontal jitter.

**The Plaintext Script Rule.** Track titles and artist credits across the center music hero, track rows, queue items, and transport bar apply `unicode-bidi: plaintext` with single-line ellipsis truncation (`2`-line clamp on `.spotlight-title` and `.card-title`) to preserve natural directionality for multi-script YouTube Music metadata.

## Layout

The desktop shell is a full-viewport (`100dvh`, `overflow: hidden`) three-row CSS grid aligned vertically across three columns (`272px` left rail, `minmax(0, 1fr)` center stage, `332px` right queue dock):

- **Command Bar (`60px` height):** Top row matching the three workspace columns—left brand and WebSocket pill (`14px` horizontal padding), center search form (`max-width: 560px`, `26px` horizontal padding), and right theme switcher (`18px` horizontal padding).
- **Left Rail (`272px` width):** Scrollable vertical column divided by `1px` `--border` sections—`Views` spine navigation (`4` views), `Discord output` guild selector + `220px` max-height voice-channel spine list, and a bottom-pinned `#sidebar-listeners` module (`margin-top: auto`, `padding: 12px 16px 14px`, `border-top: 1px solid var(--border)`).
- **Center Stage (`stage-scroll`):** Single scrolling vertical column with `22px 26px 36px` padding and `26px` section gaps. Opens with the `view-header` and full-width `home-spotlight` (`148px` artwork + `1fr` telemetry body, `gap: 22px`, `padding: 22px 24px`), followed by a 2-column `quick-grid` (`repeat(auto-fill, minmax(340px, 1fr))`, `gap: 0 22px`), `168px` horizontal `card-rail` shelves (`14px` gap), or responsive `card-grid` (`repeat(auto-fill, minmax(168px, 1fr))`, `18px 14px` gap).
- **Transport Bar (`84px` height):** Bottom row locked to the same `272px / 1fr / 332px` column tracks—left `48px` artwork and now-playing summary with Like button, center transport buttons and `560px` max-width seek bar, right mute and `120px` volume slider.
- **Responsive Breakpoints:**
  - **Tablet (`<= 1120px`):** Collapses `.command-bar` to `272px / 1fr / auto` and `.app-shell` to two columns (`272px` rail + `1fr` stage), reflows `.transport-bar` to `minmax(210px, 1fr) minmax(260px, 1.4fr) minmax(170px, 0.8fr)`, and converts `.queue-dock` into a `min(360px, 92vw)` fixed right slide-over drawer.
  - **Mobile (`<= 760px`):** Sets `--command-height: 56px` and `--transport-height: 132px`, reserves `48px` at the bottom for `.mobile-nav`, hides `.command-brand`, `.theme-toggle-label`, `.theme-caret`, and `.kbd-hint`, turns `.sidebar` into a `min(290px, 86vw)` fixed left drawer, collapses `.home-spotlight` to `1fr` with `96px` artwork and `26px` title, stacks `quick-grid` to `1fr`, stacks `.transport-bar` into a 3-row mobile deck, and mounts the `48px` 4-column `.mobile-nav`.

## Elevation & Depth

Depth is expressed through stepped tonal layers (`ground` → `surface` → `raised`) and continuous `1px` structural dividers rather than ambient card shadows. At rest, every workspace pane, hero container, track row, and media card sits completely flat against its hairline boundary.

### Shadow Vocabulary
- **Overlay Elevation** (`--shadow-overlay`: `0 18px 42px rgba(2, 6, 11, 0.72)` dark / `0 16px 36px rgba(7, 25, 38, 0.14)` light / `0 20px 48px rgba(3, 3, 8, 0.8)` cyclorama): Applied solely to floating layers that interrupt the grid—`.auth-card`, `.theme-menu`, `.toast` notifications, and mobile slide-over drawers (`.sidebar`, `.queue-dock`).
- **Beacon Halo** (`0 0 0 3px var(--accent-wash)` in dark & light, `0 0 0 3px rgba(240, 109, 155, 0.2)` in cyclorama, and `0 0 0 3px var(--signal-soft)`): Micro-ring glow around active spine nodes and live audio status dots.
- **Atmospheric Hero Backdrop**: In Deep Dive and Blueprint, `.home-spotlight` and `.playlist-hero` layer an elliptical radial wash (`var(--accent-wash)`) with a `24px × 24px` subtle `1px` coordinate grid SVG (on `.home-spotlight`). In Seamless Cyclorama, `.home-spotlight` and `.playlist-hero` replace the coordinate grid with a full-width horizontal cyclorama horizon gradient (`#2b47ff` → `#c9498f` → `#f06d9b` → `#ffd2dc`) veiled by multi-stop dark stage scrims preserving `>=4.5:1` contrast.

### Named Rules
**The Hairline Over Shadow Rule.** Resting panels, cards, inputs, and buttons never cast box shadows. Structural separation comes strictly from `1px` `--border` / `--rule` lines and stepped surface contrast; shadows are permitted only on fixed overlays (`--shadow-overlay`).

## Shapes

Architectural precision defines the silhouette across all surfaces, calibrated per polarity via `--radius-pane`, `--radius-control`, `--radius-media`, `--radius-inner`, `--radius-track`, and `--radius-skeleton`:

- **Structural Panes (`0px` dark & light / `8px` cyclorama):** Full-viewport command, rail, dock, and transport bars stay `0px` edge-to-edge in all themes. Inner stage panels (`.home-spotlight`, `.playlist-hero`, `.empty-state`, `.auth-card`, `.theme-menu`, `.skeleton-spotlight`) use `0px` in Deep Dive/Blueprint and an `8px` architectural radius in Seamless Cyclorama.
- **Interactive Controls & Media Frames (`2px` dark & light / `6px` cyclorama):** Buttons, search inputs, select inputs, status pills, radio mood chips, toggle switches, `.spotlight-track`, toast notifications, `.media-card`, `.top-result-card`, `.track-thumb`, `.now-art`, `.spotlight-art`, and `.playlist-hero-art` use `2px` in Deep Dive/Blueprint and `6px` in Seamless Cyclorama (`--radius-skeleton` steps from `0px` to `6px` in Cyclorama). `.play-circle` retains its legacy selector name while rendering as a `40px × 34px` chamfered rectangular transport key.
- **Nested Micro-Frames (`1px` dark & light / `4px` cyclorama):** Inner artwork borders (`.card-art-wrap`, `.queue-item img`), `.listener-initial` badges, toggle switch thumbs, and `10px × 14px` range slider thumbs step down to `1px` (`4px` in Seamless Cyclorama). Range tracks (`.range-track`) step from `0px` to `4px` in Cyclorama.
- **Telemetry Indicators (`50%`):** Circular geometry is reserved exclusively for `6px–7px` live/playing/prefetch dots, `13px` double-ring spine nodes, and the `15px` loading spinner.

## Components

### Buttons
Crisp chamfered rectangular triggers (`2px` dark & light / `6px` cyclorama) set in uppercase `JetBrains Mono` (`11px`–`12px`, `0.06em`–`0.08em` tracking).
- **Shape:** Chamfered rectangle (`var(--radius-control)`).
- **Primary (`.btn-primary`, `.btn-primary-sm`, `.play-circle`):** Filled with Pelagic Cyan (`#4dc4d8` / `#0b7388` light) and Abyssal Ink (`#041019` / `#ffffff` light) in Deep Dive/Blueprint, or the Cobalt-to-Rose horizontal cyclorama gradient (`#2b47ff` → `#c9498f` → `#f06d9b` under a dark contrast scrim) with `#ffffff` ink and subtle translucent dawn rim (`rgba(255, 210, 220, 0.28)`) in Seamless Cyclorama; `36px` tall with `0 18px` padding (`32px` / `0 16px` at `11.5px` for `.btn-primary-sm`; `40px × 34px` for `.play-circle`).
- **Hover / Focus:** Transitions (`0.14s ease`) to Pelagic Cyan Bright (`#70d7e8` / `#085c6e` light) or brightened Cyclorama gradient; keyboard focus draws a `2px` `--accent` outline with `2px` offset.
- **Secondary / Outline / Ghost (`.btn-secondary`, `.btn-outline-sm`, `.text-btn`, `.mini-action`, `.icon-btn`):** Ground fill (`#050b12` / `#eaf1f6` / `#06060b`) with `1px solid` `--border-strong`, shifting to `--raised` fill and `--accent` (or `--accent-cobalt-ink` `#7d92ff` in Cyclorama) border on hover. `.btn-outline-sm` (`32px` height, `0 12px` padding, `11.5px`) supports `.liked` active styling; `.mini-action` (`26px` height, `11px`) reveals on track-row hover.

### Chips
Compact uppercase monospace indicators and interactive mood filters (`2px` dark & light / `6px` cyclorama).
- **Style:** `26px` height (`0 10px` padding, `11px`) with `1px solid` `--border-strong` on `--ground` for `.chip-btn`; `2px 6px` padding for `.ws-pill`; `2px 8px` for `.spotlight-tx-badge`; `2px 7px` for `.room-status-pill`; `1px 7px` for `.count-badge`. `.listener-chip` pairs a `17px` `var(--radius-inner)` initial square with listener names inside a `24px`-tall framed pill, tinted deterministically per theme (`listenerChipPalette()`).
- **State:** Unselected mood chips hover to `--raised` with `--accent` border; `.active` flips to solid `--accent` background (`--cta-gradient` in Cyclorama) and `--accent-ink` text. Live status pills and `TX //` badges switch to `--signal-soft` background, `--signal` border, and `--signal-ink` text.

### Cards / Containers
Flat, `1px`-bordered containers that rely on hairline framing and hover border illumination.
- **Corner Style:** `var(--radius-pane)` (`0px` / `8px` cyclorama) for `.home-spotlight`, `.playlist-hero`, `.empty-state`, `.auth-card`, and `.theme-menu`; `var(--radius-media)` (`2px` / `6px` cyclorama) for `.media-card` and `.top-result-card`.
- **Background:** `--surface` (`#08131f` / `#f5f9fc` / `#0c0d16`) at rest (`#08080f` stage gradient base in Cyclorama hero); `.media-card` and `.top-result-card` shift to `--raised` with an `--accent` (or `--accent-cobalt-ink` in Cyclorama) border on hover.
- **Shadow Strategy:** None at rest; `--shadow-overlay` only on `.auth-card` and floating overlays (`.theme-menu`, `.toast`, mobile drawers).
- **Border:** `1px solid` `--border` on cards and empty states; `1px solid` `--border-strong` on hero bays, top result, auth card, and theme menu.
- **Internal Padding:** `8px` on `.media-card` (`1.03` image zoom in `0.25s var(--ease-out-expo)` and bottom-right `34px` hover play trigger), `14px` on `.top-result-card`, `20px` on `.playlist-hero`, `22px 24px` on `.home-spotlight` (`16px` on mobile), and `6px` on `.theme-menu`.

### Inputs / Fields
Recessed telemetry wells inset into `--ground` with sharp `1px` borders.
- **Style:** `36px` height search box (`38px` horizontal padding for left `15px` SVG icon and right `/` `kbd-hint`, `13.5px`), `34px` height guild `<select>` (`13px`), `2px` radius (`6px` cyclorama), `1px solid` `--border-strong`, `--ground` background. Custom switches (`.switch`) are `34px × 18px` (`var(--radius-control)`) with a `12px × 12px` sliding `var(--radius-inner)` thumb. Precision seek/volume sliders (`.range-wrap`) render a `4px` (`6px` on hover) `--radius-track` track whose `10px × 14px` thumb reveals on hover or focus.
- **Focus:** Shifts search input border to `--accent` (`--accent-cobalt-ink` in Cyclorama) and background to `--raised`; native focus rings use `2px solid var(--accent)` with `2px` offset.
- **Error / Disabled:** Auth errors render in `--danger` (`12.5px`); disabled buttons drop to `0.4` opacity.

### Navigation
Dual-mode navigation combining a vertical linked spine and theme switcher on desktop with a 4-tab fixed bar on mobile.
- **Desktop Spine (`.spine-list`):** `40px` minimum row height, `1px solid` `--rule` row dividers, `15px` inline SVG icon, and uppercase `12px` `JetBrains Mono` label. Hover fills with `--raised`; `.active` applies a left-to-right `--accent-wash-strong` → `--accent-wash` → `transparent` gradient and illuminates the `13px` double-ring node.
- **Theme Switcher (`.theme-toggle-btn` & `.theme-menu`):** `34px`-tall command-bar button opening a `248px` floating menu (`role="menu"`) with `18px` split swatches (`Deep Dive`, `Blueprint`, `Seamless Cyclorama`), `11px` uppercase mono titles, and `12px` subtitles.
- **Mobile Bar (`.mobile-nav`):** Visible at `<= 760px`; `48px` fixed bottom bar split into four equal columns separated by `1px` `--rule` dividers, highlighting the active view with `--accent-wash` (`--accent` text in Deep Dive/Blueprint; cobalt-to-rose gradient and `--accent-bloom` text in Cyclorama).

### Signature Component: Full-Width Music Hero, Vertical Linked Node-Spine & Sidebar Listeners
Three coordinated modules anchor the layout:
1. **Vertical Linked Node-Spine (`.spine-list`):** Shared by view navigation and Discord voice routing, drawing a continuous `1px` vertical bus (`--spine-line`) at `left: 24px` behind `13px` circular nodes (`1.5px` border, `inset: 3px` core). Connected voice rows and active views light the inner core in `--accent` with a `3px` halo; occupied-but-unconnected voice channels turn the core `--signal` emerald.
2. **Sidebar Listeners (`#sidebar-listeners`):** Pinned to the bottom of the left rail (`margin-top: auto`), showing `LISTENERS · NN`, a live `Connected` pill or one-click `Join` button, the `16px` `Barlow Condensed` channel name, and up to four theme-tinted `.listener-chip` badges.
3. **Full-Width Center Music Hero (`.home-spotlight`):** A `148px / 1fr` full-width stage card layering a `24px` SVG coordinate grid and radial wash (or Cyclorama horizon gradient under dark stage scrims) behind a `148px` square artwork frame, status row + `TX //` badge, `36px` `Barlow Condensed` track title (`26px` mobile), `14.5px` artist line, four `24px` tabular `JetBrains Mono` telemetry cells (`ELAPSED`, `OUTPUT GAIN`, `QUEUED`, `AUTOPLAY`), an `8px` tick-notched `.spotlight-track` progress bar, and inline `Play/Pause`, `Prev`, `Skip`, and `Like` actions.

## Do's and Don'ts

### Do:
- **Do** anchor every workspace pane, list row, and hero bay to `1px` `--border` or `--rule` hairlines and stepped `--ground` / `--surface` / `--raised` tones.
- **Do** use `JetBrains Mono` with `font-variant-numeric: tabular-nums` and uppercase `0.04em`–`0.12em` tracking for all labels, timecodes, counters, and channel metadata.
- **Do** separate live operational telemetry (`--signal` emerald) from interactive controls/selection (`--accent` / Cyclorama cobalt-to-rose).
- **Do** support `data-theme="dark"`, `data-theme="light"`, and `data-theme="cyclorama"` via CSS custom properties and `themeMode` persistence, preserving `unicode-bidi: plaintext` on user-facing track and artist strings.
- **Do** render icons strictly as inline stroke/fill SVGs (`14px`–`22px`) and animate drawers/switches with `--ease-out-expo` (`cubic-bezier(0.16, 1, 0.3, 1)`), honoring `prefers-reduced-motion: reduce`.

### Don't:
- **Don't** apply pill corners (`> 8px` border-radius) to cards, buttons, inputs, or shell containers—keep Deep Dive/Blueprint at `0px`/`2px` and Seamless Cyclorama within `6px–8px`.
- **Don't** add box shadows to resting cards, center music heroes, or navigation panels; reserve `--shadow-overlay` exclusively for modals, floating theme menus, toasts, and mobile drawers.
- **Don't** introduce unstyled system fonts, icon-font glyphs, or decorative badges that compete with track title scanability or queue order.
- **Don't** decouple the command bar or transport bar column widths (`272px / 1fr / 332px`) from the middle `.app-shell` grid on desktop viewports.
