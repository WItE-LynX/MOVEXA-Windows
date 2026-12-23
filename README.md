<p align="center">
  <img src="docs/assets/banner.png" alt="MOVEXA for Windows — WItE-LynX" width="100%">
</p>

<p align="center">
  <b>Your Gateway to Endless Fantasies</b> — the Windows desktop edition of MOVEXA.<br>
  Anime, movies and series from sources <i>you</i> choose, in a fast, frosted, cinematic desktop shell.
</p>

<p align="center">
  <a href="https://github.com/WItE-LynX/MOVEXA-Windows/releases/latest"><img alt="Latest release" src="https://img.shields.io/github/v/release/WItE-LynX/MOVEXA-Windows?style=for-the-badge&color=9B6DFF&labelColor=101013"></a>
  <img alt="Platform" src="https://img.shields.io/badge/Platform-Windows%2010%20%2F%2011%20x64-9B6DFF?style=for-the-badge&labelColor=101013">
  <img alt="Electron" src="https://img.shields.io/badge/Electron-45-9B6DFF?style=for-the-badge&labelColor=101013">
  <img alt="React" src="https://img.shields.io/badge/React-19-9B6DFF?style=for-the-badge&labelColor=101013">
  <img alt="License" src="https://img.shields.io/badge/License-GPL--3.0--or--later-9B6DFF?style=for-the-badge&labelColor=101013">
</p>

---

## What is MOVEXA for Windows?

MOVEXA is a **media gateway** — it does not host, bundle or distribute any content or providers itself.
You connect it to a provider repository you trust; MOVEXA verifies every provider against a
SHA-256 checksum, installs it as plain JavaScript and runs it in a sandboxed worker, unmodified.

The Windows app is built from scratch with **Electron + React + TypeScript** and mirrors the Android
MOVEXA look and flow — dark AMOLED surfaces, the violet accent (24 presets), the floating glass dock
with its separate round menu button, glass sheets and the same screens — scaled up for a desktop
display with large cinematic artwork, hover controls and keyboard shortcuts.

<p align="center">
  <img src="docs/screenshots/home.png" alt="Home — cinematic hero" width="100%">
</p>

## Screenshots

| Home shelves | Title details |
| --- | --- |
| ![Home shelves](docs/screenshots/home-browse.png) | ![Title details](docs/screenshots/detail.png) |
| **Search across sources** | **Episodes & metadata** |
| ![Search](docs/screenshots/search.png) | ![Episodes](docs/screenshots/episodes.png) |
| **Player** | **Sources** |
| ![Player](docs/screenshots/player.png) | ![Sources](docs/screenshots/sources.png) |

## Highlights

