# MOVEXA for Windows — session handoff

**Updated:** 23 December 2026 (night)
**Project:** `D:\MOVEXA\windows` (Electron 45 + React 19 + TypeScript, product name `MOVEXA`, package `movexa-windows` v0.1.0)
**Repo:** `https://github.com/WItE-LynX/MOVEXA-Windows` (branch `main`, GPL-3.0-or-later)
**Reference (read-only):** `D:\MOVEXA\app` (Android MOVEXA 0.2.4+4008, Flutter) and `D:\MOVEXA\movexa-providers`

> New session: read this file and `README.md` first. Do **not** modify `D:\MOVEXA\app` or
> `D:\MOVEXA\movexa-providers`. Never open/print/commit `D:\MOVEXA\app\env\dev.json`
> (TMDB read token lives there) or `%APPDATA%\Seanime\config.toml`; never touch
> `C:\MOVEXA_KEYS`, kits, `user_assets` or the user's Download ZIPs.

---

## 1. Objective & owner directives

Build a Windows version of MOVEXA from scratch that keeps the Android MOVEXA look and UX
(theme, screens, typography, metadata, providers, source switching) adapted for PC.

Owner answers / directives, in order:

1. Keep the **Android bottom floating glass dock + separate round hamburger button** on PC.
2. TMDB key is on the PC — use it, never print/commit it.
3. Take most assets from Android MOVEXA (`D:\MOVEXA\app\assets`).
4. **Denshi borrow only** ("thora mora look copy karo"): take only poster card sizes, colours/accents,
   hero look and PC-wise sizes. **NO sidebar / left icon rail.** Everything else stays Android-like.
5. **Netflix-leaning pass (latest, applied):** "thora look netflix type rkhna" — cinematic left-aligned
   full-bleed hero + detail hero, left-bottom scrims, white Play pill + translucent More Info, natural
   meta row with score first, 3-line synopsis, fixed transparent→solid top bar over the hero, calmer
   rails and hover tones, dark-glass quick tiles (details in §4).
6. Keep the name `WItE-LynX` everywhere.

Hard constraints:
- **No bundled providers.** Only the official manifest
  `https://raw.githubusercontent.com/WItE-LynX/movexa-providers/main/index.json`, SHA-256 verified,
  installed as JS. Official `anikoto`, `hianime`, `fourkhdhub`, `vegamovies` run **unmodified** via
  `movexa-js`. `scripts/demo-provider` is a local test fixture only.
- No accounts/login/Firebase — local profiles only. No telemetry.
- No native modules; VS C++ workload absent; 7.8 GB RAM; no ffmpeg.
- Deferred for v1: downloads, manga/novel, companions, trailers, Kids Mode, auto-update.

---

## 2. Current state (end of 23 Dec session)

- `npm run typecheck` and `npm run build` pass.
- Renderer rewrite complete: Onboarding, Home (Netflix-style hero + rails + continue + streaming),
  Search, Detail, Library, Sources, Settings, Profiles, Splash, WatchLauncher; bottom glass dock +
  round hamburger; custom frameless title bar; dialogs/sheets.
- **Metadata layer complete & verified** (`src/main/metadata.ts`, TMDB + AniList, disk + memory cache,
  conservative title matching, Unicode normalisation; `src/renderer/src/lib/metadata.ts` hook).
  Hero and Detail use TMDB/AniList backdrop, logo, poster fallback, score, genres, overview, facts.
- **Image proxy fixed** (`src/main/imageProxy.ts`): no default Referer (TMDB/AniList CDNs need none;
  provider covers pass explicit `r=` referer), 45 s timeout, 12 MB cap. Backdrops now load via
  `movexa-img:`. TMDB backdrops use `w1280` (not `original`) to keep the cache and fetch light.
- **Provider description fluff filter** (`isProviderFluff` in `lib/metadata.ts`) hides SEO blurbs from
  AniKoto & co. in Hero and Detail when metadata is missing.
- Capture harness updated (`capture.ts`): offline captures reuse installed providers; forced detail via
  `MOVEXA_CAPTURE_DETAIL_URL/TITLE`; hero/detail DOM logs; EPIPE-safe logging.
