/**
 * Mutants of the built adapter for npm run test:mutation (scripts/mutation.ts): each one is a
 * targeted change of www/tizen.js that the adapter tests (test/adapter/) must detect. They pin the
 * behaviours that are easy to break without a failing test: a surviving mutant is a missing test.
 *
 * One per line: the part (src/<part>.ts in www/tizen.js), the code to find there (exactly once, in
 * the output of tsc), its replacement, and why a test must see it. test/scripts/mutation.test.ts
 * checks that every needle is still in www/tizen.js: when src/ changes, update the needle.
 */
export interface Mutant {
    part: string;
    find: string;
    replace: string;
    why: string;
}

export const MUTANTS: readonly Mutant[] = [
    // Screen saver (src/screensaver.ts)
    { part: 'screensaver', find: "'ended', 'emptied', 'error']", replace: "'ended', 'error']", why: 'a source emptied (Stop) turns the screen saver back on at once' },
    { part: 'screensaver', find: "'emptied', 'error']", replace: "'emptied']", why: 'a media error turns the screen saver back on at once' },
    { part: 'screensaver', find: '    if (screenSaverRetry)\n        return;\n', replace: '', why: 'one retry timer at a time, whatever the events meanwhile' },
    { part: 'screensaver', find: 'const SCREEN_SAVER_CALL_TIMEOUT = 10000;', replace: 'const SCREEN_SAVER_CALL_TIMEOUT = 20000;', why: 'a call without answer is given up after 10 s' },
    { part: 'screensaver', find: '        if (settled)\n            return false;\n', replace: '', why: 'a late answer, after the guard, changes nothing' },

    // Playback reports (src/background.ts)
    { part: 'background', find: '        reportCheck = 0;\n        // Paused', replace: '        // Paused', why: 'a playback paused at the check is checked again from its next playing' },
    { part: 'background', find: 'if (!api || trackedClients.has(api))', replace: 'if (!api)', why: 'the reports are hooked once per API client' },
    { part: 'background', find: 'if (src !== undefined && src !== media.currentSrc)\n            resetPlaybackReports();\n', replace: '', why: 'a new source in the same media is a new playback, warned again' },
    { part: 'background', find: "    document.addEventListener('emptied', onPlaybackEnd, true);\n", replace: '', why: 'a source emptied ends the playback: the next one is warned again' },
    { part: 'background', find: "    document.addEventListener('ended', onPlaybackEnd, true);\n", replace: '', why: 'an ended playback cancels its report check' },
    { part: 'background', find: '    reportWarned = false;\n}', replace: '}', why: 'each playback without reports is warned' },

    // Restart after a long background (src/background.ts)
    { part: 'background', find: 'media.duration === Infinity', replace: '!isFinite(media.duration)', why: 'a NaN duration (not known yet) is not live TV' },
    { part: 'background', find: "            document.removeEventListener('loadstart', onLoad, true);\n", replace: '', why: 'the wait for the new source removes its listener' },
    { part: 'background', find: '            if (target.currentSrc !== src)\n                done(true);', replace: '            done(true);', why: 'the same source reloaded is not the new playback' },
    { part: 'background', find: '            if (target !== media && target.localName !== media.localName)\n                return;\n', replace: '', why: 'a theme song (audio) is not the new playback of a video' },
    { part: 'background', find: 'const RESTART_CHECK_DELAY = 8000;', replace: 'const RESTART_CHECK_DELAY = 9000;', why: 'an undelivered command is sent again after 8 s' },
    { part: 'background', find: 'const RESTART_RETRY_DELAY = 2500;', replace: 'const RESTART_RETRY_DELAY = 3000;', why: 'a failed attempt is retried after 2.5 s' },
    { part: 'background', find: ' || eventPlaying.has(media))', replace: ')', why: 'a pause of Tizen whose event is not delivered yet at the hide is resumed' },
    { part: 'background', find: '        eventPlaying.add(media);\n', replace: '', why: 'a pause of Tizen whose event is not delivered yet at the hide is resumed' },
    { part: 'background', find: '() => document.hidden || !media.isConnected || media.currentSrc !== src', replace: '() => !media.isConnected || media.currentSrc !== src', why: 'the app hidden again during the retries gives up' },
    { part: 'background', find: '() => document.hidden || !media.isConnected || media.currentSrc !== src', replace: '() => document.hidden || media.currentSrc !== src', why: 'the player removed during the retries gives up' },
    { part: 'background', find: '() => document.hidden || !media.isConnected || media.currentSrc !== src', replace: '() => document.hidden || !media.isConnected', why: 'another source played during the retries gives up' },
    { part: 'background', find: '            if (abandoned())\n                return false;\n            const loaded', replace: '            const loaded', why: 'the app hidden while the session is fetched: the command is not sent' },

    // Volume commands of the remote control apps (src/volume.ts)
    { part: 'volume', find: 'Math.min(100, Math.max(0, volume))', replace: 'Math.min(100, volume)', why: 'a volume below 0 sets 0' },
    { part: 'volume', find: 'Math.min(100, Math.max(0, volume))', replace: 'Math.max(0, volume)', why: 'a volume above 100 sets 100' },
    { part: 'volume', find: 'return Math.round(', replace: 'return Math.floor(', why: 'a decimal volume is rounded' },
    { part: 'volume', find: "typeof value === 'string' && value.trim() ? Number(value)", replace: "typeof value === 'string' ? Number(value)", why: 'an empty volume is not 0' },
    { part: 'volume', find: '    if (!Number.isFinite(volume))\n        return undefined;\n', replace: '', why: 'an infinite volume is not a volume' },
    { part: 'volume', find: "name === 'ToggleMute' ? !audio.isMute()", replace: "name === 'ToggleMute' ? true", why: 'ToggleMute toggles the mute of the TV' },
    { part: 'volume', find: "message.MessageType !== 'GeneralCommand' || ", replace: '', why: 'only GeneralCommand messages are commands' },
    { part: 'volume', find: 'if (id && appliedIds.includes(id))', replace: 'if (false)', why: 'a command on both sockets of the session is applied once' },
    { part: 'volume', find: '            event.stopImmediatePropagation();\n            return;', replace: '            return;', why: 'the copy of an applied command does not reach jellyfin-web either' },
    { part: 'volume', find: '        event.stopImmediatePropagation();\n        if (id) {', replace: '        if (id) {', why: 'an applied command does not reach jellyfin-web' },
    { part: 'volume', find: '        if (!applyVolumeCommand(name, args))\n            return;\n', replace: '        applyVolumeCommand(name, args);\n', why: 'a command the TV could not apply goes to jellyfin-web' },
    { part: 'volume', find: 'if (appliedIds.length > APPLIED_IDS_KEPT)', replace: 'if (appliedIds.length >= APPLIED_IDS_KEPT)', why: 'the ids of the last 20 applied commands are kept' },
    { part: 'volume', find: '/\\/socket$/i', replace: '/socket$/i', why: 'a socket whose path only ends with "socket" (/websocket) is not the server one' },
    { part: 'volume', find: '/\\/socket$/i', replace: '/\\/socket/i', why: 'a path that goes on after /socket is not the server socket' },
    { part: 'volume', find: '/\\/socket$/i', replace: '/\\/socket$/', why: 'the socket path of the server is in any case' },
    { part: 'volume', find: '    info.IsMuted = volume.IsMuted;\n', replace: '', why: 'the reports carry the mute of the TV' },
    { part: 'volume', find: "    if (!withAudioControl('install', (audio) => audio))\n        return;\n", replace: '', why: 'without the TV audio API, WebSocket is left as it is' },
    { part: 'background', find: '            reportTvVolume(info);\n', replace: '', why: 'the reports carry the volume of the TV' },

    // Tizen settings (src/settings.ts), and their effects
    { part: 'settings', find: "    if (page.querySelector('.' + SETTINGS_ENTRY_CLASS))\n        return;\n", replace: '', why: 'the Settings page shown again keeps one Tizen entry' },
    { part: 'settings', find: " || page.id !== PREFERENCES_PAGE_ID)", replace: ')', why: 'the Tizen entry is added to the Settings page only' },
    { part: 'settings', find: "if (!section?.querySelector('a.listItem-border'))", replace: 'if (!section)', why: 'a Settings page without its native entries gets no Tizen entry' },
    { part: 'settings', find: '        click.preventDefault();\n', replace: '', why: 'the # link of the Tizen entry is not followed' },
    { part: 'settings', find: "    if (value === 'false')\n        return false;\n", replace: '', why: 'a setting turned off stays off' },
    { part: 'settings', find: "    if (value === 'true')\n        return true;\n", replace: '', why: 'a setting turned on stays on' },
    { part: 'settings', find: 'return setting.defaultValue;', replace: 'return false;', why: 'the restart and the Back hide are on by default' },
    { part: 'settings', find: "        DEBUG = value;\n", replace: '', why: 'the debug logs change at once, without a restart' },
    { part: 'settings', find: "return /^fr/i.test(lang) ? 'fr' : 'en';", replace: "return /^fr-/i.test(lang) ? 'fr' : 'en';", why: 'any French (fr, fr-FR) gives the French labels' },
    { part: 'settings', find: "document.documentElement.getAttribute('lang') || navigator.language || ''", replace: "navigator.language || ''", why: 'the language of jellyfin-web comes before the one of the TV' },
    { part: 'settings', find: '    if (settingsDialog)\n        return;\n    const lang', replace: '    const lang', why: 'one dialog at a time' },
    { part: 'settings', find: '    e.stopImmediatePropagation();\n    const items', replace: '    const items', why: 'no key of the open dialog goes to jellyfin-web' },
    { part: 'settings', find: '    e.preventDefault();\n    e.stopImmediatePropagation();\n    const items', replace: '    e.stopImmediatePropagation();\n    const items', why: 'the keys of the open dialog have no default action' },
    { part: 'settings', find: 'items[Math.max(index - 1, 0)]', replace: 'items[index - 1]', why: 'Up with the focus outside the dialog goes to its first option' },
    { part: 'settings', find: 'key === KEY_BACK || key === KEY_ESCAPE', replace: 'key === KEY_ESCAPE', why: 'Back closes the dialog' },
    { part: 'settings', find: 'key === KEY_BACK || key === KEY_ESCAPE', replace: 'key === KEY_BACK', why: 'Escape closes the dialog' },
    { part: 'settings', find: '        else if (focused) {\n            closeSettingsDialog();', replace: '        else if (focused) {', why: 'Enter on Close closes the dialog' },
    { part: 'settings', find: '    dialog.opener.focus();\n', replace: '', why: 'the focus goes back to the Tizen entry when the dialog closes' },
    { part: 'settings', find: '    dialog.container.remove();\n', replace: '', why: 'the dialog goes when it closes' },
    { part: 'settings', find: '    element.showModal();\n', replace: '', why: 'the dialog opens as a native modal' },
    { part: 'settings', find: '        cancel.preventDefault();\n', replace: '', why: 'a close request of the browser goes through closeSettingsDialog' },
    { part: 'settings', find: '    if (document.getElementById(SETTINGS_STYLE_ID))\n        return;\n', replace: '', why: 'one stylesheet for the settings' },
    { part: 'settings', find: "input.addEventListener('change', () => writeSetting(name, input.checked));", replace: '', why: 'a pointer click on a checkbox is stored' },
    { part: 'settings', find: 'choice.values.some(([known]) => known === value) ? value : choice.defaultValue', replace: '(value ?? choice.defaultValue)', why: 'an unknown stored value of a selector is its default' },
    { part: 'settings', find: 'return readStorage(key) ?? settingValues.get(key) ?? null;', replace: 'return readStorage(key);', why: 'a change that localStorage cannot write applies until the restart' },
    { part: 'settings', find: 'values[(index + step + values.length) % values.length]', replace: 'values[(index + step) % values.length]', why: 'Left on the first value of a selector goes to the last one' },
    { part: 'settings', find: 'key === KEY_RIGHT ? 1 : -1', replace: '1', why: 'Left goes back through the values of a selector' },
    { part: 'settings', find: 'else if (choice) {\n            cycleChoice(choice, 1, dialog.lang);', replace: 'else if (choice) {', why: 'Enter changes a selector, it does not close the dialog' },
    { part: 'settings', find: "button.addEventListener('click', () => cycleChoice(button, 1, lang));", replace: '', why: 'a pointer click changes a selector' },
    { part: 'settings', find: "    item.scrollIntoView({ block: 'nearest' });\n", replace: '', why: 'the focused option of the dialog is scrolled into view' },
    { part: 'settings', find: '    if (name === \'blockScreenSaver\')\n        refreshScreenSaver();\n', replace: '', why: 'the screen saver block changed during a playback applies at once' },
    { part: 'settings', find: 'return read() || NOT_AVAILABLE;', replace: 'return read() ?? NOT_AVAILABLE;', why: 'an About value the TV cannot give is a dash' },
    { part: 'settings', find: 'escapeHtml(value)', replace: 'value', why: 'the About values of the TV are text, not markup' },
    { part: 'settings', find: "AppInfo.appVersion === '0.0.0' ? undefined : AppInfo.appVersion", replace: 'AppInfo.appVersion', why: 'the placeholder app version is not shown as a version' },
    { part: 'keys', find: 'return setting ? readChoice(setting) : undefined;', replace: 'return setting ? CHOICES[setting].defaultValue : undefined;', why: 'the colour keys follow the Tizen settings' },
    { part: 'keys', find: " && action !== 'search' && (", replace: ' && (', why: 'the search of a colour key works on every page' },
    { part: 'keys', find: "e.keyCode !== KEY_PAUSE && action !== 'search' && (", replace: "action !== 'search' && (", why: 'Pause works on every page' },
    { part: 'keys', find: "    if (keyCode === KEY_CAPTION)\n        return 'subtitles';\n", replace: '', why: 'CC stays the subtitles' },
    { part: 'keys', find: "    if (keyCode === KEY_MTS)\n        return 'audio';\n", replace: '', why: 'MTS stays the audio track' },
    { part: 'background', find: 'now - hiddenAt >= getRestartDelay()', replace: 'now - hiddenAt >= 60000', why: 'the restart delay of the Tizen settings is used' },
    { part: 'screensaver', find: 'const enabled = !blocking || !isPlaying();', replace: 'const enabled = !isPlaying();', why: 'the screen saver is not blocked when turned off in the Tizen settings' },
    { part: 'screensaver', find: 'if (!blocking && screenSaverEnabled) {', replace: 'if (false) {', why: 'a scheduled retry is cancelled when the block is turned off' },
    { part: 'links', find: "if (readChoice('externalLinks') === 'ignore') {", replace: 'if (false) {', why: 'external links ignored in the Tizen settings do not open' },
    { part: 'shell', find: "if (readSetting('disableHevc'))", replace: 'if (true)', why: 'HEVC is kept by default' },
    { part: 'profile', find: '        if (!directPlay.VideoCodec)\n            return true;\n', replace: '', why: 'HEVC disabled: a direct play profile without codec list is kept' },
    { part: 'profile', find: "removeFromList(transcoding.VideoCodec, HEVC_CODECS) || 'h264'", replace: 'removeFromList(transcoding.VideoCodec, HEVC_CODECS)', why: 'HEVC disabled: a transcoding left without video codec gets H.264' },
    { part: 'profile', find: "(codecProfile.Codec ?? '').toLowerCase()", replace: "(codecProfile.Codec ?? '')", why: 'HEVC disabled: its codec profiles go whatever their case' },
    { part: 'profile', find: 'return !!directPlay.VideoCodec;', replace: 'return true;', why: 'HEVC disabled: a direct play profile left without codec goes' },
    { part: 'profile', find: '    if (isVideoLimitedTo1080p())\n        return Math.min(width, FULL_HD_WIDTH);\n', replace: '', why: 'the 1080p limit caps the widest video of the profile' },
    { part: 'display', find: 'Math.min(systeminfo.resolutionWidth, FULL_HD_WIDTH)', replace: 'FULL_HD_WIDTH', why: 'the 1080p limit does not raise a smaller screen' },
    { part: 'display', find: 'limited ? Math.min(systeminfo.resolutionHeight, FULL_HD_HEIGHT) : ', replace: '', why: 'the 1080p limit caps the screen height too' },
    { part: 'main', find: "    ['settings', installSettings],\n    ['keys', installKeys],", replace: "    ['keys', installKeys],\n    ['settings', installSettings],", why: 'the keys of the dialog are not seen by src/keys.ts (a Back that closes it is not a Back to exit)' },
    { part: 'background', find: " && readSetting('restartAfterBackground')", replace: '', why: 'the restart turned off in the Tizen settings sends no PlayNow' },
    { part: 'shell', find: "readSetting('backHidesApp') && ", replace: '', why: 'Back hide turned off in the Tizen settings quits' },
    { part: 'core', find: "DEBUG = readSetting('debug');", replace: "DEBUG = false;", why: 'the stored debug logs are on at the start' },

    // Display (src/display.ts)
    { part: 'display', find: 'panelScale ??=', replace: 'panelScale =', why: 'the panel is read once from the product info' },

    // Audit fixes (background, settings)
    { part: 'background', find: 'url.origin === base.origin && ', replace: '', why: 'a stream on another port of the same host is from another server' },
    { part: 'background', find: '.toLowerCase() + \'/\';', replace: '.toLowerCase();', why: 'a neighbour base path (/jellyfin2) is another server' },
    { part: 'background', find: 'new Error(\'Restart failed\', { cause: lastError })', replace: 'new Error(\'Restart failed\')', why: 'a restart given up keeps its last error as the cause' },
    { part: 'settings', find: '        if (index <= 1)\n            dialog.element.scrollTop = 0;\n', replace: '', why: 'Up on the first option shows the title again' },
    { part: 'settings', find: 'if (index <= 1)', replace: 'if (index <= 0)', why: 'Up to the first option shows the title again' },
    { part: 'settings', find: '    if (status)\n        status.textContent', replace: '    if (false)\n        status.textContent', why: 'the new value of a selector is announced' },
    { part: 'settings', find: ' aria-describedby="${descriptionId(name)}">', replace: '>', why: 'a checkbox is described by its description' },
    // Tizen 10 features (volume, network, keys, display, captions, settings)
    { part: 'volume', find: 'const VOLUME_REPORT_DELAY = 300;', replace: 'const VOLUME_REPORT_DELAY = 400;', why: 'a TV volume change is reported 300 ms after the last one' },
    { part: 'volume', find: '    clearTimeout(volumeReportTimer);\n', replace: '', why: 'quick TV volume changes are reported once' },
    { part: 'volume', find: '            if (!media.paused)\n                media.dispatchEvent', replace: '            media.dispatchEvent', why: 'only the playing medias report the TV volume' },
    { part: 'network', find: 'const NETWORK_WAIT = 30000;', replace: 'const NETWORK_WAIT = 60000;', why: 'the restart waits 30 s at most for the network' },
    { part: 'network', find: "    window.addEventListener('online', check);\n", replace: '', why: 'the online event of the browser ends the wait without the network API' },
    { part: 'network', find: '                    network?.removeNetworkStateChangeListener(id);', replace: '                    void id;', why: 'the wait for the network removes its listener' },
    { part: 'network', find: '            resolve(isNetworkUp());', replace: '            resolve(true);', why: 'a network still down after the wait fails the attempt' },
    { part: 'network', find: '            if (isNetworkUp())\n                done();', replace: '            done();', why: 'a network state still down keeps waiting' },
    { part: 'network', find: "frequency >= 5900 ? '6 GHz'", replace: "frequency >= 6000 ? '6 GHz'", why: 'Wi-Fi 6E channels from 5925 MHz are 6 GHz' },
    { part: 'keys', find: 'return Keys.filter((key) => names.has(key));', replace: 'return Keys;', why: 'only the keys the remote has are registered' },
    { part: 'keys', find: "    if (keyCode === KEY_SEARCH)\n        return 'search';\n", replace: '', why: 'the Search key opens the search' },
    { part: 'keys', find: "    if (keyCode === KEY_TOOLS)\n        return 'settings';\n", replace: '', why: 'Tools opens the playback settings' },
    { part: 'display', find: '    applyDisplayInfo(cached);\n', replace: '', why: 'the cached display info gives the screen at once' },
    { part: 'display', find: 'Number.isFinite(cached.resolutionWidth) && ', replace: '', why: 'a cached width that is not a number is ignored' },
    { part: 'captions', find: "    if (!readSetting('tvCaptions'))\n        return;\n", replace: '', why: 'the captions of the TV are off by default' },
    { part: 'captions', find: '{ ...current, ...appearance }', replace: 'appearance', why: 'the other subtitle settings of the user are kept' },
    { part: 'captions', find: "    document.addEventListener('loadstart', applyTvCaptions, true);\n", replace: '', why: 'the captions of the TV are applied again at each playback' },
    { part: 'captions', find: "opacity === 0 ? 'transparent' : ", replace: '', why: 'a transparent background is transparent' },
    { part: 'captions', find: "if (size !== undefined)", replace: "if (size)", why: 'the standard size of the TV is the default size of jellyfin-web' },
    { part: 'settings', find: "(types.some(plays) ? ' ✓'", replace: "(true ? ' ✓'", why: 'a codec the TV cannot play is shown as such' },
    { part: 'settings', find: "!!video.canPlayType(type).replace(/no/, '')", replace: '!!video.canPlayType(type)', why: 'About: a canPlayType "no" is a codec the TV cannot play' },
    { part: 'settings', find: 'HEVC_LEVELS.find(', replace: 'HEVC_LEVELS.findLast(', why: 'About: the highest HEVC level the TV plays is shown' },
    { part: 'settings', find: '(hevcLevel / 30).toFixed(1)', replace: 'hevcLevel', why: 'About: the HEVC level is shown as 6.1, not its code' },
    { part: 'profile', find: "transcoding.AudioCodec = removeFromList(transcoding.AudioCodec, removed) || 'aac';", replace: 'transcoding.AudioCodec = removeFromList(transcoding.AudioCodec, removed);', why: 'a transcoding left without audio codec gets AAC' },
    { part: 'profile', find: "!types.some((type) => video.canPlayType(type).replace(/no/, ''))", replace: '!types.some((type) => video.canPlayType(type))', why: 'a canPlayType "no" is not supported' },
    { part: 'profile', find: 'return !!directPlay.AudioCodec;\n    });\n    for', replace: 'return true;\n    });\n    for', why: 'a direct play profile left without audio codec goes' },
    { part: 'settings', find: 'key === KEY_ENTER || key === KEY_SPACE', replace: 'key === KEY_ENTER', why: 'OK of the remote in the dialog comes as Space on Tizen' },
];
