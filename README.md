<h1 align="center">Jellyfin for Samsung TV</h1>
<h3 align="center">A Tizen app for <a href="https://jellyfin.org">Jellyfin</a> that feels native on the TV: remote keys, TV volume from your phone, seamless background, 4K HDR direct play</h3>

---

<p align="center">
<a href="https://github.com/tt-box/jellyfin-tizen/actions/workflows/build.yml"><img alt="Build" src="https://github.com/tt-box/jellyfin-tizen/actions/workflows/build.yml/badge.svg?branch=master"/></a>
<a href="https://github.com/tt-box/jellyfin-tizen/actions/workflows/maintain.yml"><img alt="Maintain" src="https://github.com/tt-box/jellyfin-tizen/actions/workflows/maintain.yml/badge.svg"/></a>
<a href="https://github.com/tt-box/jellyfin-tizen/blob/master/package.json"><img alt="Version" src="https://img.shields.io/github/package-json/v/tt-box/jellyfin-tizen?label=version"/></a>
<a href="https://github.com/jellyfin/jellyfin-web/releases/latest"><img alt="Jellyfin Web" src="https://img.shields.io/github/v/release/jellyfin/jellyfin-web?label=jellyfin-web&amp;color=aa5cc3"/></a>
<a href="https://github.com/tt-box/jellyfin-tizen/releases"><img alt="Release" src="https://img.shields.io/github/v/release/tt-box/jellyfin-tizen?include_prereleases&amp;sort=semver&amp;label=release"/></a>
<br/>
<a href="https://github.com/tt-box/jellyfin-tizen/commits/master"><img alt="Last commit" src="https://img.shields.io/github/last-commit/tt-box/jellyfin-tizen/master"/></a>
<a href="https://github.com/tt-box/jellyfin-tizen/issues"><img alt="Issues" src="https://img.shields.io/github/issues/tt-box/jellyfin-tizen"/></a>
<a href="https://github.com/tt-box/jellyfin-tizen/pulls"><img alt="Pull requests" src="https://img.shields.io/github/issues-pr/tt-box/jellyfin-tizen"/></a>
<a href="https://github.com/jellyfin/jellyfin-tizen"><img alt="Based on" src="https://img.shields.io/badge/based%20on-jellyfin%2Fjellyfin--tizen-00a4dc?logo=github"/></a>
<a href="https://github.com/tt-box/kodifin"><img alt="Kodifin" src="https://img.shields.io/badge/remote-Kodifin-3ddc84?logo=android&logoColor=white"/></a>
<br/>
<img alt="TypeScript" src="https://img.shields.io/github/package-json/dependency-version/tt-box/jellyfin-tizen/dev/typescript?logo=typescript&amp;logoColor=white&amp;color=3178c6"/>
<img alt="Node.js" src="https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Fraw.githubusercontent.com%2Ftt-box%2Fjellyfin-tizen%2Fmaster%2Fpackage.json&amp;query=%24.engines.node&amp;label=node&amp;color=5fa04e&amp;logo=nodedotjs&amp;logoColor=white"/>
<img alt="Tizen" src="https://img.shields.io/badge/Tizen-10.0%2B-1428a0?logo=samsung&amp;logoColor=white"/>
<a href="https://github.com/tt-box/jellyfin-tizen/blob/master/.github/dependabot.yml"><img alt="Dependabot" src="https://img.shields.io/badge/dependabot-auto--merge-025e8c?logo=dependabot&amp;logoColor=white"/></a>
<a href="https://github.com/tt-box/jellyfin-tizen/blob/master/LICENSE"><img alt="License" src="https://img.shields.io/github/license/tt-box/jellyfin-tizen"/></a>
</p>

## Why this app