- Live smoke (`node scripts/run-smoke.mjs`, `MOVEXA_SMOKE_ONLY="anikoto,fourkhdhub"`):
  - `anikoto`: install/search/home/detail OK, links FAIL (known upstream).
  - `fourkhdhub`: install/search/home/detail/links OK (4 sources), streamProbe WARN HTTP 404 (dead link).
- Screenshots (live metadata, 1440×900): `docs/screenshots/*.png` (from `cap-netflix` + `cap-player`).
- README, banner (`docs/assets/banner.{svg,png}`), root `THIRD_PARTY_NOTICES.txt` written.
- Packaging: `electron-builder.yml` NSIS + portable x64, icon in `build/`. `npm run dist` verified,
  release `v0.1.0` published on GitHub with installer + portable exe.

---

## 3. Stack & architecture (final)

- **Electron 45.8.2 + React 19 + TypeScript + Vite 8** via `electron-vite`; `hls.js`, `zustand`,
  `lucide-react`, `react-router-dom` (HashRouter); `electron-builder` NSIS + portable x64.
- **Main process** (`src/main/`):
  - `index.ts` — lifecycle, BrowserWindow, `movexa-img:` protocol, CSP.
  - `http.ts` — Node-native `http`/`https`: `netFetch`, `netFetchText`, `netRequestBytes`,
    `openUpstream` (required because Chromium net strips raw `Referer`).
  - `imageProxy.ts` — `movexa-img://get/?u=<b64>&r=<b64 referer>` with disk cache
    (`cache/images/<sha1>.<ext>`), URL validation, no default referer.
  - `playbackProxy.ts` — local stream proxy: `/${token}/d/<sid>` direct, `/h/<sid>/index.m3u8`,
    `/h/<sid>/x?u=`, `/sub/<sid>?u=`; max 40 sessions.
  - `metadata.ts` — `MetadataService`: TMDB v4 bearer + AniList GraphQL, candidates + scoring
    (token Dice + bigram Dice + whole-word containment + year/type bonuses; thresholds TMDB 0.6,
    AniList 0.55), disk cache (12 h search / 24 h detail / 30 d max, 600→500 entries), session memo.
    Config: `<dataDir>/metadata.json` `{ "tmdbReadToken": "...", "language": "en-US", "region": "IN" }`.
  - `providers/manager.ts` — manifest fetch + cache, SHA-256 verify, install/uninstall/toggle,
    home/homePage/search/detail/links/test, repo URL change, NSFW filter, auto-update on refresh.
  - `providers/runtime.ts` + `worker.ts` — Node `worker_threads` + `vm` per provider; bridge
    `__hostFetch`, `__hostLog`, `__hostSha256`, `__hostAesCtrDecrypt`; helpers `absUrl`, `htmlText`,
    `base64ToBytes`.
  - `store.ts` — JSON files in data dir (`settings.json`, `profiles.json`, `library.json`).
  - `ipc.ts` / `preload/index.ts` — typed `window.movexa` bridge; metadata channels
    `metadata:status`, `metadata:enrich`, `metadata:clearCache`.
  - `capture.ts` — scripted screenshot harness (dev only, see §6).
- **Renderer** (`src/renderer/src/`):
  - `screens/`: `Onboarding`, `Home`, `Search`, `Detail`, `Library`, `Sources`, `Settings`,
    `Profiles`, `Splash`, `WatchLauncher`.
  - `components/`: `HeroCarousel`, `PosterCard`, `Rail`, `ContinueWatching`, `StreamingServices`,
    `Shell` (`HomeTopBar`, `Dock`, `Menu`), `Logo` (`BrandMark`), dialogs, `EpisodeCard`, etc.
  - `player/Player.tsx` — HLS (`hls.js`) + direct `<video>`, custom WebVTT overlay
    (`lib/subtitles.ts`), quality/source switch, episodes sheet, subtitles menu, speed, skip, PiP,
    fullscreen, lock, resume prompt, autoplay-next countdown, progress persistence, incognito.
  - `lib/`: `metadata.ts` (`useMetadata`, `fetchMetadata`, `peekMetadata`, `metadataKey`,
    `clearMetadataMemo`, `isProviderFluff`), `img.ts` (`imgUrl`), `cache.ts`, `sources.ts`,
    `subtitles.ts`.
  - `styles/`: `tokens.css`, `base.css`, `app.css`, `player.css`, fonts + assets copied from Android.
