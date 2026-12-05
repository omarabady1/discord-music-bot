# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Primarily the bot host and close friends on their Discord server, mostly operating from a desktop browser alongside Discord, with occasional phone control.

## Product Purpose

A self-hosted browser Web Remote for controlling a Discord YouTube and YouTube Music bot in real time: routing the bot to Discord voice channels, browsing YouTube Music Home recommendations, Library playlists, Liked songs, Listening history, and Search, managing a live drag-and-drop Up Next queue, tuning Autoplay Radio mood chips, and controlling playback transport.

## Positioning

A zero-build, self-hosted Discord audio control desk paired directly with personalized YouTube Music radio and multi-guild voice-channel switching over live WebSockets.

## Operating Context

Runs locally or on a personal server (default `http://127.0.0.1:3000`) alongside a desktop Discord window, supporting fast keyboard control (`/`, `Space`, `Shift+N`, `Shift+P`), drag-and-drop queue reordering, and mobile responsive drawers/tabs for phone control.

## Capabilities and Constraints

- Served directly as static vanilla HTML, CSS, and ES modules from `src/web/public` by `src/web/server.js` (no build step or bundler).
- Real-time state sync over WebSocket (`/ws`) and REST endpoints under `/api/*`.
- Optional password authentication gate (`WEB_PASSWORD`).
- Dark and light themes toggleable by the user and persisted in `localStorage` (`themeMode`).
- Supports multi-script track titles and artist names (`unicode-bidi: plaintext`).
- Requires YouTube Music cookies (`cookies.txt`) for personalized Home, Library, Liked songs, History, and Like actions; surfaces clear auth banners when unauthenticated or expired.

## Brand Commitments

- User-pinned **"Technical Deep Dive"** design direction anchored on the Pelagra Expeditions Mission Control reference interface.

## Product Principles

- Instant voice-channel routing and playback status clarity at a glance.
- Full keyboard and touch operability across desktop and mobile viewports.
- Zero decorative clutter obstructing track scanability or queue management.
- Honest live state telemetry without fabricated metrics.
