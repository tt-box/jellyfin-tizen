/**
 * What the adapter (src/) relies on in the jellyfin-web build of www/, checked by test/contract.test.ts.
 *
 * Each entry: what it is, the www/ files to search (a glob on the file name, * for any characters)
 * and a needle, a string or a regular expression on the minified code. A needle is the shortest
 * code that still shows the behaviour: when jellyfin-web changes it, check the adapter, then the
 * needle.
 */
export interface ContractEntry {
    what: string;
    files: string;
    needle: string | RegExp;
}

const MAIN = 'main.*.bundle.js';
const ANY = '*.js';

export const CONTRACT: readonly ContractEntry[] = [
    // NativeShell: the entry points jellyfin-web calls (src/shell.ts)
    ...['NativeShell', 'AppHost', 'getDeviceProfile', 'getDefaultLayout', 'enableFullscreen', 'getPlugins', 'openUrl'].map((name) => ({
        what: 'NativeShell entry point ' + name, files: MAIN, needle: name
    })),
    { what: 'getDeviceProfile gets the profile builder and the jellyfin-web version', files: MAIN, needle: /NativeShell\.AppHost\.getDeviceProfile\(\w+(?:\.\w+)?,"\d+\.\d+\.\d+"\)/ },

    // Profile builder options the adapter passes (src/shell.ts getDeviceProfile)
    { what: 'profile option maxVideoWidth', files: MAIN, needle: '.maxVideoWidth' },
    { what: 'profile option enableSsaRender', files: MAIN, needle: '.enableSsaRender' },

    // Defaults the adapter writes in localStorage (src/profile.ts)
    { what: 'PGS rendering setting, read from localStorage', files: MAIN, needle: /"true"===\w+\.\w+\.get\("subtitlerenderpgs"\)/ },
    { what: 'fMP4-HLS setting, a local (not server) user setting', files: MAIN, needle: 'this.get("preferFmp4HlsContainer",!1)' },
    { what: 'user settings in localStorage are keyed "<UserId>-<name>"', files: MAIN, needle: /return \w&&\(\w=\w\+"-"\+\w\),\w/ },
    { what: 'credentials in localStorage under jellyfin_credentials', files: ANY, needle: '"jellyfin_credentials"' },
    { what: 'credentials have a Servers list', files: ANY, needle: 'credentials().Servers' },

    // App mode set by scripts/build.ts in index.html
    { what: 'appMode cordova handling (no service worker, persistent device id)', files: MAIN, needle: '"cordova"===window.appMode' },

    // Device id (src/device.ts)
    { what: 'device id key _deviceId2', files: MAIN, needle: '"_deviceId2"' },

    // Remote keys (src/keys.ts)
    { what: 'keydown: the KeyboardEvent.code fallback for unknown key codes', files: MAIN, needle: /\[(\w)\.keyCode\]\|\|\1\.code/ },
    { what: 'key name Pause', files: MAIN, needle: '19:"Pause"' },
    { what: 'key name Find (search)', files: MAIN, needle: 'case"Find":' },
    { what: 'key name MediaTrackNext', files: MAIN, needle: 'case"MediaTrackNext":' },
    { what: 'key name MediaTrackPrevious', files: MAIN, needle: '"MediaTrackPrevious"' },
    { what: 'video player route /video', files: MAIN, needle: '{path:"video",' },
    { what: 'dialogs are in a .dialogContainer', files: MAIN, needle: 'classList.add("dialogContainer")' },
    { what: 'an open dialog has the class opened', files: MAIN, needle: 'classList.add("opened")' },
    { what: 'jellyfin-web finds the open dialog with the selector of the adapter', files: MAIN, needle: '".dialogContainer .dialog.opened"' },

    // Background restart (src/background.ts)
    { what: 'the playback manager reports the start', files: MAIN, needle: /,"reportPlaybackStart"\)/ },
    { what: 'the playback manager reports the progress', files: MAIN, needle: /,"reportPlaybackProgress"[,)]/ },
    { what: 'ApiClient.reportPlaybackStart', files: ANY, needle: 'key:"reportPlaybackStart"' },
    { what: 'ApiClient.reportPlaybackProgress', files: ANY, needle: 'key:"reportPlaybackProgress"' },
    { what: 'ApiClient.getSessions', files: ANY, needle: 'key:"getSessions"' },

    // Known jellyfin-web limit: no audio track switch on Tizen 8+, so any audio but the first is remuxed
    { what: 'secondary audio limit (IsSecondaryAudio): check the audio support on Tizen 8+ when it goes', files: MAIN, needle: 'IsSecondaryAudio' }
];

/** Version of jellyfin-web in the main bundle, as it gives it to getDeviceProfile */