- **Data dir**: `%APPDATA%\MOVEXA` (override `MOVEXA_USER_DATA` env or `--data-dir=<dir>`):
  `settings.json`, `profiles.json`, `library.json`, `metadata.json`, `providers/<id>/…`,
  `cache/{repo.json,images/*,metadata.json}`, `logs/`.

---

## 4. Design system & Netflix-leaning pass

**Visual base (Android):** bg `#000000`, surface `#101013`, surfaceAmoled `#08080A`, surface2 `#1A1A1F`,
accent violet `#9B6DFF` (24 presets in `ACCENTS`, legacy `amethyst`→`violet`, `frost`→`lavender`),
text `#FFF/#C7C7C7/#8A8A93`, rating `#FFC24B`, brandSlash `#E23A45`, danger `#FF4D57`,
success `#32D583`, warning `#FFB020`, info `#4D8DFF`; glass `rgba(16,16,19,0.5)` / 0.7, border
`rgba(255,255,255,0.16)`, blur 14 px; radii badge 8 / small 10 / poster 12 / card 14 / dialog 14 /
sheet 24 / pill 999; `--page-pad: clamp(20px,3.4vw,56px)`, `--page-max: 1760px`.

**Denshi borrow + Netflix pass (current):**
- Hero: full-bleed, `height: clamp(580px, 86vh, 900px)`, `align-items: flex-end`; `.hero-bg` cover,
  zoom 16 s; fallback gradient lives on `.hero` (old `.hero-bg::before` bug removed).
  `.hero-scrim`: bottom fade to `#000` + left vignette + soft radial. `.hero-content` max-width
  `--page-max`, padding `110px var(--page-pad) 92px`, left-aligned `.hero-panel` (max 700px / 64vw):
  - `.hero-kicker`: `BrandMark` 22 px + `Film` / `Series` / `Featured`.
  - `.hero-logo` (TMDB logo w500, left, height `clamp(64px,7vw,128px)`) or `.hero-title`
    (`clamp(40px,4.7vw,82px)`).
  - `.hero-meta`: natural case, score first in amber with star, dots, year, runtime, episode/season
    count, up to 3 genres.
  - `.hero-synopsis`: 3-line clamp, TMDB overview → provider description (unless fluff).
  - `.hero-actions`: white pill **Play** (→ `?play=1`) + translucent **More Info** (→ detail).
  - `.hero-arrow`: 44 px, top 34%, appear on hero hover, neutral white hover.
  - Dots `.hero-dots` centred at bottom; `kindLabel()` treats a single-episode provider title as Film.
- `.home-screen` is full-bleed (`max-width: none; padding: 0 0 var(--shell-bottom-inset)`); sections
  apply `--page-pad` / `--page-max` themselves.
- `.home-topbar`: `position: fixed` overlay, page-max padding, gradient transparent at top → adds
  `.is-scrolled` (solid `rgba(8,8,10,0.9)` + blur + hairline) when `.content` scrolls > 48 px
  (`HomeTopBar` in `Shell.tsx`).
- Quick tiles: 72 px dark glass cards, `--r-md`, accent-soft icons, no violet gradient / watermark.
- Rails: `.rail-title` `--rail-title: clamp(19px,1.55vw,26px)`, weight 700, letter-spacing -0.018em;
  `.rail-seeall` muted `#9a9aa3`.
- Cards: `--poster-w: clamp(172px,14.6vw,226px)`, `--poster-gap: clamp(14px,1.3vw,22px)`;
  hover = subtle scale + white border + neutral shadow; inner play buttons turn white on hover.
