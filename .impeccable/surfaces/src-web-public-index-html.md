---
version: 1
slug: "src-web-public-index-html"
primary_target: "src/web/public/index.html"
related_targets: ["src/web/public/styles.css","src/web/public/app.js"]
---

# Surface Brief: Discord Music Remote (`src/web/public/index.html`)

- **Mode:** Operate
- **Scope:** Full single-page Web Remote (`src/web/public/index.html`, `src/web/public/styles.css`, `src/web/public/app.js`)
- **Audience & Task:** Host and Discord server friends routing YouTube Music audio to Discord voice channels, searching/browsing tracks and playlists, managing the Up Next queue, tuning Autoplay Radio, and controlling playback transport.
- **Constraints:** Vanilla HTML/CSS/JS with no build step; preserve all existing DOM IDs, keyboard shortcuts (`/`, `Space`, `Shift+N`, `Shift+P`), WebSocket/API flows, 3-theme switcher (`dark`, `light`, `cyclorama`), and mobile responsive layout.

## Direction contract

THESIS: Keep the continuous `1px`-ruled 3-column audio desk (`sidebar` | `center music stage` | `queue dock` + `bottom transport`), while upgrading the center stage into a **Full-Width Music Hero** (`100%` middle column width, `144px` art, `36px` title, live interactive seek scrubber, and atmospheric theme backdrop) and moving Discord listener chips into the left sidebar beneath the voice channels so the center is dedicated purely to music.

OWN-WORLD: Three selectable polarities on one hairline-ruled instrument shell: Deep Dive dark (`#050b12` ground, `#08131f` surface, `#162c40`/`#254863` 1px hairlines, `#4dc4d8` pelagic cyan accent, `#3ecf8e` live emerald), Hydrographic Blueprint light (`#eaf1f6` ground, `#f5f9fc` surface, `#0b7388` deep ocean teal), and Seamless Cyclorama (`#06060b` blackout stage, `#0c0d16` obsidian panes, `6px–8px` architectural radii, `#2b47ff` cobalt -> `#c9498f` magenta-rose -> `#ffd2dc` dawn horizon wash). Self-hosted `Barlow Condensed` display, `Barlow` body, and `JetBrains Mono` telemetry/controls.

STORY: Opening the remote beside Discord immediately shows live WebSocket status, active Discord voice channel and listeners in the left rail, the full-width Now-Playing Music Hero centered at the top of the stage (with interactive scrub bar, tabular telemetry, and playback controls), a spacious 2-column Quick Picks track grid and specimen cover rails below, and the Up Next & Autoplay Radio dock on the right.

FIRST VIEWPORT: Continuous 1px hairline-ruled 3-column shell (`272px | minmax(0, 1fr) | 332px`) aligning the `60px` top command bar (`MUSIC REMOTE` + `#ws-indicator` | sharp `/` search bar | 3-theme picker + mobile buttons), left navigation & Discord output rail (`Views` and `Discord output` on a vertical linked node-spine + `#sidebar-listeners` below voice channels), center stage opening with the full-width `#home-spotlight` Music Hero (`144px` art, `36px` `Barlow Condensed` title, `24px` tabular telemetry `Elapsed`/`Output Gain`/`Queued`/`Autoplay`, interactive calibrated `8px` seek bar, and `Play/Pause`/`Prev`/`Skip`/`Like` over each theme's atmospheric backdrop) above a 2-column Quick Picks track grid and specimen media card rails, right `#queue-dock` (`Up next`, radio/history toggles, mood chips, and zero-padded queue items), and `84px` 3-cell bottom `.transport-bar` aligned to the 3 columns above.

FORM: User-pinned "Technical Deep Dive" direction + "Seamless Cyclorama" theme option (`seed: none (pinned)` — user-pinned direction screenshots + choice of Option 1 Full-Width Music Hero in the 3-column layout).

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
