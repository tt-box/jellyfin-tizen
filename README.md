<h1 align="center">Jellyfin for Tizen</h1>
<h3 align="center">Part of the <a href="https://jellyfin.org">Jellyfin Project</a></h3>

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
<a href="https://github.com/jellyfin/jellyfin-tizen"><img alt="Upstream" src="https://img.shields.io/badge/upstream-jellyfin%2Fjellyfin--tizen-00a4dc?logo=github"/></a>
<br/>
<img alt="TypeScript" src="https://img.shields.io/github/package-json/dependency-version/tt-box/jellyfin-tizen/dev/typescript?logo=typescript&amp;logoColor=white&amp;color=3178c6"/>
<img alt="Node.js" src="https://img.shields.io/github/package-json/engines/tt-box/jellyfin-tizen?label=node&amp;color=5fa04e&amp;logo=nodedotjs&amp;logoColor=white"/>
<img alt="Tizen" src="https://img.shields.io/badge/Tizen-7.0%2B-1428a0?logo=samsung&amp;logoColor=white"/>
<a href="https://github.com/tt-box/jellyfin-tizen/blob/master/.github/dependabot.yml"><img alt="Dependabot" src="https://img.shields.io/badge/dependabot-auto--merge-025e8c?logo=dependabot&amp;logoColor=white"/></a>
<a href="https://github.com/tt-box/jellyfin-tizen/blob/master/LICENSE"><img alt="License" src="https://img.shields.io/github/license/tt-box/jellyfin-tizen"/></a>
</p>

<p align="center">
<img alt="Logo Banner" src="https://raw.githubusercontent.com/jellyfin/jellyfin-ux/master/branding/SVG/banner-logo-solid.svg?sanitize=true"/>
</p>

## Versioning and updates

The app version follows Jellyfin: `major.minor` is the Jellyfin Web version it is built from, and the patch counts the releases of this app for it (Jellyfin Web `v12.4` → `12.4.0`, `12.4.1`, …). It is written in `package.json` and `config.xml` (`npm run version:set -- 12.4.3`); the Build workflow checks they match.

The [Maintain](.github/workflows/maintain.yml) workflow runs every day:

1. merges [jellyfin/jellyfin-tizen](https://github.com/jellyfin/jellyfin-tizen) ([sync-upstream.sh](.github/scripts/sync-upstream.sh)). Files this fork replaced or owns (`.github`, `README.md`, `config.xml`, `package*.json`, `gulpfile.babel.js`, `tizen.js`) keep the fork version and upstream changes to them are reported in an issue to be ported (`tizen.js` → `src/`). A conflict or a refused push opens an issue and never blocks the next steps;
2. follows the latest Jellyfin Web release (`.jellyfin-web-version`);
3. when the app changed (dependency-only updates do not count), sets the next version (after the latest published release);
4. builds these commits from the `maintain/next` branch and only then fast-forwards master to them: an update that breaks the build never reaches master;
5. for a new version, creates a draft release with the WGT signed with the Samsung certificate, its SHA-256, a build provenance attestation (`gh attestation verify Jellyfin.wgt -R tt-box/jellyfin-tizen`) and the changes since the latest published release.

A failed run opens (or comments) a *Maintain failed* issue.

Dependabot updates npm packages and GitHub Actions weekly, npm releases once they are 3 days old. The grouped npm minor/patch PR is merged automatically once the Build is green; major and GitHub Actions updates wait for a review.

### Signing secrets

Recent Samsung TVs (Tizen 7+) only install a WGT signed with a **Samsung certificate** (author + distributor listing the TV DUIDs, created with Tizen Studio Certificate Manager and the Samsung Certificate Extension). The Build workflow signs with it when these secrets are set, and the Maintain workflow refuses to release without them:

| Secret | Value |
| --- | --- |
| `TIZEN_AUTHOR_P12` | `base64 -w0 author.p12` |
| `TIZEN_AUTHOR_PASSWORD` | author certificate password |
| `TIZEN_DISTRIBUTOR_P12` | `base64 -w0 distributor.p12` |
| `TIZEN_DISTRIBUTOR_PASSWORD` | distributor certificate password |

Keep using the same author certificate: a WGT signed by another author cannot update the installed app. To add a TV, recreate the distributor certificate with all the DUIDs and update `TIZEN_DISTRIBUTOR_P12`. Pull request builds never get these secrets and are signed with a temporary certificate.

> The signing job runs in the `signing` environment, which only master may use: define the four secrets in *Settings → Environments → signing* (rather than as repository secrets) so that a manual run on another branch cannot sign with them.

> Optional `SYNC_TOKEN` secret (fine-grained token with *Contents* and *Workflows* write access): needed to push upstream merges that change `.github/workflows`, which the default `GITHUB_TOKEN` is not allowed to do.

> Only connect the app to a Jellyfin server you trust: the server (and its plugins) runs code in the app, with the same Tizen privileges.

## Remote control

| Key | Action |
| --- | --- |
| Play, Pause, Stop, ⏪ ⏩ | playback control |
| Channel + / − | next / previous item of the queue (video player) |
| 0–9 | seek to 0 %–90 % (video player) |
| Red (or CC) | subtitle menu (video player) |
| Green (or MTS) | audio track menu (video player) |
| Yellow | playback settings (video player) |
| Info | shows the player controls |
| Blue | search |
| Back on the home screen | puts the app in the background (instant return); *Exit* in the menu quits it |

The colour keys are on the "123" on-screen keypad of the SolarCell remotes.

The playback pauses while the app is in the background and resumes when it comes back. After more than a minute, a stream remuxed or transcoded by the server is played again from its position, with the same audio and subtitle tracks.

## Project layout

The adapter (`src/`) is what this fork adds to Jellyfin Web: it plugs jellyfin-web into the Tizen APIs through `window.NativeShell`. Its parts are joined, in this order, into one script, `www/tizen.js` (see [Prepare Interface](#prepare-interface)).

### Code

| File | Content |
| --- | --- |
| `src/core.ts` | Debug logs (`tizenDebug`), Tizen version, access to the TV product info |
| `src/device.ts` | Device id (hash of the TV DUID, migration of the older one), device name (TV model), app info, features declared to jellyfin-web |
| `src/display.ts` | Screen and panel resolution (UHD, 8K), read once at startup with a time limit |
| `src/profile.ts` | Playback profile fixes: PGS rendered by the TV, fMP4-HLS by default, HEVC Main10 on UHD panels, no Windows Media on Tizen 9+, no Opus in HLS |
| `src/links.ts` | External links (http/https only) opened in the TV browser |
| `src/shell.ts` | `window.NativeShell`: init, device profile, exit (Back on the home screen hides the app), layout, screen, features |
| `src/keys.ts` | Remote keys: registration, Pause, Channel +/−, digits, colour keys, Info, Blue, Samsung keyboard Done/Cancel |
| `src/screensaver.ts` | TV screen saver off during the playback only |
| `src/background.ts` | Pause and resume around the background (Home, multitasking), position restore, restart of a server stream after a long background |
| `src/tizen-env.d.ts` | Typings of the Tizen and Samsung APIs, of the jellyfin-web objects the adapter uses |
| `config.xml`, `index.html`, `icon.png` | Tizen app: id, privileges, start page (`www/index.html`), icon |

### Build

`npm run build` makes `www/` (Jellyfin Web + the adapter); the CI then signs it into `Jellyfin.wgt`.

| Step | Command | File | Input → output |
| --- | --- | --- | --- |
| Jellyfin Web | `npm run build:production` (in jellyfin-web) | `.jellyfin-web-version` | Jellyfin Web release, built for Chromium 94+ (`BROWSERSLIST`) → `jellyfin-web/dist/` |
| App files | `node scripts/build.ts` | `scripts/build.ts` | `dist/` → `www/`: copy without the unused files, CSP and Tizen scripts in `index.html`, PGS worker fix, fails on an unexpected Jellyfin Web |
| Adapter | `npm run adapter` | `tsconfig.json`, `scripts/adapter.ts` | `src/*.ts` → `.adapter/*.js` (`tsc`, ES2022) → `www/tizen.js` (one closure, in `PARTS` order) |
| Checks | `npm run typecheck`, `npm run test:coverage` | `scripts/tsconfig.json` | Types of `src/`, `scripts/`, `test/`; tests and coverage of `www/tizen.js` |
| Version | `npm run version:set -- 12.4.3` | `scripts/set-version.ts` | `package.json`, `package-lock.json`, `config.xml` |
| Package | `tizen package -t wgt` | `config.xml`, `index.html`, `icon.png` | `.buildResult/` (app files + `www/`) → `Jellyfin.wgt`, signed with the security profile |
| Deploy | `npm run deploy [-- --debug] [app.wgt]` | `scripts/deploy.ts` | WGT → TV in Developer Mode, launched (with the web inspector) |
| CI build | push, pull request | `.github/workflows/build.yml` | lint (actionlint, shellcheck) → Jellyfin Web (cached) + app + tests → WGT signed with the Samsung certificate (`signing` environment) |
| CI release | daily, or run by hand | `.github/workflows/maintain.yml`, `.github/scripts/sync-upstream.sh` | upstream sync + Jellyfin Web update → version → build on `maintain/next` → master → draft release (SHA-256, provenance) |
| Updates | weekly | `.github/dependabot.yml`, `.github/workflows/dependabot-automerge.yml` | npm and GitHub Actions updates, green npm minor/patch PR merged automatically |

### Tests

`npm test` runs them all (`node --test`); `npm run test:coverage` also checks the coverage of the adapter. Each part of `src/` has its test file in `test/adapter/`, with the nominal cases, the failures and each limit on both sides.

| File | Content |
| --- | --- |
| `test/adapter/device.test.ts` | Device id: hash of the DUID, same id after a reinstall, stored id kept, migration of the base64 id, random id without DUID or crypto; generic name without model |
| `test/adapter/display.test.ts` | Full HD, UHD and 8K panels, UI already in UHD (3839/3840), display info error, 2 s time limit and late answer |
| `test/adapter/profile.test.ts` | Windows Media on Tizen 8 / 9.0, Opus in HLS, widest video per panel, HEVC Main10 and level (152/153/156), PGS and fMP4-HLS defaults, unreadable credentials |
| `test/adapter/links.test.ts` | Only http/https opened (file:, tizen:, data:, javascript:, relative, invalid refused), launch error, clicks on external links |
| `test/adapter/shell.test.ts` | Supported features (any case), layout, app name and version, adapter loaded twice |
| `test/adapter/keys.test.ts` | Key registration (batch, failing batch or key), Pause, digits 0–9, Channel +/−, trusted events only, dialogs and text fields, Samsung keyboard, colour keys, Info, Blue, Back 999/1000 ms |
| `test/adapter/screensaver.test.ts` | Off during the playback only, several media, retries after 5 s doubling up to 60 s, no appcommon API |
| `test/adapter/background.test.ts` | Short background, Tizen pause 1499/1500 ms, position 5/5.5 s, long background 59 999/60 000 ms, server stream restart (streams, live TV, position 0, other server), waits for the session and the network, 8 attempts |
| `test/helpers/adapter.ts` | Test harness: runs the built `www/tizen.js` with fake Tizen and Samsung APIs, remote keys, clicks, a clock moved by the test only, mocked timers, playback in the background |
| `test/contract.test.ts` | Checks that the built Jellyfin Web still has what the adapter relies on: features, entry points, player buttons, key codes, no bare core-js import |
| `test/scripts/build.test.ts` | `index.html` transform (CSP, Tizen scripts, refused inputs), unused files, PGS worker fix |
| `test/scripts/adapter.test.ts` | Adapter bundle: order of the parts, one strict mode, load guard, missing or unknown part |
| `test/scripts/set-version.test.ts` | Version limits (255, 65535, invalid forms), `config.xml` widget version only |

## Build Process
_Also look [Wiki](https://github.com/jellyfin/jellyfin-tizen/wiki)._

### Prerequisites
* Tizen Studio 6.1+ with IDE or Tizen Studio 6.1+ with CLI. See [Installing TV SDK](https://developer.samsung.com/smarttv/develop/getting-started/setting-up-sdk/installing-tv-sdk.html).
* Git
* Node.js 24+

### Getting Started

1. Install prerequisites.
2. Install Certificate Manager using Tizen Studio Package Manager. See [Installing Required Extensions](https://developer.samsung.com/smarttv/develop/getting-started/setting-up-sdk/installing-tv-sdk.html#Installing-Required-Extensions).
3. Setup Tizen certificate in Certificate Manager. See [Creating Certificates](https://developer.samsung.com/smarttv/develop/getting-started/setting-up-sdk/creating-certificates.html).
   > If you have installation problems with the Tizen certificate, try creating a Samsung certificate. In this case, you will also need a Samsung account.
4. Clone or download Jellyfin Tizen (this) repository.
   ```sh
   git clone https://github.com/tt-box/jellyfin-tizen.git
   ```
5. Clone [Jellyfin Web](https://github.com/jellyfin/jellyfin-web) at the version this app is built with (`.jellyfin-web-version`, kept up to date by the CI).
   ```sh
   git clone -b "$(cat jellyfin-tizen/.jellyfin-web-version)" https://github.com/jellyfin/jellyfin-web.git
   ```

### Build Jellyfin Web

```sh
cd jellyfin-web
npm ci --no-audit
BROWSERSLIST="chrome >= 94" USE_SYSTEM_FONTS=1 npm run build:production
```

> You should get `jellyfin-web/dist/` directory.

> `BROWSERSLIST="chrome >= 94"` builds Jellyfin Web for the browser of the oldest supported TV (Tizen 7) instead of old desktop browsers: less code to parse at startup. The CI builds it this way.

> `USE_SYSTEM_FONTS=1` is required to discard unused fonts and to reduce the size of the app. (Since Jellyfin Web 10.9)

> Use `npm run build:development` if you want to debug the app.

If any changes are made to `jellyfin-web/`, the `jellyfin-web/dist/` directory will need to be rebuilt using the command above.

### Prepare Interface

```sh
cd jellyfin-tizen
npm ci --no-audit
JELLYFIN_WEB_DIR=../jellyfin-web/dist npm run build
```

> You should get `jellyfin-tizen/www/` directory.

> The `JELLYFIN_WEB_DIR` environment variable gives the location of the Jellyfin Web `dist/` (default: `node_modules/jellyfin-web/dist`). It must be a Jellyfin Web build, not a built app: the build refuses an `index.html` that already has the Tizen tags.

> `npm ci` alone is enough to run the tests of the adapter: it no longer builds `www/`.

> Files the TV never loads (legacy subtitle worker, icon font fallbacks, service worker) are left out of `www/`. The build prints the size of `www/`, and fails if Jellyfin Web changed what it patches (main bundle script, PGS worker).

If any changes are made to `jellyfin-web/dist/`, the `jellyfin-tizen/www/` directory will need to be rebuilt using the command above. `npm run adapter` rebuilds only `www/tizen.js` after a change in `src/`.

> The build is a plain Node.js script (`scripts/build.ts`, run with Node's native TypeScript support) followed by the adapter build: TypeScript 7 (`tsc`) compiles the parts of the adapter in `src/` (device, display, profile, links, shell, keys, screensaver, background), and `scripts/adapter.ts` joins them, in order, into one closure, `www/tizen.js`. Use `npm run typecheck` to check types without building.

> The adapter is compiled to ES2022: it needs a TV with Tizen 7.0+ (2022 models and later).

> `npm test` runs the tests (`node --test`): the build of `index.html`, the version script, the adapter (`www/tizen.js` with fake Tizen APIs) and, once `www/` is built, a check that Jellyfin Web still has the features, entry points and player buttons the adapter relies on. `npm run test:coverage` also measures the coverage of the adapter, checked by the CI: at least 95 % of its lines, 90 % of its branches and functions.

> The tests check the nominal cases, the failures and each limit on both sides: Tizen pause window (1499/1500 ms), long background (59 999/60 000 ms), position restore (5/5.5 s), Back to the home screen (999/1000 ms), restart attempts (8), HEVC level (152/153/156), Tizen 9.0, display info time limit (2 s), screen saver retries (5 s doubling up to 60 s), version limits (255, 65535).

> Verbose logs of the adapter: run `localStorage.setItem('tizenDebug', 'true')` in the app inspector and restart the app.

### Build WGT

> Make sure you select the appropriate Certificate Profile in Tizen Certificate Manager. This determines which devices you can install the widget on.

```sh
rm -rf .buildResult && mkdir .buildResult
cp -r config.xml icon.png index.html www .buildResult/
tizen package -t wgt -o "$PWD" -- .buildResult
```

> `tizen build-web` is broken in the Tizen Studio 6.x CLI (missing Eclipse runtime): the app files are copied to `.buildResult/` instead, which is all it did. Use an absolute output path (`-o`): Tizen Studio 6.x resolves a relative one from its own install directory.

> You should get `Jellyfin.wgt`.

## Deployment

### Quick deploy

With the TV in Developer Mode (its *Host PC IP* set to this computer) and `tizen`/`sdb` in the PATH (or `TIZEN_HOME` set to the Tizen Studio directory). `npm run deploy` builds the adapter (`src/`) first, and reads a `.env` file when there is one (not committed), which also works in PowerShell:

```sh
# .env
TV_IP=192.168.1.50
TIZEN_HOME=C:\tizen-studio
```

```sh
TV_IP=192.168.1.50 npm run deploy                         # package www/ with the active certificate profile, install and launch
TV_IP=192.168.1.50 npm run deploy -- ~/Downloads/Jellyfin.wgt  # install a WGT built by the CI
TV_IP=192.168.1.50 npm run deploy -- --debug                 # launch it with the web inspector: open the printed URL in Chrome
```

> `TIZEN_PROFILE` selects another security profile. The Tizen CLI output (and its password prompts, if the profile has no saved password) is shown as it comes. The WGT must be signed with a Samsung certificate whose distributor lists the TV DUID.

### Deploy to Emulator

1. Run emulator.
2. Install package.
   ```sh
   tizen install -n Jellyfin.wgt -t T-samsung-7.0-x86
   ```
   > Specify target with `-t` option. Use `sdb devices` to list them. The app needs Tizen 7.0 or later (`config.xml`).

### Deploy to TV

1. Run TV.
2. Activate Developer Mode on TV. See [Enable Developer Mode on the TV](https://developer.samsung.com/smarttv/develop/getting-started/using-sdk/tv-device.html#Connecting-the-TV-and-SDK).
3. Connect to TV with one of the following options:
   * Device Manager from `Tools -> Device Manager` in Tizen Studio.

   * sdb:
      ```sh
      sdb connect YOUR_TV_IP
      ```
4. If you are using a Samsung certificate, allow installs onto your TV using your certificate with one of the following options:
   > If you need to change or create a new Samsung certificate (see [Getting-Started](#getting-started) step 3), you will need to [re-build WGT](#build-wgt) once you have the Samsung certificate you'll use for the install.

   * Device Manager from `Tools -> Device Manager` in Tizen Studio:
      * Right-click on the connected device, and select `Permit to install applications`.

   * Tizen CLI:
      ```sh
      tizen install-permit -t UE65NU7400
      ```
      > Specify target with `-t` option. Use `sdb devices` to list them.

   * sdb:
      ```sh
      sdb push ~/SamsungCertificate/<PROFILE_NAME>/*.xml /home/developer
      ```
5. Install package.
   ```sh
   tizen install -n Jellyfin.wgt -t UE65NU7400
   ```
   > Specify target with `-t` option. Use `sdb devices` to list them.