- Detail: `.detail-hero` left-aligned (`flex-start`), min-height `clamp(420px,58vh,620px)`;
  `.detail-backdrop` + scrim left/bottom gradients; `.detail-logo` left-aligned; pills/genres/actions
  `flex-start`; backdrop = TMDB (w1280) → provider cover, poster = provider cover → TMDB poster.
- Player: restyled to Android look (bottom bar with speed, Subtitles, quality pill, Episodes, source
  pill, more; right side volume, PiP, fullscreen; centre transport; top status pills; glass sheets).
- Do **not** copy Denshi's icon rail, two-pane sidebar, routes/player, red toolbar or brand assets.

---

## 5. Blocked / caveats (upstream, not app bugs)

- **AniKoto links broken upstream**: MegaPlay `enc` AES-256-CBC payload needs an HMAC token on the
  CDN; `anikoto.js` v1.0.0 (unmodified) does not send it → "no playable sources found".
- **HiAnime / VegaMovies** unreachable from the current network (connect timeout).
- **4K HDHub**: playable links are mostly H.265/MKV; several hosts return 403/404/429/NotEntitled.
  Live smoke saw a 404 on the first link of "One Last Order"; earlier tests found working 200 links
  on some titles ("2026" → WWE Wrestlepalooza Perth, "pushpa" → Evangelion 3.0+1.0).
- Third-party MP4 test hosts (googleapis, media.w3.org) 403 — use `vjs.zencdn.net/v/oceans.mp4`.
- Chromium can't play H.265/HEVC MKV; pick H.264 MP4/HLS links.
- SmartScreen warning expected (unsigned builds).

---

## 6. How to run, build, capture

PowerShell 5.1; Node at `C:\dev\node`:

```powershell
$env:Path = "C:\dev\node;" + $env:Path
& C:\dev\node\npm.cmd run typecheck
& C:\dev\node\npm.cmd run build
& C:\dev\node\npm.cmd run dev
& C:\dev\node\npm.cmd run dist        # NSIS + portable into dist/
```

**Live smoke:**

```powershell
$env:Path = "C:\dev\node;" + $env:Path
$env:MOVEXA_SMOKE_ONLY = "anikoto,fourkhdhub"
node scripts\run-smoke.mjs
```

**TMDB token:** `node scripts/set-tmdb-token.mjs [--from=<dev.json>] [--data-dir=<dir>]` (never prints
the token; writes `metadata.json`).

**Capture (must be started with `Start-Process -Wait` and redirected stdout/stderr — never detached
with a closing pipe, `console.log` EPIPE raises a main-process error dialog):**

```powershell
$out  = "C:\Users\ACER\AppData\Local\Temp\opencode\cap-x"
$data = "C:\Users\ACER\AppData\Local\Temp\opencode\data-x"
$env:MOVEXA_CAPTURE_ONLY = "anikoto,fourkhdhub"
$env:MOVEXA_CAPTURE_DETAIL_PROVIDER = "fourkhdhub"
$env:MOVEXA_CAPTURE_DETAIL_URL = "https://4khdhub.fans/dark-series-8713/"
$env:MOVEXA_CAPTURE_DETAIL_TITLE = "Dark"
$log = "$out.out.log"; $err = "$out.err.log"
$p = Start-Process -FilePath "D:\MOVEXA\windows\node_modules\electron\dist\electron.exe" `
  -ArgumentList ".", "--capture=$out", "--data-dir=$data", "--capture-offline" `
  -WorkingDirectory "D:\MOVEXA\windows" -RedirectStandardOutput $log -RedirectStandardError $err -PassThru -Wait
```

- `--capture-offline` reuses providers already installed in `--data-dir` (copy a seeded dir such as
  `data-meta` which has `metadata.json` + anikoto/fourkhdhub/lynxdemo) — no manifest/network seeding.
- Player-only: `--capture-player-only [--capture-player-menus]` with
  `MOVEXA_CAPTURE_PLAYER_PROVIDER=lynxdemo`, `MOVEXA_CAPTURE_PLAYER_URL=demo://hls|demo://mp4`.
