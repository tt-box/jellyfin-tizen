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
    // NativeShell: the calls of jellyfin-web to the entry points (src/shell.ts), not their bare names
    ...['AppHost.init()', 'AppHost.supports(', 'AppHost.getDefaultLayout()', 'AppHost.exit()', 'AppHost.deviceName()', 'enableFullscreen()', 'getPlugins()'].map((call) => ({
        what: 'NativeShell entry point ' + call.replace(/\(\)?$/, ''), files: MAIN, needle: 'window.NativeShell.' + call
    })),
    { what: 'NativeShell.openUrl gets the URL and the target', files: MAIN, needle: /window\.NativeShell\.openUrl\(\w+,\w+\)/ },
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

    // Tizen entry of the Settings menu (src/settings.ts)
    { what: 'route mypreferencesmenu is the React page user/settings', files: MAIN, needle: '{path:"mypreferencesmenu",page:"user/settings"}' },
    { what: 'the Settings page element has the id myPreferencesMenuPage', files: 'user-settings.*.js', needle: 'id:"myPreferencesMenuPage"' },
    { what: 'the preferences of the user are the first .verticalSection of the Settings page', files: 'user-settings.*.js', needle: /^(?:(?!className:"[^"]*verticalSection)[\s\S])*className:"verticalSection verticalSection-extrabottompadding",children:\[[^\]]*?className:"lnkUserProfile listItem-border"/ },
    { what: 'the Settings entries are LinkButtons with the class listItem-border', files: 'user-settings.*.js', needle: 'className:"lnkDisplayPreferences listItem-border",style:{display:"block",margin:0,padding:0}' },
    { what: 'a Settings entry: .listItem, a material icon .listItemIcon.listItemIcon-transparent, .listItemBody .listItemBodyText', files: 'user-settings.*.js', needle: /className:"listItem",children:\[\(0,\w+\.jsx\)\("span",\{className:"material-icons listItemIcon listItemIcon-transparent tv","aria-hidden":"true"\}\),\(0,\w+\.jsx\)\("div",\{className:"listItemBody",children:\(0,\w+\.jsx\)\("div",\{className:"listItemBodyText"/ },
    { what: 'a LinkButton is an a.emby-button, show-focus on TV', files: MAIN, needle: /\("emby-button",\w+,\{"show-focus":\w+\.\w+\.tv\}\);return\(0,\w+\.jsx\)\("a"/ },
    { what: 'the Page component dispatches a bubbling viewshow on the page element', files: MAIN, needle: /\{bubbles:!0,cancelable:!1,detail:\{isRestored:!1,options:\{[^}]*\}\}\};[^;]*dispatchEvent\(new CustomEvent\("viewshow",\w+\)\)/ },
    { what: 'the focus manager moves to links (A)', files: MAIN, needle: '"TEXTAREA","SELECT","BUTTON","A"]' },
    { what: 'emby-checkbox markup: .checkboxLabel then .checkboxOutline with the checked and unchecked icons', files: MAIN, needle: '\'<span class="material-icons checkboxIcon checkboxIcon-checked \'' },
    { what: 'the keyboard navigation listens to keydown on the window (bubble phase), the dialog keys are stopped before', files: MAIN, needle: /window\.addEventListener\("keydown",\(?function\(\w\)\{if\(!\w\.defaultPrevented/ },

    // Known jellyfin-web limit: no audio track switch on Tizen 8+, so any audio but the first is remuxed
    { what: 'secondary audio limit (IsSecondaryAudio): check the audio support on Tizen 8+ when it goes', files: MAIN, needle: 'IsSecondaryAudio' }
];

/** Version of jellyfin-web in the main bundle, as it gives it to getDeviceProfile */