[Jellyfin Web](https://github.com/jellyfin/jellyfin-web) runs on a Samsung TV, but a browser page is not a TV app: the volume keys of a phone remote do nothing, the playback is lost after a trip to the Samsung home screen, much of the remote does nothing, and the device profile offers codecs the TV no longer decodes. **tt-box/jellyfin-tizen** wraps the official Jellyfin Web in a small, typed and heavily tested adapter (`src/`, compiled into `www/tizen.js`) that plugs it into the Tizen and Samsung APIs, and fixes exactly these things.

It is built for **recent Samsung TVs (Tizen 10, 2026 models)** and sideloaded with your own Samsung certificate: the Samsung store does not take apps from individuals, so the app targets the TV it is installed on rather than older models.

## Highlights

### 📱 Your phone drives the TV, volume included

The TV is a Jellyfin session: the Jellyfin phone apps, the *Remote control* of another Jellyfin client or [**Kodifin**](https://github.com/tt-box/kodifin) (our tracker-free Android remote for Kodi, Jellyfin, Emby, Plex…) navigate, play, pick tracks and send messages. Unlike Jellyfin Web alone, **the volume and mute commands change the volume of the TV itself** (`tizen.tvaudiocontrol`), and the TV volume is reported back, so the phone shows the real level, also when it changes with the TV remote. → [Control from the Jellyfin API](#control-from-the-jellyfin-api)

### ⏯️ Leave and come back without losing your place

Press Home, check an input, come back: the playback paused when the app went to the background and resumes at the same position. After a long break (1 min by default), a stream the server was converting has been stopped server side: the app asks for it again, **from the same position, with the same audio and subtitle tracks and the rest of the queue**. → [Background](#background)

### 🎬 Playback tuned for the panel

- **4K HDR direct play**: HEVC Main10 on UHD and 8K panels, HEVC and AV1 levels raised to the highest the TV confirms (HEVC up to 6.2, AV1 up to 6.3, `canPlayType`), fMP4-HLS by default: fewer server transcodes.
- **Codecs the TV actually plays**: no WMV/VC-1/WMA (dropped by Samsung since Tizen 9), no Opus in HLS, and no DTS or TrueHD when the TV does not decode them (Samsung 2025+ models, even with *Enable DTS / TrueHD* on), so the server converts them instead of a failed or silent direct play.
- **PGS subtitles** rendered by the WebAssembly worker of Jellyfin Web again (its legacy fallback is left out).
- **Panel detection** (Full HD, 4K UHD, 8K), with an optional **1080p cap** and an optional **HEVC off** switch for a slow server or network.
- **Full quality on Ethernet**: on a wired TV, the local quality of Jellyfin Web defaults to 120 Mbps instead of its short bandwidth test, which often underestimates the network and transcodes 4K remuxes. Wi-Fi keeps the test, and a quality you chose is never touched.
- **Screen saver off during the playback only** (YouTube trailers too), never on the menus, nor for the theme video behind the page of an item.
- **YouTube trailers play again**: YouTube refuses its player in the `file://` page of the app (error 153), so a small web service of the app serves a player page on `127.0.0.1` and the trailer plays in it; the script of YouTube only runs in that page, not in the app, and an error Jellyfin Web does not know (152, 153…) is said in plain words instead of its generic error. → [YouTube trailers](#youtube-trailers)

### 🎮 The whole remote works

Play/Pause/Stop/⏪⏩, ⏮⏭, **Channel +/−** to page through the rows and grids, to zap on **Live TV** (with **0–9** to type a channel number) and for the next/previous item of other videos, **0–9** to jump to 0–90 %, **colour keys** (subtitles, audio, playback settings, search by default, each one configurable), **CC** and **MTS**, **Info** (playback statistics), **Search** and **Tools** (playback settings), **Green skips the intro or the credits** (a message says so when one starts), and **Back on the home screen hides the app** for an instant return. → [Remote control](#remote-control)

### 🎙️ Voice control

Hold the microphone key of the remote and speak: **play, pause, stop, skip forward or back 30 seconds, go to 1 h 20, start over, next or previous episode, next chapter (« chapitre suivant », « page précédente » for the previous one), subtitles on or off**, in the player, **open a card on the screen** by its title or its position (« the second one ») and **search** anywhere (`webapis.voiceinteraction`). A card also answers to its other texts (the series of an episode), and a YouTube trailer to the player commands. *Next* and *previous* work too (the TV sends them as media keys). It can be turned off in the *Tizen* settings.

### ⚙️ A *Tizen* page in the Jellyfin settings

*Settings › Tizen* opens a dialog made for the remote (in English or French): restart after the background and its delay, screen saver, HEVC, full quality on Ethernet, video resolution, colour keys, Back behaviour, subtitles in the caption style of the TV, external links, debug logs, a button that sends the diagnostic log of the app to the Jellyfin server, and an *About* section for diagnostics: app, Tizen and Chromium versions, TV model, firmware, panel, HDR, audio output, network, local quality, the codecs the TV plays (and the ones the server converts), and the responsiveness of the app (time from a key to the next paint, long animation frames, JS memory). → [Tizen settings](#tizen-settings)

### 🔒 Small, safe and stable

- **Jellyfin Web built for the TV's own browser** (Chromium 130): no polyfills for old desktop browsers, system fonts instead of bundled ones, files the TV never loads left out (~26 MB).
- A **Content Security Policy** in `index.html` (no plugin content, no `data:` script, no other base URL; it does not stop an injected script, as Jellyfin Web and the server's plugins need inline and remote ones); external links (http/https only) open in the TV browser and never navigate the app away.
- A **stable device id** (hash of the TV DUID): the server sees the same device after a reinstall.
- **Lighter pages**: the blurred placeholder (blurhash `<canvas>`) that Jellyfin Web leaves behind each card image is removed once the image is shown (~220 on the home page); the blurred preview while an image loads is kept.

### 🧪 Built like a product

A typed adapter with **600+ tests** on fake Tizen APIs (every limit tested on both sides), coverage gates, **mutation testing**, a **contract test** against the built Jellyfin Web (what the adapter relies on is still there), Jellyfin Web **followed daily** and **releases with build provenance**. → [Project layout](#project-layout)

## Requirements

- A **Samsung TV with Tizen 10.0 or later** (2026 models), in Developer Mode for the install.
- A **Samsung certificate** whose distributor certificate lists the DUID of the TV: recent TVs only install a WGT signed with one (a Tizen certificate is only enough for the emulator). See [Getting Started](#getting-started).
- A Jellyfin server you trust: the server and its plugins run code in the app, with its Tizen privileges.

> The releases of this repository are **unsigned**: `npm run deploy -- --release` checks their provenance and signs them with your own certificate before the install (see [Quick deploy](#quick-deploy)).

## Independent project

**tt-box/jellyfin-tizen** is a standalone app with its own releases, features and roadmap. It started from [jellyfin/jellyfin-tizen](https://github.com/jellyfin/jellyfin-tizen) and has since been rewritten around the adapter. It is **not an official Jellyfin app** and is not supported by the Jellyfin team: report problems [here](https://github.com/tt-box/jellyfin-tizen/issues), not upstream. Its changes are not proposed to jellyfin/jellyfin-tizen, whose [contribution policy](https://jellyfin.org/docs/general/contributing/llm-policies/) does not accept LLM-assisted work like this one. Jellyfin and its logo belong to the Jellyfin project; the code stays under the [MPL 2.0](LICENSE), like the project it comes from.

## Using the app

### Remote control

| Key | Action |
| --- | --- |
| Play, Pause, Stop, ⏪ ⏩ | playback control |
| ⏮ ⏭ | previous / next item of the queue |
| Channel + / − | previous / next page of the focused row or grid (12 items); next / previous channel by number on Live TV (held: goes through the channels, the last one shown is tuned); next / previous item of the queue (other videos) |
| 0–9 | Live TV: channel number (digits typed within 1.5 s, tuned after); other videos: seek to 0 %–90 % |
| Red | subtitle menu (video player) by default, configurable |
| Green | audio track menu (video player) by default, configurable |
| Green during an intro, credits, recap, preview or commercial | skips it: the end of the media segment of the server (Jellyfin 10.10+, `/MediaSegments`), a message (« Passer l'intro : touche verte ») when it starts; without segments on the server, Green keeps its action |
| Yellow | playback settings (video player) by default, configurable |
| Blue | search (every page) by default, configurable |
| CC, MTS | subtitle menu, audio track menu (video player) |
| Info | playback statistics (video player); Info again hides them |
| Search | search (every page) |
| Tools | playback settings (video player) |
| Back on the home screen | puts the app in the background (instant return); *Exit* in the menu quits it (see the *Tizen* settings) |

The colour keys are on the "123" on-screen keypad of the SolarCell remotes. Each one can be given another action in the *Tizen* settings: subtitles, audio track, playback settings (speed, quality), previous or next chapter (clicks of the buttons of the video player, which jellyfin-web hides when there is nothing to choose: one audio track, no chapters), show the player controls (as Up), search (on every page, as Blue) or none (the key goes to Jellyfin Web as it is). The other actions only work in the video player.

On Live TV, the channel tuned (or the digits being typed) shows at the top right for a moment; the channels are those of the server (`LiveTv/Channels`), in the order of their number, and the channel is played through the remote control API of the server (`PlayNow`), as from a phone. Channel +/− shows the channel at once and tunes it 0.3 s after the last press. While a channel tuned loads (20 s at most), the keys go on from it. Jellyfin Web loses a command that comes while it asks for the stream of another one, so the app sends one at a time: of the channels asked meanwhile, only the last is played, once the one before has its stream. One the server accepts but does not deliver (back from a standby) is asked again, 3 times in all; a tune that fails says *The channel cannot be played, try again* and leaves the previous channel the current one. Otherwise, whether the video is a Live TV channel is asked to the server (the session of the TV) once per stream, and its answer kept once the app has reported the same item: until it answers, the first key of a new stream waits for it.

A key held acts once (menus, skip, next or previous item, digits of a channel number); the seeks and the paging go on.

Only the keys the remote of the TV has are registered (`tvinputdevice.getSupportedKeys`).

### Playback statistics

**Info** in the video player shows a small panel at the top left (a manual popover, over the video, readable from the sofa), and Info again hides it; it hides itself when the playback stops. For a video that stutters, it tells, refreshed every second:

| Row | Where from |
| --- | --- |
| Play method | the session of the TV on the server (`getSessions`, read every 5 s): direct play, direct stream (remux) or transcode |
| Conversion reasons | the `TranscodeReasons` of the server, when it converts (`VideoCodecNotSupported`, `ContainerBitrateExceedsLimit`…) |
| Source | codec, resolution and HDR type of the video of the item (`HEVC 3840×2160 HDR10`) |
| Stream | what the server sends when it converts: video and audio codecs, or *copied* |
| Bitrate | of the converted stream, else of the source |
| Decoded | the size of the decoded video (`videoWidth` × `videoHeight`) |
| Dropped frames | dropped / total frames of the decoder (`getVideoPlaybackQuality`) |
| Buffer ahead | seconds buffered after the position (`video.buffered`) |

A value the server or the TV does not give is a dash. Info elsewhere (no video playing, a dialog, a text field) goes to Jellyfin Web as it is.

### Control from the Jellyfin API

The TV shows up as a session of the Jellyfin server, so any Jellyfin client that can remote-control a session drives it: the *Remote control* of another Jellyfin client, the Jellyfin phone apps, or [**Kodifin**](https://github.com/tt-box/kodifin), which works with this app like its own remote. The commands go through the server API (`POST /Sessions/{id}/Playing…`, `/Sessions/{id}/Command`) and the server websocket:

| Command | Handled by | Action on the TV |
| --- | --- | --- |
| `MoveUp`/`Down`/`Left`/`Right`, `Select`, `Back`, `PageUp`/`Down`, `GoHome`, `GoToSettings`, `GoToSearch`, `ToggleOsd`, `ToggleContextMenu` | Jellyfin Web | navigation, as the remote |
| `SendString`, `SendKey` | Jellyfin Web | text typed in the focused field |
| Play, PlayNow/Next/Last, Pause, Unpause, Stop, Seek, Next/Previous track, `PlayMediaSource`, `PlayTrailers` | Jellyfin Web | playback and queue |
| `SetAudioStreamIndex`, `SetSubtitleStreamIndex`, `SetRepeatMode`, `SetShuffleQueue` | Jellyfin Web | tracks and queue mode |
| `DisplayContent`, `DisplayMessage` | Jellyfin Web | opens an item, shows a message |
| `SetVolume`, `VolumeUp`, `VolumeDown`, `Mute`, `Unmute`, `ToggleMute` | adapter (`src/volume.ts`) | **volume and mute of the TV itself** |

The volume commands of the Jellyfin remote control apps (the *Remote control* of another Jellyfin client, Jellyfin apps for phones: `SetVolume`, `VolumeUp`, `VolumeDown`, `Mute`, `Unmute`, `ToggleMute`) drive the volume and mute of the TV itself (`tizen.tvaudiocontrol`, privilege `tv.audio` in `config.xml`), and the playback reports give the TV volume to the server, so the apps show it. As the app declares `physicalvolumecontrol`, Jellyfin Web has no volume slider and ignores these commands for its own player: the adapter takes them from the server messages (`GeneralCommand` on the server websockets) before Jellyfin Web, so the player is not muted on top of the TV. A volume command changes nothing when the TV audio API is not there.

### Background

The playback pauses while the app is in the background and resumes when it comes back. After a minute (the delay of the *Tizen* settings), a stream remuxed or transcoded by the server is played again from its position, with the same audio and subtitle tracks and its queue (20 items before it and 80 after at most, checked with the server: an item deleted meanwhile is left out, the item is played alone when the server does not tell); the restart is put off until the next return when the app is hidden again, and given up when the player is closed or another item is played meanwhile. A stream you had paused before stays paused: it is played again from its position when you press Play. A restarted playback shows *Playback restarted at 25:38* (*Lecture relancée à 25:38*) for 4 s over the page (a manual popover, read by the screen reader). Back from a standby or a Wi-Fi loss, each attempt waits up to 30 s for the network (the gateway of `webapis.network`, else the `online` event of the browser) instead of failing at once, and a request the server does not answer in 10 s is sent again. A restart that takes more than 5 s says that it waits for the server, and a failed one says so and leaves the playback paused: Play tries again. A channel tuned meanwhile takes its place.

### YouTube trailers

The trailers of Jellyfin Web play in the iframe player of YouTube (its `youtubePlayer` plugin). YouTube refuses that player in a page without an http(s) origin, which the app is (`file://`): no `Referer` reaches YouTube, which answers error 153, and Jellyfin Web, which only knows the codes 2, 5, 100, 101 and 150, shows its generic error.

| Step | What happens |
| --- | --- |
| The app starts | the adapter defines `window.YT`, with its bridge (`src/youtube.ts`) as `YT.Player`: the plugin finds it and never loads the script of YouTube in the app |
| `new YT.Player('player', …)` | the adapter launches the web service of the package (`tizen.application.launch('<package>.youtube')`, `service/service.js`, the `<tizen:service>` of `config.xml`), 3 s at most |
| Tizen confirms the launch | the bridge puts an iframe of `http://127.0.0.1:8128/player.html` in place of the element; at each load of the page it sends an init (the video id and a `MessagePort`) to that origin only, and the page answers on the port; the page is loaded again every 1.5 s, 6 s at most |
| The page answers | its player of YouTube (origin `http://127.0.0.1:8128`, accepted by YouTube) sends its events and status through the port: `onReady`, `onStateChange`, `onError` and the getters of the plugin; the calls of the plugin go back as commands. Not ready in 15 s, or the iframe API not loaded in the page (10 s): a playback error |
| The service or the page fails | the message « The player of the YouTube trailers did not start. », error 5 for the plugin, a warning in the diagnostic log: the player of YouTube in the page of the app would only get error 153 |
| An error code the plugin does not know | a message of the adapter (152, 153: « YouTube does not let the app play this trailer (error 153) », others: « YouTube cannot play this trailer »), and the plugin gets 150 (*not allowed in embedded players*) for 152 and 153, 5 (*cannot be played*) for the others |

The service (plain ES5 for the Node.js of the Tizen web service runtime) listens on `127.0.0.1:8128` only, answers `GET /player.html` with `Host: 127.0.0.1:8128` and nothing else (404), with a CSP whose nonce changes at each request (scripts of `www.youtube.com`, frames of YouTube only); it keeps no logs, sends no request of its own and ends after 5 minutes without a request (the next trailer starts it again). The app hidden pauses the trailer until the return, and Back while it loads gives it up (Jellyfin Web says that it cannot be played); the other keys wait until it plays, another video started from a phone takes its place, and a trailer that does not play within 30 s is given up. The page takes one init, from its parent frame only, with one port and a valid video id, and only the commands of the plugin with valid values. The CSP of the app needs no change: frames fall back to its `default-src *`.

> A Tizen TV web service is documented as partner level since Tizen 3.0: a WGT signed with a public-level Samsung distributor certificate may refuse it (install error, or a launch error and the message above). Sign with a partner-level distributor certificate (Certificate Manager, privilege level *Partner*) if the trailers still fail.

### Tizen settings

*Settings* (user menu, `#/mypreferencesmenu`) has a **Tizen** entry, last of the user preferences. It opens a native modal dialog for the remote (faded in with its backdrop, `@starting-style`), in sections (*Playback*, *Remote control*, *Display*, *Advanced*, *About*): Up/Down to move (the focused option is scrolled into view and outlined), Enter to toggle a checkbox, Left/Right or Enter to change a selector (round), Back to close it without leaving the page. It is in French when Jellyfin Web or the TV is in French, else in English (see [Languages](#languages)). Each option is stored on the TV (`localStorage`: `'true'` or `'false'`, or the value of a selector; anything else is the default) and read where it is used, so a change applies at once unless said otherwise; when `localStorage` cannot write, a change applies until the app restarts.

| Section | Option | Default | Key | Effect |
| --- | --- | --- | --- | --- |
| Playback | Restart the playback after a long background | on | `tizen.restartAfterBackground` | off: after the delay below in the background, a server stream only resumes (pause and resume, position restore), no new playback is asked to the server |
| Playback | Delay before the restart | 1 min | `tizen.restartDelay` | `30000`, `60000`, `120000` or `300000` ms in the background before a server stream is played again; the server stops a converted stream after about a minute, so with 2 or 5 min such a stream may resume at a wrong position. Next background |
| Playback | Block the screen saver during the playback | on | `tizen.blockScreenSaver` | off: the adapter never calls `setScreenSaver` (the TV setting applies) and its retries stop; turned off during a playback, the screen saver it had blocked is turned on again once |
| Playback | Disable HEVC (H.265) | off | `tizen.disableHevc` | on: `hevc`/`h265` are removed from the direct play and transcoding codec lists of the device profile, and their codec profiles: the server converts HEVC to H.264. A direct play profile without codec list is kept. Next playback |
| Playback | Full quality on Ethernet | on | `tizen.ethernetBitrate` | when `webapis.network` reports Ethernet, at the start or when the network changes, the local quality of Jellyfin Web (`enableautobitratebitrate-Video-true` and `maxbitrate-Video-true`) is set to 120 Mbps without its bandwidth test, as a default: only while that quality was never chosen (Auto included), and marked `tizen.ethernetBitrateDefault`. 120 Mbps is the highest value of its quality list (a value out of it would leave the selector of the playback settings empty, and saving that page would turn the test back on). On Wi-Fi, without the network API or with the option off, a default of the adapter is taken back (the test of Jellyfin Web again); a quality changed since in the playback settings or the player is kept. Without a connection (yet), nothing changes. The internet quality (`-Video-false`) is never touched. At once, effective from the next playback |
| Remote control | Red / Green / Yellow / Blue key | subtitles / audio track / playback settings / search | `tizen.keyRed`, `tizen.keyGreen`, `tizen.keyYellow`, `tizen.keyBlue` | `subtitles`, `audio`, `settings`, `previousChapter`, `nextChapter`, `osd`, `search` or `none` (see [Remote control](#remote-control)); CC and MTS are not configurable |
| Remote control | Voice control | on | `tizen.voiceControl` | the voice assistant of the TV (microphone key) drives the player of Jellyfin Web: play, pause, stop, exit, fast forward, rewind (its media keys), skip forward or back by the seconds said, go to a position, start over (from 0, played), next or previous chapter (the chapter buttons of the player), next or previous episode (its track buttons: the queue), subtitles on (the default track, else the first; a track already on is kept) or off, by a `SetSubtitleStreamIndex` command of the server to the session of the app (the subtitle menu, clicked while the assistant shows, leaves no subtitles); on any page, a card on the screen opened by its title or by its position (in the row of the focused card, else the first row; the last one, or this one: the focused card), and search (the search page with the words); outside the player the player commands are left to the TV. Privileges `microphone` and `voicecontrol`. Next start |
| Remote control | Back on the home screen keeps the app in the background | on | `tizen.backHidesApp` | when Jellyfin Web exits after a Back (*Yes* in its confirmation, however long it takes), the app is only hidden (instant return); off: it quits. *Exit* in the menu always quits |
| Display | Video resolution | panel | `tizen.maxVideoResolution` | `panel` or `1080p`. The resolution given to Jellyfin Web for the videos (`AppHost.screen()` and the `maxVideoWidth` of the profile): 1080p caps both at 1920 × 1080, so the server converts the 4K videos to 1080p. It does not change the interface, whose resolution the TV chooses (the 3840 test of `src/display.ts` only avoids scaling a UI already reported in UHD). Next playback |
| Display | Subtitles in the caption style of the TV | off | `tizen.tvCaptions` | on: the size, text colour, background (colour and opacity) and edge of *Settings › Accessibility › Caption settings* of the TV (`webapis.tvinfo`) are written into the subtitle appearance of each Jellyfin user of the TV (`<user id>-localplayersubtitleappearance3`), at the start and at each playback; the defaults of the TV leave the ones of Jellyfin Web, the other subtitle settings (position, font) are kept. What they replace is saved (`tizen.tvCaptionsBackup`) and given back, off, at the next start or playback; a setting changed in Jellyfin meanwhile is kept |
| Advanced | External links | open in the TV browser | `tizen.externalLinks` | `browser` or `ignore`: nothing opens (a debug log), a link still never navigates the app window |
| Advanced | Debug logs | off | `tizenDebug` | verbose logs of the adapter in the web inspector, at once (the key that was set by hand before) |
| Advanced | Send the diagnostic log to the server | (button) | | sends the last 300 warnings and errors of the app (console warnings and errors, uncaught errors, unhandled rejections, each with its time; a line cut at 2000 characters) with the app version, TV model, firmware, Tizen and Chromium versions, the page (elements, blurhash canvases left and removed) and the responsiveness line of *About*, to `POST /ClientLog/Document` of the signed-in server (`window.ApiClient`): the server writes it in its log directory (`upload_<client>_<version>_<date>_<id>.log`, *Dashboard › Logs*) and the dialog shows its name, or why it was not sent (not signed in, refused by the server when its `AllowClientLogUpload` is off, the server not reached). The queries of the URLs (`api_key`), their `user:password@`, the tokens and the passwords (also in JSON and authorization headers) are left out; the access token is never in it |
| About | (read only) | | | app version, Tizen and Chromium versions (user agent), TV model, panel (Full HD, 4K UHD, 8K, and its resolution once known), HDR (`webapis.avinfo`), first 8 characters of the device id, firmware, audio output (PCM, Dolby Digital…), network (Ethernet, or Wi-Fi with its band and signal), local quality (*Auto (bandwidth test)*, or the maximum in Mbps, with *Ethernet default* when the adapter set it), codecs on one line (`canPlayType`): the highest HEVC 10-bit level the TV plays (L6.1 on a 2025 4K TV), AV1, VP9, E-AC-3, FLAC, and DTS and TrueHD with the checks of the device profile (✗: the server converts them), the page (elements of the DOM, views kept by Jellyfin Web included, blurhash canvases left and removed: see [Blurhash placeholders](#blurhash-placeholders)); the responsiveness since the start: the keys slower than a frame (Event Timing, `PerformanceObserver` on `event` entries from 16 ms: p75 and max of the time from the keydown to the next paint over the last 200, and their count), the long animation frames (`long-animation-frame`) and the JS heap (`performance.memory`); a dash when the TV cannot tell |

> Verbose logs of the adapter: *Settings* › *Tizen* › *Debug logs*, or run `localStorage.setItem('tizenDebug', 'true')` in the app inspector and restart the app.

### Blurhash placeholders

Jellyfin Web draws a blurred preview of each card image (its *blurhash*, decoded by a worker) in a small `<canvas class="blurhash-canvas">` inserted before the image, and only hides it once the image has faded in: the canvases stay in the page for good (~220 on the home page). The adapter removes a canvas at the end of the fade-in of its image (`animationend`, capture phase, the image loaded: no `data-src`, class `lazy-image-fadein`), and a canvas that comes after its image was shown (a `MutationObserver`, once no fade-in runs). The blurred preview while an image loads is kept; an image Jellyfin Web unloads off screen comes back over the plain card background. To drop the placeholders altogether (no worker, no canvas), turn off *Settings › Display › Blurhash* in Jellyfin Web. *Settings › Tizen › About › Page* shows the elements of the page and the canvases left and removed.

### Languages

Jellyfin Web follows its own display language (*Settings › Display › Display language*, about 80 languages), or the one of the TV. The texts the adapter adds (the *Tizen* settings and their *About*, the restart and segment messages, the channel overlay, the playback statistics) exist in English and French, chosen from that same language: the `lang` attribute Jellyfin Web sets on the page, else the language of the TV (`navigator.language`), by its primary subtag (`fr`, `fr-FR`, `fr_CA`); any other language gets English. The diagnostic log sent to the server stays in English, for its administrator.

All these texts are in one place, `src/i18n.ts`: one catalog per language, English the reference. To add a language, add its catalog there (`TEXTS_DE: Texts = { … }`, a copy of `TEXTS_EN` translated, the texts with a count or a value being functions) and its code to `TEXTS` (`{ en: TEXTS_EN, fr: TEXTS_FR, de: TEXTS_DE }`): TypeScript refuses a catalog that misses a text or has an extra one, and `test/adapter/i18n.test.ts` checks it again.

## Build Process
_The [wiki of jellyfin/jellyfin-tizen](https://github.com/jellyfin/jellyfin-tizen/wiki) may also help: its Tizen SDK steps still apply, its app details do not._

### Prerequisites
* Tizen Studio 6.1+ with IDE or Tizen Studio 6.1+ with CLI. See [Installing TV SDK](https://developer.samsung.com/smarttv/develop/getting-started/setting-up-sdk/installing-tv-sdk.html).
* Git
* Node.js 24+

### Getting Started

1. Install prerequisites.
2. Install Certificate Manager using Tizen Studio Package Manager. See [Installing Required Extensions](https://developer.samsung.com/smarttv/develop/getting-started/setting-up-sdk/installing-tv-sdk.html#Installing-Required-Extensions).
3. Create a **Samsung certificate** in Certificate Manager (needs a Samsung account), with the DUID of each TV in its distributor certificate. See [Creating Certificates](https://developer.samsung.com/smarttv/develop/getting-started/setting-up-sdk/creating-certificates.html).
   > The TV only installs a WGT signed with a Samsung certificate. A Tizen certificate is only enough for the emulator.
4. Clone this repository.
   ```sh
   git clone https://github.com/tt-box/jellyfin-tizen.git
   ```
5. Get the Jellyfin Web part of the app, in one of two ways:
   - **the one the CI built**, without building Jellyfin Web: `cd jellyfin-tizen`, `npm ci --no-audit`, then `npm run www:fetch` (needs the [GitHub CLI](https://cli.github.com), logged in; refused when it is not the one of your checkout). Go on with the deployment;
   - or build it yourself, with the steps below.

   Clone [Jellyfin Web](https://github.com/jellyfin/jellyfin-web) at the version this app is built with (`.jellyfin-web-version`, kept up to date by the CI).
   ```sh
   git clone -b "$(cat jellyfin-tizen/.jellyfin-web-version)" https://github.com/jellyfin/jellyfin-web.git
   ```

### Build Jellyfin Web

```sh
cd jellyfin-web
npm ci --no-audit
BROWSERSLIST="chrome >= 130" USE_SYSTEM_FONTS=1 npm run build:production
```

> You should get `jellyfin-web/dist/` directory.

> `BROWSERSLIST="chrome >= 130"` builds Jellyfin Web for the browser of the TV (Tizen 10) instead of old desktop browsers: less transpiled code and fewer polyfills to parse at startup. The CI builds it this way (`jellyfin-web.build.json`).

> `USE_SYSTEM_FONTS=1` is required to discard unused fonts and to reduce the size of the app. (Since Jellyfin Web 10.9)

> Use `npm run build:development` if you want to debug the app.

If any changes are made to `jellyfin-web/`, the `jellyfin-web/dist/` directory will need to be rebuilt using the command above.

### Prepare Interface

```sh
cd jellyfin-tizen
npm ci --no-audit
npm run build                                          # Jellyfin Web from ../jellyfin-web/dist
JELLYFIN_WEB_DIR=/path/to/jellyfin-web/dist npm run build  # from another place
```

> In PowerShell, which has no `VAR=value command`, set the variables in a `.env` file (copy `.env.example`, not committed), read by `npm run build` and `npm run deploy` (`node --env-file-if-exists=.env`), or with `$env:JELLYFIN_WEB_DIR = '..\jellyfin-web\dist'` first.

> You should get `jellyfin-tizen/www/` directory.

> The `JELLYFIN_WEB_DIR` environment variable gives the location of the Jellyfin Web `dist/` (default: `../jellyfin-web/dist`; a relative path is from the repository root, wherever the command runs; it can also be set in a `.env` file, see `.env.example`). It must be a Jellyfin Web build, not a built app: the build refuses an `index.html` that already has the Tizen tags. It reads the Jellyfin Web version in the main bundle and refuses another one, patch included, than `.jellyfin-web-version` (`JELLYFIN_WEB_SKIP_VERSION_CHECK=1` builds it anyway, with a warning: `www/build.json` then says so, and `npm run deploy` needs the same variable). It also checks and prints how Jellyfin Web must be built (`jellyfin-web.build.json`): a Jellyfin Web built for old browsers is refused, here and by `npm run deploy`.

> The whole app, adapter included, is built into `www.tmp/`, which replaces `www/` only once the build succeeded (`www/` is renamed to `www.old/`, `www.tmp/` to `www/`, then `www.old/` is deleted; the previous `www/` is put back if the swap fails): a failed build leaves `www/` as it was. An expected failure (wrong input, version, a `www/` locked by another program on Windows: *close what uses www/*) prints one `Build failed: ...` line. A `www.old/` that could not be deleted is only a warning, deleted by the next build.

> `npm ci` alone is enough to run the tests of the adapter: it no longer builds `www/`.

> Files the TV never loads (legacy subtitle worker, icon font fallbacks, service worker) are left out of `www/`. The build prints the size of `www/`, and fails if Jellyfin Web changed what it patches (main bundle script, PGS worker).

If any changes are made to `jellyfin-web/dist/`, the `jellyfin-tizen/www/` directory will need to be rebuilt using the command above. `npm run build` compiles the adapter itself; `npm run adapter` rebuilds only `www/tizen.js` after a change in `src/` (tests, quick checks).

> The build is a plain Node.js script (`scripts/build.ts`, run with Node's native TypeScript support) that also builds the adapter: TypeScript 7 (`tsc`) compiles the parts of the adapter in `src/` (`PARTS` in `scripts/adapter.ts`), and `scripts/adapter.ts` joins them, in order, into one closure, `www/tizen.js`. Use `npm run typecheck` to check types without building, and `npm run lint` to run Oxlint (strict, type-aware with `oxlint-tsgolint`: `.oxlintrc.json`) on `src/`, `scripts/` and `test/`.

> The adapter is compiled to ES2024 for Chromium 130: it needs a TV with Tizen 10.0+ (2026 models).

> `npm test` runs the tests (`node --test`): the build of `index.html`, the version script, the adapter (`www/tizen.js` with fake Tizen APIs) and, once `www/` is built, a check that Jellyfin Web still has the features, entry points and player buttons the adapter relies on. `npm run test:coverage` also measures the coverage of the adapter, checked by the CI: at least 95 % of its lines, 90 % of its branches and functions. `npm run test:mutation` (local only, not run by the CI: slow) checks that the adapter tests detect each mutant of `test/fixtures/mutants.ts`.

> The tests check the nominal cases, the failures and each limit on both sides: Tizen pause window (1499/1500 ms), long background (59 999/60 000 ms, and on both sides of each delay of the settings: 30 s, 2 min, 5 min), position restore (5/5.5 s), restart attempts (8), HEVC level (152/153/156), each HEVC and AV1 probed level (level − 1, level, level + 1), display info time limit (2 s), screen saver retries (5 s doubling up to 60 s) and unanswered calls (10 s), version limits (255, 65535). An exception thrown by a listener or a timer of the adapter fails the test that did not expect it.

> Verbose logs of the adapter: *Settings* › *Tizen* › *Debug logs*, or run `localStorage.setItem('tizenDebug', 'true')` in the app inspector and restart the app.

### Build WGT

> Make sure the active Certificate Profile in Tizen Certificate Manager is your Samsung certificate: its distributor certificate lists the TVs the WGT can be installed on.

```sh
npm run stage -- .buildResult
rm .buildResult/.staged    # the staging marker is not part of the app
tizen package -t wgt -o "$PWD" -- .buildResult
```

> `tizen build-web` is broken in the Tizen Studio 6.x CLI (missing Eclipse runtime): `npm run stage` copies the app files (`config.xml`, `icon.png`, `index.html`, `service/`, `www/`) to a fresh `.buildResult/` instead, which is all it did; it refuses a `www/` that is not built. As the staging directory is deleted first, inside the repository only `.buildResult` is accepted; elsewhere a missing or empty directory, or one staged before (it holds the `.staged` marker, which `npm run deploy`, the CI and the command above remove before packaging). A relative path is from the directory the command was typed in. Use an absolute output path (`-o`): Tizen Studio 6.x resolves a relative one from its own install directory.

> You should get `Jellyfin.wgt`.

## Deployment

### Quick deploy

With the TV in Developer Mode (its *Host PC IP* set to this computer) and `tizen`/`sdb` in the PATH (or `TIZEN_HOME` set to the Tizen Studio directory). `npm run deploy` builds the adapter (`src/`) first unless it is given a WGT, and refuses a `www/` of another Jellyfin Web version or build script (`www/build.json`): `npm run www:fetch` takes the one the CI built. It reads a `.env` file when there is one (not committed), which also works in PowerShell:

The app installed and the one it replaced are kept in `Jellyfin.installed.wgt` and `Jellyfin.previous.wgt` (signed, not committed): `--previous` goes back to the latter when a new version breaks something, and again to the former. For an older build of the CI (kept 14 days): `gh run download <run id> -n Jellyfin-wgt -D <new directory>`, then `npm run deploy -- <new directory>/Jellyfin.wgt`.

```sh
# .env
TV_IP=192.168.1.50
TIZEN_HOME=C:\tizen-studio
```

```sh
TV_IP=192.168.1.50 npm run deploy                         # package www/ with the active certificate profile, install and launch
TV_IP=192.168.1.50 npm run deploy -- ~/Downloads/Jellyfin.wgt  # install a WGT built by the CI (signed first: it is unsigned)
TV_IP=192.168.1.50 npm run deploy -- --debug                 # launch it with the web inspector: open the printed URL in Chrome
TV_IP=192.168.1.50 npm run deploy -- --logs                  # the same, and print the console of the app here (Ctrl+C to stop)
TV_IP=192.168.1.50 npm run deploy -- --release               # sign and install the latest GitHub release (--release=v12.4.4 for another one)
TV_IP=192.168.1.50 npm run deploy -- --previous              # put back the app installed before this one
```

> `TIZEN_PROFILE` selects another security profile. The Tizen CLI output (and its password prompts, if the profile has no saved password) is shown as it comes. The WGT must be signed with a Samsung certificate whose distributor lists the TV DUID. `--logs` uses the inspector connection: close a Chrome DevTools opened on the app first. `--release` needs the [GitHub CLI](https://cli.github.com/) (logged in): it downloads `Jellyfin.wgt` of the release and checks its build provenance (`gh attestation verify`), then signs it here with the security profile (`tizen package -t wgt -- Jellyfin.wgt`, in a temporary directory removed after the install); `RELEASE_REPO` selects another repository. A given WGT is signed the same way when it holds no signature. A WGT whose file names would be unzipped outside its directory is refused.

### Deploy to Emulator

1. Run an emulator with Tizen 10.0 or later.
2. Install package.
   ```sh
   tizen install -n Jellyfin.wgt -t YOUR_EMULATOR
   ```
   > Specify target with `-t` option. Use `sdb devices` to list them. The app needs Tizen 10.0 or later (`config.xml`).

### Deploy to TV

1. Run TV.
2. Activate Developer Mode on TV. See [Enable Developer Mode on the TV](https://developer.samsung.com/smarttv/develop/getting-started/using-sdk/tv-device.html#Connecting-the-TV-and-SDK).
3. Connect to TV with one of the following options:
   * Device Manager from `Tools -> Device Manager` in Tizen Studio.

   * sdb:
      ```sh
      sdb connect YOUR_TV_IP
      ```
4. Allow installs onto your TV with your Samsung certificate with one of the following options:
   > If you need to change or create a new Samsung certificate (see [Getting-Started](#getting-started) step 3), you will need to [re-build WGT](#build-wgt) once you have the Samsung certificate you'll use for the install.

   * Device Manager from `Tools -> Device Manager` in Tizen Studio:
      * Right-click on the connected device, and select `Permit to install applications`.

   * Tizen CLI:
      ```sh
      tizen install-permit -t YOUR_TV
      ```
      > Specify target with `-t` option. Use `sdb devices` to list them.

   * sdb:
      ```sh
      sdb push ~/SamsungCertificate/<PROFILE_NAME>/*.xml /home/developer
      ```
5. Install package.
   ```sh
   tizen install -n Jellyfin.wgt -t YOUR_TV
   ```
   > Specify target with `-t` option. Use `sdb devices` to list them.

## Project layout

The adapter (`src/`) is what this app adds to Jellyfin Web: it plugs jellyfin-web into the Tizen APIs through `window.NativeShell`. Its parts are joined, in this order, into one script, `www/tizen.js` (see [Prepare Interface](#prepare-interface)). It is compiled to ES2024 and may use any API of Chromium 130: a contract test refuses a newer one.

### Code

| File | Content |
| --- | --- |
| `src/core.ts` | Debug logs (`tizenDebug`), persistent storage asked at the start (`navigator.storage.persist()`: the sign-in and the settings kept when the TV runs short of space), access to the TV product info |
| `src/options.ts` | The options of the *Tizen* settings in `localStorage`: keys, defaults, values, typed read (kept in memory when `localStorage` cannot write) |
| `src/keycodes.ts` | Key codes of the remote |
| `src/server.ts` | Requests to the server: time limit, session of this TV, PlayNow command |
| `src/player.ts` | What the page plays and shows: video player, dialogs, theme video, seek |
| `src/ui.ts` | Message over the page |
| `src/reports.ts` | Playback reports of Jellyfin Web: streams and queue played, volume of the TV added |
| `src/device.ts` | Device id (hash of the TV DUID, migration of the older one), device name (TV model), app info, features declared to jellyfin-web |
| `src/display.ts` | Screen and panel resolution (UHD, 8K), read once at startup with a time limit (the value of the last start, kept in `localStorage`, is used at once); screen given to jellyfin-web, at most 1080p when the Tizen settings limit the videos |
| `src/profile.ts` | Playback profile fixes: PGS rendered by the TV, fMP4-HLS by default, HEVC Main10 on UHD panels, HEVC and AV1 `VideoLevel` raised to the highest level `canPlayType` confirms (never lowered), no Windows Media, no Opus in HLS, no DTS/TrueHD the TV does not decode (`canPlayType`); widest video at most 1920 and no HEVC when the Tizen settings ask for it |
| `src/links.ts` | External links (http/https only) opened in the TV browser, or ignored (Tizen settings) |
| `src/shell.ts` | `window.NativeShell`: init, device profile, exit (Back on the home screen hides the app), layout, screen, features |
| `src/keys.ts` | Remote keys: registration (the keys of the remote only), Pause, Channel +/−, digits, colour keys (action of the Tizen settings: player button, search, player controls or none), CC/MTS, Info (playback statistics, `src/stats.ts`), Search, Tools, Samsung keyboard Done/Cancel |
| `src/channels.ts` | Channel +/− and digits beyond the seek: paging of the rows and grids (the `pageup`/`pagedown` command of Jellyfin Web, else the focus moved 12 items), Live TV zap by channel number and channel number typed, with its overlay |
| `src/screensaver.ts` | TV screen saver off during the playback only (a call without an answer is retried after 10 s), unless turned off in the Tizen settings |
| `src/volume.ts` | Volume commands of the remote control apps (`GeneralCommand` `SetVolume`, `VolumeUp`/`VolumeDown`, `Mute`/`Unmute`/`ToggleMute`) taken from the server websockets (`window.WebSocket` subclassed, sockets ending in `/socket`, a command on both sockets of the session applied once) and applied to the TV (`tizen.tvaudiocontrol`); TV volume and mute in the playback reports, sent again when the TV volume changes |
| `src/network.ts` | Network of the TV (`webapis.network`): the wait of the restart for the gateway, the connection shown in *About*, the full local quality on Ethernet, evaluated again at each network change |
| `src/voice.ts` | Voice control: the commands of the voice assistant of the TV (`webapis.voiceinteraction`) on the player of Jellyfin Web (media keys, position, chapters, next and previous item, subtitles), the cards on the screen opened by title or position, and the search |
| `src/segments.ts` | Media segments (intro, credits, recap, preview, commercial, `GET /MediaSegments/<item>` asked once per item, again after a network or server error: 10 s, then up to 5 min): Green in one seeks to its end, before the action of the colour key; a message when one starts |
| `src/stats.ts` | Playback statistics: the overlay of the Info key in the video player (play method and conversion of the server session, source, stream, bitrate, decoded size, dropped frames, buffer ahead), refreshed every second |
| `src/captions.ts` | Subtitles in the caption style of the TV (`webapis.tvinfo`), when the Tizen settings ask for it, and the look of Jellyfin given back when they no longer do |
| `src/diagnostics.ts` | Diagnostic log: the last 300 console warnings and errors, uncaught errors and unhandled rejections (the console shows the same, no recursion; URL queries, tokens and passwords left out), sent to `/ClientLog/Document` of the server with the app and TV versions; responsiveness (Event Timing of the keys over 16 ms: p75 and max of the last 200, long animation frames, JS heap), observed from the start and shown in *About* |
| `src/background.ts` | Pause and resume around the background (Home, multitasking), position restore, restart of a server stream after a long background (streams of the last playback report, else of the server session) |
| `src/blurhash.ts` | Blurhash placeholders: the `<canvas>` of a card image removed once the image has faded in (`animationend` in the capture phase) or, inserted late, once it is shown (`MutationObserver`); elements of the page and canvases left and removed, for *About* and the diagnostic log |
| `src/settings.ts` | Tizen settings: the *Tizen* entry added to the Settings page of jellyfin-web on its `viewshow`, and its dialog (sections, selectors, the button that sends the diagnostic log, About, remote keys, scroll to the focused option, Back closes it, its texts in `src/i18n.ts`) |
| `src/i18n.ts` | The texts of the adapter shown on the TV, one catalog per language (English, the reference and the fallback, and French) typed as the English one; the language of Jellyfin Web (`lang` attribute), else of the TV, picks the catalog of its primary subtag |
| `src/youtube.ts` | YouTube trailers: the `window.YT` of Jellyfin Web's plugin, whose player is the page of the web service in an iframe (init to `http://127.0.0.1:8128` only, `MessagePort`), its time limits and error messages (see [YouTube trailers](#youtube-trailers)) |
| `service/service.js` | The web service of the package (`<tizen:service>`): an HTTP server on `127.0.0.1:8128` serving `GET /player.html` only, the player page of the trailers (its iframe API player driven through the port of the app) |
| `src/main.ts` | Startup, last part: gives `window.NativeShell` to jellyfin-web first, then runs each install (`INSTALLS`, whose order counts for the keys and the errors of the startup) on its own, a failing one logged |
| `src/tizen-env.d.ts` | Typings of the Tizen and Samsung APIs, of the jellyfin-web objects the adapter uses |
| `config.xml`, `index.html`, `icon.png` | Tizen app: id, privileges (`tv.audio` for the volume, `network.public` for the network state, `microphone` and `voicecontrol` for the voice control, `application.launch` for the links and the YouTube service), the web service `<package>.youtube` (`service/service.js`), start page (`www/index.html`), icon |
| `jellyfin-web.build.json` | How Jellyfin Web must be built (`BROWSERSLIST`, `USE_SYSTEM_FONTS`), read by the CI, checked and printed by the build |
| `scripts/errors.ts` | Expected errors of the scripts (`UserError`): printed as one line, exit code 1 |
| `.env.example` | Local settings read by `npm run build` and `npm run deploy` from a `.env` file (Jellyfin Web dist, TV address, Tizen profile) |
| `docs/releases/<version>.md` | Release notes of a version; without one, the release lists the commits that changed the app |

### Build

`npm run build` makes `www/` (Jellyfin Web + the adapter, compiled by the build itself); the CI then zips it into an unsigned `Jellyfin.wgt`, signed by `npm run deploy` on your computer.

| Step | Command | File | Input → output |
| --- | --- | --- | --- |
| Jellyfin Web | `npm run build:production` (in jellyfin-web) | `.jellyfin-web-version` | Jellyfin Web release, built for Chromium 130+ (`BROWSERSLIST`) → `jellyfin-web/dist/` |
| App files | `npm run build` | `scripts/build.ts` | `dist/` + adapter → `www/` (built whole in `www.tmp/`, then swapped in through `www.old/`; `www/` kept as it was on a failure): copy without the unused files, CSP and Tizen scripts in `index.html`, PGS worker fix, fails on an unexpected Jellyfin Web or another version than `.jellyfin-web-version` |
| App files of the CI | `npm run www:fetch` | `scripts/fetch-www.ts` | latest build of master (GitHub CLI, kept 14 days) → `www/`, without a clone of Jellyfin Web; refused when it is not the one of this checkout |
| Adapter | `npm run adapter` (`npm run build` compiles it too) | `tsconfig.json`, `scripts/adapter.ts` | `src/*.ts` → `.adapter/*.js` (`tsc`, ES2024) → `www/tizen.js` (one closure, in `PARTS` order) |
| Checks | `npm run typecheck`, `npm run lint`, `npm run test:coverage`, `npm run test:mutation` | `scripts/tsconfig.json`, `test/tsconfig.json`, `.oxlintrc.json`, `scripts/mutation.ts` | Types of `src/`, `scripts/`, `test/`; Oxlint, strict and type-aware (the correctness, suspicious, pedantic, perf and style categories as errors, each rule turned off says why in `.oxlintrc.json`); tests and coverage of `www/tizen.js`; mutants of `www/tizen.js` the adapter tests must detect |
| Version | `npm run version:set -- 12.4.3` | `scripts/set-version.ts` | `package.json`, `package-lock.json`, `config.xml` |
| Stage | `npm run stage -- .buildResult` | `scripts/stage.ts` | app files + `service/` + `www/` → a fresh directory to package, with a `.staged` marker (used by deploy and the CI) |
| Package | `tizen package -t wgt` | `config.xml`, `index.html`, `icon.png`, `service/service.js` | `.buildResult/` (app files + `service/` + `www/`) → `Jellyfin.wgt`, signed with the security profile |
| Deploy | `npm run deploy [-- --debug\|--logs] [app.wgt\|--release[=tag]\|--previous]` | `scripts/deploy.ts` | adapter + stage + package (or a given WGT, or a GitHub release with its provenance checked, signed when they are not: `scripts/wgt.ts`) → TV in Developer Mode, launched (with the web inspector, or its console printed) |
| CI build | push, pull request | `.github/workflows/build.yml` | lint (actionlint with shellcheck, oxlint) → Jellyfin Web (cached) + app + tests (coverage; mutants are local only) → unsigned WGT (`scripts/wgt.ts` fails on a signature or a certificate in it) |
| CI release | daily, or run by hand | `.github/workflows/maintain.yml` | Jellyfin Web update → version → build on `maintain/next` → master → draft release (SHA-256, provenance) |
| Updates | weekly | `.github/dependabot.yml`, `.github/workflows/dependabot-automerge.yml` | npm and GitHub Actions updates, green minor/patch PR of `@types/node` merged automatically |

### Tests

`npm test` runs them all (`node --test`), `npm run test:coverage` also checks the coverage of the adapter. They run the built `www/tizen.js` in a fake page of a TV, never the code of `src/` directly: a part can be reorganised without a change of its tests.

| Path | What it checks |
| --- | --- |
| `test/adapter/<part>.test.ts` | The behaviour of a part: nominal cases, failures and each limit on both sides (`core` and `main` in `shell.test.ts`, `tizen10.test.ts` for the builtins of the TV browser) |
| `test/helpers/adapter.ts` | The fake page: DOM (linkedom), Tizen and Samsung APIs, medias, clock and server |
| `test/contract.test.ts`, `test/fixtures/jellyfin-web-contract.ts` | What the adapter relies on in Jellyfin Web is still in the built one, and the adapter uses no API newer than Chromium 130 |
| `test/scripts/` | The scripts and the workflows; `parts.test.ts` keeps the parts of `src/` free of dead code and of new dependency cycles |
| `test/service.test.ts` | The web service of the trailers |
| `test/fixtures/mutants.ts` | `npm run test:mutation [-- filter]`: deliberate slips in `www/tizen.js` the tests must see. Run by hand, not by the CI; several minutes in all |

No test runs the app in a real browser or on a TV: after a change of the player, the trailers or the restart, try it on the TV.

**To add a feature:** a part `src/<name>.ts` that only declares, with an `install<Name>()`; its name in `PARTS` (`scripts/adapter.ts`) and its install in `src/main.ts`; its option in `src/options.ts` and in a section of the dialog (`SETTINGS_SECTIONS`, `src/settings.ts`), its texts in `src/i18n.ts`; what it relies on in Jellyfin Web in the contract; its tests in `test/adapter/<name>.test.ts`.

## Versioning and updates

The app version follows Jellyfin: `major.minor` is the Jellyfin Web version it is built from, and the patch counts the releases of this app for it (Jellyfin Web `v12.4` → `12.4.0`, `12.4.1`, …). It is written in `package.json` and `config.xml` (`npm run version:set -- 12.4.3`); the Build workflow checks they match.

The [Maintain](.github/workflows/maintain.yml) workflow runs every day:

1. reports the new commits of [jellyfin/jellyfin-tizen](https://github.com/jellyfin/jellyfin-tizen), which this app comes from, in an issue, once: nothing is merged from it;
2. follows the latest Jellyfin Web release (`.jellyfin-web-version`; when the GitHub API does not answer, a warning and the current version);
3. when the app changed since the latest tag that has a release, sets the next version (after the latest published release, and after a tag left by a withdrawn one, as `v12.4.3`: a number is never used twice). Dependency-only updates do not count, except TypeScript (it compiles the adapter), whose update makes a release, and a change of the `package.json` scripts (they build the app);
4. builds these commits from the `maintain/next` branch and only then fast-forwards master to them: an update that breaks the build never reaches master;
5. for a new version, creates a draft release with the unsigned WGT, its SHA-256, a build provenance attestation (`gh attestation verify Jellyfin.wgt -R tt-box/jellyfin-tizen`) and its notes (see [Releases](#releases)).

GitHub does not run the schedule of a fork, and may stop the one of a repository without activity for 60 days: each push build warns when the last daily run is older than 3 days (*Actions → Maintain → Enable workflow*, or run it by hand).

A failed run opens a *Maintain failed* issue naming the failed jobs and steps, commented only when a later run fails elsewhere, and closed by the next successful run.

### Releases

Maintain only creates **drafts**: nothing is published without a person.

1. **Notes.** Write them in `docs/releases/<version>.md` (e.g. [`docs/releases/12.4.4.md`](docs/releases/12.4.4.md)) and commit it to master: the draft takes this file, read at the built commit, as its body. Without one, the body is the Jellyfin Web version and a *Changements* list: the commits since the latest published release that changed the app files (merges and `Release x.y.z` commits left out; the last 50 commits for the first release), then the pull requests GitHub lists, if any (Dependabot updates left out, [`.github/release.yml`](.github/release.yml)). A *Vérification* section (SHA-256, provenance, how to sign and install) is always added.
2. **Draft.** Maintain drafts `v<version>` with `Jellyfin.wgt` and replaces the previous drafts it made (draft releases with a `vX.Y.Z` tag; other drafts are left alone). The tag is made with the draft, and removed when the draft cannot be made. To draft now, or to take notes written after the draft, run it by hand: *Actions → Maintain → Run workflow*, with *force* (`gh workflow run maintain.yml -f force=true`). When the latest Jellyfin Web breaks the build, *keep_web* makes a release of the app with the current one. A re-run of the same build only uploads the WGT again and updates its SHA-256: notes edited by hand in the draft are kept. A version already published is never changed: the run fails, bump the version or delete that release.
3. **À valider sur TV.** For the first release, and when Jellyfin Web changes its major or minor version (`v12.4` → `v12.5`) since the latest published release, its notes start with a *⚠️ À valider sur TV* warning: install the draft's WGT on a TV (`npm run deploy -- --release=v<version>`) and check the playback before publishing it. A patch version needs no such check.
4. **Publish.** On the draft, *Edit → Publish release* (remove the *À valider sur TV* warning from the notes once checked), or `gh release edit v<version> --draft=false --title "Jellyfin <version>"`. The next version then counts its patch after this one; the tag of a published release is never moved.

Dependabot updates npm packages and GitHub Actions weekly, npm releases once they are 3 days old. Only the minor/patch PR of `@types/node` (with `undici-types`) is merged automatically once the Build is green (a PR in conflict is left to Dependabot's rebase), when `package.json` and `package-lock.json` change for nothing else: these types do not run in the build of the app. Everything else waits for a review: TypeScript (it compiles the adapter), linkedom and its dependencies (they write `index.html`), majors and GitHub Actions.

### Signing

Nothing the CI uploads or publishes is signed, and it needs no certificate: a signature holds the certificates it was made with, and the **Samsung distributor certificate** has the e-mail address of its owner and the DUIDs of the TVs. The build (`scripts/wgt.ts`) and the release job both fail when the WGT holds a signature or a certificate.

`npm run deploy` signs on your computer, with the active profile of Certificate Manager (or `TIZEN_PROFILE`): do not publish or attach a WGT it signed. Keep using the same author certificate: a WGT signed by another author cannot update the installed app. To add a TV, recreate the distributor certificate with all the DUIDs. Certificate Manager shows the expiry dates of both certificates.

> Only connect the app to a Jellyfin server you trust: the server (and its plugins) runs code in the app, with the same Tizen privileges.