- Demo fixture: `scripts/demo-provider/provider.js` (id `lynxdemo`), install into a data dir with
  `node scripts/install-demo-provider.mjs <data-dir>` — never ship it.
- Capture logs `metadata status`, `hero DOM`, `detail DOM`, `capture-seed.json`.

---

## 7. Gotchas

- All remote images must go through `imgUrl()` (CSP `img-src 'self' data: blob: movexa-img:`).
  Provider art passes a referer (`imgUrl(url, referer)`); metadata art uses `imgUrl(url)`.
- `imageProxy` has **no default Referer** now — do not re-add one, TMDB image CDN stalls with some
  referers. Backdrops are `w1280`, posters `w500`, logos `w500`.
- Playback proxy routes and player pipeline are stable — don't change without smoke re-test.
- Capture seeding re-seeds library/progress/history from live home rows when network is enabled;
  focus via `&t=` URL param for resume tests.
- `isProviderFluff` filters provider SEO blurbs; provider description is still used when real.
- Topbar is only rendered on Home (`HomeTopBar`); other screens use back buttons / page headers.
- `docs/assets/banner.png` is rendered from `banner.svg` (adapted from
  `D:\MOVEXA\movexa-providers\assets\source\banner.svg`) via offscreen Electron capture.
- GitHub token is available through `git credential fill` (classic PAT; scopes gist, repo, workflow;
  cannot pin repos via API). Git identity: `Lynx <113604980+WItE-LynX@users.noreply.github.com>`
  (repo-local config).

---

## 8. Roadmap — v0.2 (owner directive, 23 Dec night)

Owner: *"source system same android movexa jaisa hoga json url fetch wala or seanime ka plugin or
torent system add karenge"*.

1. **Source system stays identical to Android MOVEXA** (do not replace it):
   - JSON manifest fetched from a URL (default official `movexa-providers/index.json`), cached,
     SHA-256 verified, JS providers run unmodified via `movexa-js` worker sandbox. No bundled providers.
   - New engines are added **alongside** this manifest system, not instead of it.
2. **Seanime plugin (extension) system** — planned second engine:
   - Seanime Denshi is installed at `C:\Program Files\Seanime Denshi` (read-only reference: `resources/app.asar`).
   - Study Seanime's extension format/manifest and API (online streaming extensions + provider
     definitions), then add a `seanime` provider runtime adapter so Seanime-format plugins can be
     installed from a URL/repo, verified and exposed to the same `ProviderManager` interface
     (search/home/detail/links) so the UI and player need no special cases.
   - Keep plugin code sandboxed (worker/vm) and never bundle third-party plugins.
3. **Torrent system** — planned third engine:
   - Torrent indexer search (e.g. Nyaa / similar Seanime torrent providers) → magnet/torrent selection
     → local torrent streaming server that serves HTTP range requests which the existing
     `PlaybackProxy` + player pipeline can consume.
   - Requires a streaming-capable torrent engine without native build tools on this PC (evaluate
     pure-JS/WASM options such as `webtorrent` / `torrent-stream`; note: no native modules, no ffmpeg,
     7.8 GB RAM). Add torrent results into the same source/episode sheet as regular links.
   - Verify legal/UX guardrails (clear labeling, user-configured indexers, nothing bundled).

Sequencing: finish/verify v0.1.0 release first, then Seanime plugins, then torrents.

---

## 9. Remaining manual / nice-to-have

- Manually test remaining player interactions on a real stream: source switch, episode switch with
  resume, lock/unlock, error UI, ended/autoplay-next, PiP/fullscreen, progress persistence, fresh
  profile onboarding → install → home → search → detail → player → library.
- GitHub web-UI-only extras: upload avatar / social preview (`D:\MOVEXA\_work\github-profile\assets`),
  pin repos, set repo description/topics/homepage.
- Code signing certificate (not available) — SmartScreen stays for unsigned builds.
- Possible future polish: TMDB/AniList token field in Settings UI, in-app Windows-specific third-party
  notice panel, metadata status card, more keyboard shortcuts on rails.
