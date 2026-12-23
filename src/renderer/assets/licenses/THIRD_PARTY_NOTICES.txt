# NOTICE

**MOVEXA**  
Copyright (C) 2026 LynX (https://github.com/WItE-LynX)

This program is free software: you can redistribute it and/or modify it under
the terms of the GNU General Public License version 3 as published by the Free
Software Foundation. See the [LICENSE](LICENSE) file for the full text.

MOVEXA is a tracking and management tool only. It does not host, provide,
distribute, or maintain streaming content or extensions.

## Combined work

MOVEXA incorporates and links against third-party free-software components
(listed below). As a combined work, MOVEXA is distributed under **GPL-3.0**.

The complete corresponding source code for every release is published at
<https://github.com/WItE-LynX/MOVEXA> (the release tag matches the published
APK). The bundled licence texts live in `assets/licenses/` and are shown in
the app under **Settings > Contributors > Licences**.

## Third-party components

### CloudStream (recloudstream)

- **Component:** `com.github.recloudstream.cloudstream:library-jvm` (Gradle dependency)
- **License:** GNU GPL-3.0
- **Source:** <https://github.com/recloudstream/cloudstream>
- MOVEXA's CloudStream-compatible shim files (`com.lagradost.cloudstream3.*`
  and `com.lynxd.movexa.extensions.CloudStream*`) implement the CloudStream
  extension API so user-installed `.cs3` extensions can run in the app.

### Zangetsu

- **Copyright:** (C) 2026 Krishna Vishwakarma (<https://github.com/Spyou>)
- **License:** GNU GPL-3.0
- **Source:** <https://github.com/Spyou/Zangetsu>
- Portions of MOVEXA's Kotlin host layer are adapted from Zangetsu's
  clean-room shims and implementations:
  `CloudStreamApp.kt`, `DataStore.kt`, `CloudflareKiller.kt`,
  `CloudStreamHlsFilter.kt`, `CloudStreamHost.kt`, `CloudStreamNetwork.kt`,
  and `Interceptors.kt`.
- MOVEXA's JavaScript provider runtime and the scripts in the separate
  `WItE-LynX/movexa-providers` repository are MIT-licensed (see that
  repository's `LICENSE`).

### Mihon / Tachiyomi / Aniyomi compatibility layer

- **License:** Apache License 2.0
- **Sources:** <https://github.com/mihonapp/mihon>,
  <https://github.com/tachiyomiorg/tachiyomi>,
  <https://github.com/aniyomiorg/aniyomi>
- MOVEXA's `eu.kanade.tachiyomi.*` compatibility shims support user-installed
  Mihon and Aniyomi extensions.

### Assets and libraries

- **Anime4K v4.0.1** GLSL shaders — MIT, bloc97
  (<https://github.com/bloc97/Anime4K>)
- **XLSR 4x image upscaler** model — BSD-3-Clause, Qualcomm AI Hub
  (see `assets/licenses/XLSR_LICENSE.txt`)
- **TensorFlow Lite / LiteRT** runtime — Apache License 2.0
  (see `assets/licenses/TFLITE_LICENSE.txt`)
- **Lucide icons** — ISC (see `assets/licenses/LUCIDE_LICENSE.txt`)
- **Inter, Nunito & Noto Sans** fonts — SIL Open Font License 1.1
  (see `assets/licenses/FONT_NOTICE.txt`)
- **QuickJS / `flutter_js`** — MIT, Fabrice Bellard and contributors;
  `flutter_js` by Abner Oliveira (<https://github.com/abner/flutter_js>), used
  for the MOVEXA JavaScript provider runtime
- **PointyCastle** — MIT, The Legion of the Bouncy Castle Inc. and contributors
  (<https://github.com/bcgit/pc-dart>), used for SHA-256 and AES-CTR helpers
- **Flutter packages** — licences registered by the Flutter licence registry
  (shown in the app via *Open-source packages*)
- **TMDB** — This product uses the TMDb API but is not endorsed or certified
  by TMDb.

### Bundled artwork and marks

- **App icon, launch art, app-face previews and avatars** (`assets/branding/`,
  `assets/icons/`): supplied for MOVEXA by the project owner.
- **Companion sprite frames** (`assets/companions/sassy/`,
  `assets/companions/xeia/`, `assets/companions/lynx/`): original companion
  artwork supplied for MOVEXA by the project owner. These three packs are
  distributed as part of the GPL-3.0 project.
- **Profile backgrounds, profile dance frames and streaming/provider logos**
  (`assets/backgrounds/`, `assets/dance/`, `assets/streaming_logos/`,
  `assets/providers/`): supplied by the project owner. Provider and service
  logos are used only to identify services. All names, logos and trademarks
  are the property of their respective owners; no affiliation, sponsorship or
  endorsement is implied.
- The GPL-3.0 licence in `LICENSE` covers MOVEXA's original source code and
  original artwork. It does not grant any rights to third-party artwork,
  characters, logos or trademarks.

## Licence texts

- GNU GPL-3.0: `LICENSE`, `assets/licenses/LICENSE-GPL-3.0.txt`
- Mozilla Public License 2.0: `LICENSE-MPL-2.0.txt`,
  `assets/licenses/LICENSE-MPL-2.0.txt`
- Apache License 2.0: `LICENSE-Apache-2.0.txt`,
  `assets/licenses/LICENSE-Apache-2.0.txt`
- Full third-party notice for in-app display:
  `assets/licenses/THIRD_PARTY_NOTICES.txt`