- **Zero bundled providers.** Sources come only from a manifest
  (default: [`WItE-LynX/movexa-providers`](https://github.com/WItE-LynX/movexa-providers)), are
  SHA-256 verified on download and updated only after re-verification. The official providers
  (`anikoto`, `hianime`, `fourkhdhub`, `vegamovies`) run **unmodified** through the `movexa-js`
  runtime — a Node `worker_threads` + `vm` sandbox per provider, with every network call bridged
  through the main process.
- **Cinematic, Netflix-leaning desktop UI.** Full-bleed backdrop hero with logo artwork, score,
  synopsis and white **Play** pill; full-bleed detail hero; large poster and 16:9 continue cards;
  bottom floating glass dock and separate round hamburger button — no sidebar.
- **Rich metadata.** Optional enrichment from **TMDB** (movies & series, with official logos,
  backdrops, genres, runtime, status, ratings) and **AniList** (anime, with banner art, score, episode
  count and format). Metadata is cached on disk, matched conservatively and never required — the app
  works fully without keys.
- **A real player.** HLS (via `hls.js`) and direct MP4 playback through a local session proxy,
  quality/source switching, next-episode autoplay with countdown, resume-where-you-left-off,
  custom subtitle overlay (size, outline, background, delay, WebVTT proxying), playback speed,
  skipstep controls, Picture-in-Picture, fullscreen, keyboard shortcuts and an on-screen lock.
- **Local profiles.** Multiple profiles on one PC, each with its own name, avatar, accent, library,
  watch history and resume progress. No accounts, no login, no telemetry.
- **Library, history & continue watching.** Save titles to *My List*, pick up in-progress episodes,
  see everything you have watched — stored per profile.
- **Backup & restore.** Export and import a backup of your profiles, library and settings from
  Settings.
- **Polished Windows shell.** Frameless custom title bar, custom protocol-safe image cache,
  reduced-motion option, poster-size scaling, incognito mode, NSIS installer and portable build.

## Download & install

Grab the latest build from the [Releases](https://github.com/WItE-LynX/MOVEXA-Windows/releases) page:

| File | Use |
| --- | --- |
| `MOVEXA-0.1.0-win-setup.exe` | Installer — choose the install folder, creates Start Menu and desktop shortcuts. |
| `MOVEXA-0.1.0-win-portable.exe` | Portable single executable — just run it, nothing to install. |

> **Windows SmartScreen:** the builds are not code-signed, so Windows may show
> *"Windows protected your PC"*. Choose **More info → Run anyway**.

Requirements: Windows 10 or 11, 64-bit. No runtime, no ffmpeg and no native modules are needed.

### First run

1. **Welcome** — read the short intro and choose *Get started*.
2. **Profile** — pick a name, avatar and accent colour (all editable later).
3. **Sources** — connect to the official manifest and install the providers you want.
4. **Home** — browse, search, open a title and press **Play**.

You can skip onboarding and install sources later from **Sources** in the menu.

## Sources (providers)

- Official manifest: `https://raw.githubusercontent.com/WItE-LynX/movexa-providers/main/index.json`
- Every provider entry carries a Sha-256 checksum. The downloaded `provider.js` is hashed before it
  ever runs; a mismatch rejects the install.
- Manifest URL can be changed in **Sources → Change repository**.
- **NSFW providers** are hidden by default and only listed when you opt in (Settings).
- Providers run one per worker thread in a stripped `vm` context. The runtime injects a small
  compatibility layer (`fetch`, logging, SHA-256, AES-CTR, HTML helpers) and all HTTP requests are
  performed by the main process — this is also what allows provider `Referer` headers on stream and
  image requests.

### Provider notes (live status at release time)

Provider websites change frequently and some links fail for reasons outside MOVEXA's control.
At the time of writing, with the unmodified official providers from this network:

| Provider | Catalogue / detail | Links | Notes |
| --- | --- | --- | --- |
| **4K HDHub** (`fourkhdhub`) | Works | Works | Many links are H.265/MKV (not playable in Chromium); some hosts return 403/404/429 or are not entitled. |
| **AniKoto** (`anikoto`) | Works | Broken upstream | The MegaPlay embed encrypted payload needs an HMAC token the unmodified provider does not send. |
| **HiAnime** (`hianime`) | Unreachable from our test network | — | Site blocks/times out from some regions. |
| **VegaMovies** (`vegamovies`) | Unreachable from our test network | — | Same as above. |

If a source fails, try another installed source or another link from the episode's source sheet.

## Metadata (TMDB & AniList)

Metadata is **optional** and runs fully in the main process (`src/main/metadata.ts`):

- **AniList** needs no key and enriches anime automatically.
- **TMDB** needs a *TMDB API Read Access Token* (v4 bearer). Create one in your TMDB account
  settings, then either
  - put it in `metadata.json` inside the app data folder:

    ```json
    { "tmdbReadToken": "YOUR_TMDB_READ_TOKEN", "language": "en-US", "region": "IN" }
    ```

  - or copy it from an existing local env file without printing it:

    ```powershell
    node scripts/set-tmdb-token.mjs --from=<path-to-dev.json> [--data-dir=<dir>]
    ```

`language` and `region` are optional (defaults `en-US` / `IN`). Results are cached on disk
(12 h searches, 24 h details) and in memory, and cleared with the cache button in Settings.
Backdrops, posters and logos are fetched through MOVEXA's image proxy and cached locally.

> This product uses the TMDB API but is not endorsed or certified by TMDB.

## Player controls

| Action | Shortcut |
| --- | --- |
| Play / pause | `Space` / `K` |
| Seek ±5 s | `←` / `→` |
| Skip forward / back (step configurable) | `J` / `L` |
| Volume | `↑` / `↓` |
| Mute | `M` |
| Fullscreen | `F` |
| Picture-in-Picture | `P` |
| Lock / unlock controls | `Esc` while locked |
| Back | `Esc` or the back arrow |

Subtitles, playback speed, sources and episodes open from the player's bottom control bar.
The source sheet lets you switch between every playable link for the current episode.

## Where your data lives

Everything is stored as plain files in `%APPDATA%\MOVEXA` (override with the `MOVEXA_USER_DATA`
environment variable or the `--data-dir=<path>` launch argument):

```
settings.json          app + profile settings
profiles.json          local profiles
library.json           My List, continue watching, history, progress
metadata.json          optional TMDB token + language/region
providers/<id>/        installed provider.js + meta.json + icon
cache/repo.json        cached manifest
cache/metadata.json    TMDB / AniList response cache
cache/images/          proxied image cache
logs/                  runtime logs
```

Uninstalling does not delete this folder. Delete it manually to reset MOVEXA completely.

## Build from source

Prerequisites: Windows 10/11 x64, Node.js 20+ (developed on Node 26), npm.

```powershell
npm install
npm run dev        # electron-vite dev server with HMR
npm run typecheck  # tsc for main/preload and renderer
npm run build      # compile out/main, out/preload, out/renderer
npm run dist       # build + NSIS installer + portable exe into dist/
```

Other scripts:

- `npm run dist:dir` — unpacked folder build (`dist/win-unpacked`) for quick inspection.
- `npm run smoke` — live provider smoke test inside Electron with an isolated data folder
  (set `MOVEXA_SMOKE_ONLY="anikoto,fourkhdhub"` to limit providers).
- `npm run icon` — regenerate `build/icon.{svg,png,ico}`.
- `scripts/install-demo-provider.mjs <data-dir>` — installs a local demo provider (`lynxdemo`, streams
  public test HLS/MP4 + sample VTT) for offline player and screenshot testing. The demo provider is a
  test fixture and is **never** bundled or shipped.

### Project layout

```
src/
  main/        Electron main process
    index.ts         app lifecycle, window, custom protocols, CSP
    ipc.ts           typed IPC handlers exposed through the preload bridge
    http.ts          Node-native HTTP(S) client (netFetch, openUpstream, …)
    imageProxy.ts    movexa-img: protocol + disk cache
    playbackProxy.ts local HLS/direct stream + subtitle proxy
    metadata.ts      TMDB + AniList client, matching, caching
    providers/       manifest manager + worker/vm runtime (movexa-js)
    store.ts         JSON storage (settings/profiles/library)
    capture.ts       scripted screenshot harness (dev only)
  preload/     contextBridge API (window.movexa)
  renderer/    React 19 UI
    src/screens/     Onboarding, Home, Search, Detail, Library, Sources, Settings, Profiles, …
    src/components/  HeroCarousel, PosterCard, Rail, Shell (dock + menu), dialogs, Logo, …
    src/player/      Player (HLS/direct, subtitles, menus, sheets, shortcuts)
    src/lib/         metadata hook, image URL helper, subtitles, cache, sources
    src/styles/      tokens.css, base.css, app.css, player.css
  shared/      shared types, utilities, accent presets
scripts/       smoke test, icon generator, TMDB token helper, demo provider
docs/          handoff notes, banner + screenshots
build/         icon resources
```

## Security & privacy

- No accounts, no analytics, no crash reporting, no auto-update in v1 — the app never phones home
  except to the manifest URL you configure, the provider sites you install, and the optional
  metadata APIs (TMDB / AniList).
- The renderer has no Node access (`contextIsolation`, `sandbox`-friendly preload bridge) and a strict
  CSP; remote images are only loaded through the `movexa-img:` protocol, which validates URLs and
  caches locally.
- Provider code never runs with Node privileges: it executes inside a worker thread's `vm` context
  with only the host bridge functions available.
- Tokens and config (`metadata.json`, `env/dev.json`) are never logged, committed or bundled.
- Release builds contain no provider code, no demo provider and no TMDB token.

## Roadmap

- **v0.2 (planned):**
  - **Seanime plugin support** — install Seanime-format extensions alongside the existing manifest
    providers, verified and sandboxed, surfaced through the same source sheets and player.
  - **Torrent streaming** — search user-configured torrent indexers and stream selected torrents
    through the local playback proxy.
  - The core source system stays identical to Android MOVEXA: JSON manifest URL → SHA-256 → JS
    providers via `movexa-js`, with nothing bundled.
- **Later:** downloads, manga / novel readers, companion sprites, trailers, Kids Mode, automatic
  updates.

## Known limitations (v0.1.0)

Deferred to a later release: downloads, manga / novel readers, companion sprites, trailers, Kids Mode
and automatic updates.

Also note:

- Builds are unsigned (SmartScreen warning).
- Stream availability depends entirely on third-party providers; see *Provider notes* above.
- Chromium cannot decode some codecs found in provider files (e.g. H.265/HEVC MKV) — pick an H.264
  MP4/HLS link or another source when available.

## Credits & license

MOVEXA for Windows is developed by **LynX** ([WItE-LynX](https://github.com/WItE-LynX)) and is
released under the **GNU General Public License v3.0 or later** (`GPL-3.0-or-later`) — see
[`LICENSE`](LICENSE).

- Design, branding, fonts, streaming logos and artwork originate from the MOVEXA project by
  WItE-LynX.
- Provider protocol and official providers: [WItE-LynX/movexa-providers](https://github.com/WItE-LynX/movexa-providers).
- TMDB and AniList provide optional metadata. This product uses the TMDB API but is not endorsed or
  certified by TMDB; AniList data comes from its public GraphQL API.
- Built with [Electron](https://www.electronjs.org/), [React](https://react.dev/),
  [Vite](https://vite.dev/), [electron-vite](https://electron-vite.org/),
  [hls.js](https://github.com/video-dev/hls.js), [lucide](https://lucide.dev/),
  [Zustand](https://github.com/pmndrs/zustand) and [React Router](https://reactrouter.com/).
- Metadata by [TMDB](https://www.themoviedb.org/) and [AniList](https://anilist.co/).

MOVEXA is a tracking and management tool only. It does not host, provide, distribute or maintain
streaming content or extensions. All names, logos and trademarks are the property of their
respective owners; no affiliation or endorsement is implied. See
[`THIRD_PARTY_NOTICES.txt`](THIRD_PARTY_NOTICES.txt) for details.
