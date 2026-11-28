(() => {
    // Loaded once: a second copy would handle every key and visibility change twice
    if (window.NativeShell) {
        console.warn('Tizen adapter already loaded');
        return;
    }

    // Verbose logs of the NativeShell calls: localStorage.setItem('tizenDebug', 'true') and restart
    const DEBUG = localStorage.getItem('tizenDebug') === 'true';

    function debugLog(...args: unknown[]): void {
        if (DEBUG) console.log(...args);
    }

    console.log('Tizen adapter');

    // Tizen platform version, from the user agent ("... Tizen 10.0) ...")
    const TIZEN_VERSION = parseFloat(/Tizen (\d+(?:\.\d+)?)/.exec(navigator.userAgent)?.[1] ?? '0');

    type ProfileBuilder = (options: ProfileOptions) => DeviceProfile;

    type ProductInfo = NonNullable<NonNullable<typeof webapis>['productinfo']>;

    function getProductInfo<T>(read: (productinfo: ProductInfo) => T | undefined): T | undefined {
        try {
            const productinfo = typeof webapis !== 'undefined' ? webapis?.productinfo : undefined;
            return productinfo ? read(productinfo) : undefined;
        } catch (error) {
            console.warn('productinfo is not available', error);
            return undefined;
        }
    }

    // ---------------------------------------------------------------------------------------------
    // Device identity

    const DEVICE_ID_KEY = '_deviceId2'; // same key as jellyfin-web

    function getDeviceName(): string {
        const model = getProductInfo((productinfo) => productinfo.getRealModel?.() || productinfo.getModel?.());
        return model ? `Samsung ${model}` : 'Samsung Smart TV';
    }

    function randomId(): string {
        return Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');
    }

    // Not reversible: the hardware DUID never leaves the TV, but a reinstall stays the same device
    async function hashDuid(duid: string): Promise<string> {
        const data = new TextEncoder().encode(`jellyfin-tizen|${duid}`);
        const digest = await crypto.subtle.digest('SHA-256', data);
        return Array.from(new Uint8Array(digest).slice(0, 16), (b) => b.toString(16).padStart(2, '0')).join('');
    }

    // Kept once generated, so that existing server sessions stay the same device
    async function getDeviceId(): Promise<string> {
        const duid = getProductInfo((productinfo) => productinfo.getDuid?.());
        let deviceId = localStorage.getItem(DEVICE_ID_KEY);

        // Ids created by 4d43276 were the base64 DUID: replace them by the hash
        if (deviceId && duid && deviceId === btoa(`tizen|${duid}`).replace(/=/g, '1')) {
            deviceId = null;
        }

        if (!deviceId) {
            try {
                deviceId = duid && crypto.subtle ? await hashDuid(duid) : randomId();
            } catch (error) {
                console.warn('Cannot hash the DUID', error);
                deviceId = randomId();
            }
            localStorage.setItem(DEVICE_ID_KEY, deviceId);
        }

        return deviceId;
    }

    const AppInfo: AppInfo = {
        deviceId: localStorage.getItem(DEVICE_ID_KEY) ?? '',
        deviceName: getDeviceName(),
        appName: 'Jellyfin for Tizen',
        appVersion: tizen.application.getCurrentApplication().appInfo.version
    };

    // List of supported features (values of jellyfin-web AppFeature)
    const SupportedFeatures: AppFeature[] = [
        'exit',
        'exitmenu',
        'externallinks',
        'htmlaudioautoplay',
        'htmlvideoautoplay',
        'physicalvolumecontrol',
        'displaylanguage',
        'screensaver',
        'multiserver',
        'subtitleappearancesettings',
        'subtitleburnsettings'
    ];

    // ---------------------------------------------------------------------------------------------
    // Display

    // Wait at most this long for the display info at startup, so that it never hangs
    const SYSTEM_INFO_TIMEOUT = 2000;

    let systeminfo: TizenDisplayInfo | undefined;
    let systeminfoPromise: Promise<TizenDisplayInfo | undefined> | undefined;
    let panelScale: number | undefined;

    // The panel never changes: read it once
    function getPanelScale(): number {
        panelScale ??= getProductInfo((productinfo) => productinfo.is8KPanelSupported?.()) ? 4
            : getProductInfo((productinfo) => productinfo.isUdPanelSupported?.()) ? 2
                : 1;
        return panelScale;
    }

    function applyDisplayInfo(result: TizenDisplayInfo): void {
        // DISPLAY gives the UI resolution (1920x1080): scale it to the panel resolution,
        // unless it is already a UHD one
        const scale = result.resolutionWidth >= 3840 ? 1 : getPanelScale();
        console.log(`Display ${result.resolutionWidth}x${result.resolutionHeight}, panel scale ${scale}`);

        systeminfo = {
            ...result,
            resolutionWidth: Math.floor(result.resolutionWidth * scale),
            resolutionHeight: Math.floor(result.resolutionHeight * scale)
        };
    }

    function getSystemInfo(): Promise<TizenDisplayInfo | undefined> {
        systeminfoPromise ??= new Promise((resolve) => {
            const timer = setTimeout(() => {
                console.warn('DISPLAY info timed out');
                resolve(systeminfo);
            }, SYSTEM_INFO_TIMEOUT);

            const done = (): void => {
                clearTimeout(timer);
                resolve(systeminfo);
            };

            try {
                // A late answer is still applied: it only misses the startup
                tizen.systeminfo.getPropertyValue('DISPLAY', (result) => {
                    applyDisplayInfo(result);
                    done();
                }, (error) => {
                    console.error('DISPLAY info failed', error);
                    done();
                });
            } catch (error) {
                console.error('DISPLAY info failed', error);
                done();
            }
        });

        return systeminfoPromise;
    }

    // ---------------------------------------------------------------------------------------------
    // Playback profile

    // Render PGS/VobSub on the TV (libbitsub) instead of burning them in on the server, which
    // transcodes the whole video. Only a default: the subtitle settings can still turn it off.
    if (localStorage.getItem('subtitlerenderpgs') === null) {
        localStorage.setItem('subtitlerenderpgs', 'true');
    }

    // Prefer fMP4-HLS for transcoding (keeps AV1/HEVC in copy), as a per user default:
    // Settings > Playback > "Prefer fMP4-HLS Media Container" can still turn it off
    function preferFmp4Hls(): void {
        try {
            const credentials = JSON.parse(localStorage.getItem('jellyfin_credentials') ?? '{}') as { Servers?: { UserId?: string }[] };

            for (const server of credentials.Servers ?? []) {
                const key = `${server.UserId}-preferFmp4HlsContainer`;
                if (server.UserId && localStorage.getItem(key) === null) {
                    localStorage.setItem(key, 'true');
                }
            }
        } catch (error) {
            console.warn('Cannot read the credentials', error);
        }
    }

    // Widest video the TV can direct play: the panel resolution (DCI 4K included on a UHD panel)
    function getMaxVideoWidth(): number | undefined {
        const width = systeminfo?.resolutionWidth ?? 1920 * getPanelScale();
        if (width >= 7680) return undefined; // 8K panel: no limit
        return width >= 3840 ? 4096 : width;
    }

    // HEVC Main10 is decoded by UHD Samsung TVs, but canPlayType does not always report it:
    // without it, 10-bit/HDR HEVC would be transcoded for nothing
    function fixHevcProfile(profile: DeviceProfile): void {
        if (getPanelScale() < 2) return;

        const video = document.createElement('video');
        if (video.canPlayType('video/mp4; codecs="hvc1.2.4.L153"').replace(/no/, '')) return;

        for (const codecProfile of profile.CodecProfiles ?? []) {
            if (codecProfile.Type !== 'Video' || codecProfile.Codec !== 'hevc') continue;

            for (const condition of codecProfile.Conditions ?? []) {
                if (condition.Property === 'VideoProfile' && !condition.Value.includes('main 10')) {
                    console.log('Forcing HEVC Main10 support');
                    condition.Value = 'main|main 10';
                }

                // Only raise it: never lower a level the TV reports
                if (condition.Property === 'VideoLevel' && Number(condition.Value) < 153) {
                    condition.Value = '153';
                }
            }
        }
    }

    function splitList(list: string | undefined): string[] {
        return (list ?? '').split(',').map((item) => item.trim().toLowerCase()).filter(Boolean);
    }

    function removeFromList(list: string | undefined, removed: string[]): string {
        return splitList(list).filter((item) => !removed.includes(item)).join(',');
    }

    // 2025 and later TVs (Tizen 9+) no longer decode WMV, VC-1 and WMA (Samsung media specifications),
    // but jellyfin-web still declares them for every Tizen TV: they would fail in direct play
    const DROPPED_VIDEO_CODECS = ['vc1', 'wmv1', 'wmv2', 'wmv3'];
    const DROPPED_AUDIO_CODECS = ['wma', 'wmav1', 'wmav2', 'wmapro', 'wmalossless'];
    const DROPPED_CONTAINERS = ['asf', 'wmv', 'wma'];

    function removeWindowsMedia(profile: DeviceProfile): void {
        if (TIZEN_VERSION < 9) return;

        profile.DirectPlayProfiles = (profile.DirectPlayProfiles ?? []).filter((directPlay) => {
            const containers = splitList(directPlay.Container).filter((container) => !DROPPED_CONTAINERS.includes(container));
            // An empty container list would mean "any container": drop the profile instead
            if (!containers.length) return false;
            directPlay.Container = containers.join(',');

            if (directPlay.VideoCodec) {
                directPlay.VideoCodec = removeFromList(directPlay.VideoCodec, DROPPED_VIDEO_CODECS);
                if (!directPlay.VideoCodec) return false;
            }

            if (directPlay.AudioCodec) {
                directPlay.AudioCodec = removeFromList(directPlay.AudioCodec, DROPPED_AUDIO_CODECS);
                if (!directPlay.AudioCodec) return false;
            }

            return true;
        });
    }

    // HLS goes through the Samsung player, which is not known to play Opus in HLS segments:
    // let the server encode the audio to AAC/AC3 instead
    function removeOpusFromHls(profile: DeviceProfile): void {
        for (const directPlay of profile.DirectPlayProfiles ?? []) {
            if (directPlay.Container === 'hls' && directPlay.AudioCodec) {
                directPlay.AudioCodec = removeFromList(directPlay.AudioCodec, ['opus']);
            }
        }

        for (const transcoding of profile.TranscodingProfiles ?? []) {
            if (transcoding.Protocol === 'hls' && transcoding.Type === 'Video' && transcoding.AudioCodec) {
                transcoding.AudioCodec = removeFromList(transcoding.AudioCodec, ['opus']);
            }
        }

        // A direct play HLS profile left without audio codec would accept any audio
        profile.DirectPlayProfiles = profile.DirectPlayProfiles?.filter((directPlay) => directPlay.Container !== 'hls' || !!directPlay.AudioCodec);
    }

    // ---------------------------------------------------------------------------------------------
    // External links

    function openUrl(url: string): void {
        let parsed: URL;

        try {
            parsed = new URL(url, location.href);
        } catch {
            console.warn('openUrl: invalid URL');
            return;
        }

        // Only web pages: file:, tizen:, data: or app schemes may come from server metadata
        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
            console.warn('openUrl: scheme refused', parsed.protocol);
            return;
        }

        try {
            const appControl = new tizen.ApplicationControl('http://tizen.org/appcontrol/operation/view', parsed.href);
            tizen.application.launchAppControl(appControl, null, undefined, (error) => {
                console.error('openUrl failed', error);
            });
        } catch (error) {
            console.error('openUrl failed', error);
        }
    }

    // Links that jellyfin-web does not handle itself (e.g. in an overview) must open in the
    // browser instead of navigating the app window away
    window.addEventListener('click', (e) => {
        if (e.defaultPrevented) return;

        const anchor = (e.target as Element | null)?.closest?.('a[href]');
        if (!(anchor instanceof HTMLAnchorElement)) return;

        let url: URL;
        try {
            url = new URL(anchor.href, location.href);
        } catch {
            return;
        }
        if (url.origin !== location.origin && /^https?:$/.test(url.protocol)) {
            e.preventDefault();
            openUrl(url.href);
        }
    });

    // A Back key this recent made jellyfin-web exit from its home screen (see AppHost.exit and the
    // keydown handler)
    const BACK_EXIT_WINDOW = 1000;
    let lastBackAt = 0;

    // ---------------------------------------------------------------------------------------------
    // NativeShell

    window.NativeShell = {
        AppHost: {
            init() {
                debugLog('AppHost.init', { deviceName: AppInfo.deviceName, appVersion: AppInfo.appVersion });
                return Promise.all([getSystemInfo(), getDeviceId()]).then(([, deviceId]) => {
                    AppInfo.deviceId = deviceId;
                    return AppInfo;
                });
            },

            appName() {
                debugLog('AppHost.appName', AppInfo.appName);
                return AppInfo.appName;
            },

            appVersion() {
                debugLog('AppHost.appVersion', AppInfo.appVersion);
                return AppInfo.appVersion;
            },

            deviceId() {
                debugLog('AppHost.deviceId');
                return AppInfo.deviceId;
            },

            deviceName() {
                debugLog('AppHost.deviceName', AppInfo.deviceName);
                return AppInfo.deviceName;
            },

            exit() {
                debugLog('AppHost.exit');
                const app = tizen.application.getCurrentApplication();

                // Back on the home screen: keep the app in memory for an instant return, like the
                // Samsung apps. The Exit entry of the menu quits.
                if (Date.now() - lastBackAt < BACK_EXIT_WINDOW && app.hide) {
                    app.hide();
                } else {
                    app.exit();
                }
            },

            getDefaultLayout() {
                debugLog('AppHost.getDefaultLayout', 'tv');
                return 'tv';
            },

            getDeviceProfile(profileBuilder: ProfileBuilder) {
                debugLog('AppHost.getDeviceProfile');
                preferFmp4Hls();
                const profile = profileBuilder({
                    enableSsaRender: true,
                    maxVideoWidth: getMaxVideoWidth()
                });
                fixHevcProfile(profile);
                removeWindowsMedia(profile);
                removeOpusFromHls(profile);
                return profile;
            },

            screen() {
                return systeminfo ? {
                    width: systeminfo.resolutionWidth,
                    height: systeminfo.resolutionHeight
                } : null;
            },

            supports(command?: string) {
                const isSupported = !!command && (SupportedFeatures as readonly string[]).includes(command.toLowerCase());
                debugLog('AppHost.supports', {
                    command,
                    isSupported
                });
                return isSupported;
            }
        },

        enableFullscreen() {
            debugLog('enableFullscreen');
        },

        disableFullscreen() {
            debugLog('disableFullscreen');
        },

        getPlugins() {
            debugLog('getPlugins');
            return [];
        },

        openUrl(url: string, target?: string) {
            // Only the host: the URL comes from server metadata and may carry query parameters
            debugLog('openUrl', { host: URL.canParse(url) ? new URL(url).host : '', target });
            openUrl(url);
        },

        // Not called while navigator.mediaSession exists (Chromium 73+): kept for the NativeShell contract
        updateMediaSession(mediaInfo: unknown) {
            debugLog('updateMediaSession', { mediaInfo });
        },

        hideMediaSession() {
            debugLog('hideMediaSession');
        }
    };

    // ---------------------------------------------------------------------------------------------
    // Remote control

    // Keys delivered to the app instead of the TV
    const Keys = [
        'MediaPlay',
        'MediaPause',
        'MediaPlayPause',
        'MediaStop',
        'MediaTrackPrevious',
        'MediaTrackNext',
        'MediaRewind',
        'MediaFastForward',
        'ChannelUp',
        'ChannelDown',
        'ColorF0Red',
        'ColorF1Green',
        'ColorF2Yellow',
        'ColorF3Blue',
        'Info',
        'Caption',
        'MTS',
        '0', '1', '2', '3', '4', '5', '6', '7', '8', '9'
    ];

    function registerKeys(): void {
        const registerEach = (): void => {
            for (const key of Keys) {
                try {
                    tizen.tvinputdevice.registerKey(key);
                } catch (error) {
                    console.warn(`Cannot register key ${key}`, error);
                }
            }
        };

        if (tizen.tvinputdevice.registerKeyBatch) {
            try {
                tizen.tvinputdevice.registerKeyBatch(Keys, undefined, registerEach);
                return;
            } catch (error) {
                console.warn('registerKeyBatch failed', error);
            }
        }

        registerEach();
    }

    const KEY_PAUSE = 19;
    const KEY_CHANNEL_UP = 427;
    const KEY_CHANNEL_DOWN = 428;
    const KEY_IME_DONE = 65376;
    const KEY_IME_CANCEL = 65385;
    const KEY_BACK = 10009;
    const KEY_RED = 403;
    const KEY_GREEN = 404;
    const KEY_YELLOW = 405;
    const KEY_BLUE = 406;
    const KEY_INFO = 457;
    const KEY_CAPTION = 10221;
    const KEY_MTS = 10195;

    // Video player buttons for the remote keys jellyfin-web has no use for
    const OsdButtons: Record<number, string> = {
        [KEY_RED]: '.btnSubtitles',
        [KEY_CAPTION]: '.btnSubtitles',
        [KEY_GREEN]: '.btnAudio',
        [KEY_MTS]: '.btnAudio',
        [KEY_YELLOW]: '.btnVideoOsdSettings'
    };

    // Tizen key codes that jellyfin-web does not know: re-dispatched with the KeyboardEvent.code
    // jellyfin-web falls back to (keyboardNavigation getKeyName)
    const KeyCodes: Record<number, string> = {
        [KEY_PAUSE]: 'Pause',
        [KEY_CHANNEL_UP]: 'MediaTrackNext',
        [KEY_CHANNEL_DOWN]: 'MediaTrackPrevious',
        [KEY_INFO]: 'ArrowUp', // shows the video OSD
        [KEY_BLUE]: 'Find' // search
    };

    // Remapped on every page, the others only drive the video player
    const GLOBAL_KEYS = [KEY_PAUSE, KEY_BLUE];

    for (let digit = 0; digit <= 9; digit++) {
        KeyCodes[48 + digit] = `Digit${digit}`; // Seek to N*10% in the video OSD
    }

    function isTextInput(element: Element | null): element is HTMLInputElement | HTMLTextAreaElement {
        return element instanceof HTMLTextAreaElement
            || (element instanceof HTMLInputElement && !['button', 'checkbox', 'radio', 'range', 'submit'].includes(element.type));
    }

    function isVideoPage(): boolean {
        return location.hash.replace(/^#/, '').split('?')[0] === '/video';
    }

    function isDialogOpen(): boolean {
        return !!document.querySelector('.dialogContainer .dialog.opened');
    }

    window.addEventListener('keydown', (e) => {
        if (!e.isTrusted) return;

        const target = document.activeElement;

        // Samsung virtual keyboard Done/Cancel: leave the field and give the focus back to the page
        if ((e.keyCode === KEY_IME_DONE || e.keyCode === KEY_IME_CANCEL) && isTextInput(target)) {
            e.preventDefault();
            target.blur();
            document.body.dispatchEvent(new KeyboardEvent('keydown', { code: 'ArrowDown', key: 'ArrowDown', bubbles: true, cancelable: true }));
            return;
        }

        if (e.keyCode === KEY_BACK) lastBackAt = Date.now();

        const button = OsdButtons[e.keyCode];
        if (button) {
            if (!isVideoPage() || isDialogOpen() || isTextInput(target)) return;
            const element = document.querySelector<HTMLElement>(button);
            if (element && !element.classList.contains('hide')) {
                e.preventDefault();
                e.stopImmediatePropagation();
                element.click();
            }
            return;
        }

        const code = KeyCodes[e.keyCode];
        if (!code || e.code === code) return;

        // Digits, Channel +/- and Info only drive the video player: elsewhere (dialogs, other pages)
        // they keep their default behavior, and text fields keep every key but Pause
        if (e.keyCode !== KEY_PAUSE && isTextInput(target)) return;
        if (!GLOBAL_KEYS.includes(e.keyCode) && (!isVideoPage() || isDialogOpen())) return;

        e.preventDefault();
        e.stopImmediatePropagation();

        (target || document.body).dispatchEvent(new KeyboardEvent('keydown', {
            code,
            key: code,
            repeat: e.repeat,
            bubbles: true,
            cancelable: true
        }));
    }, true);

    // ---------------------------------------------------------------------------------------------
    // Screen saver and background

    // TV screen saver state as last confirmed by the TV (true = may start)
    let screenSaverEnabled = true;
    let screenSaverPending = false;
    let screenSaverTimer = 0;
    let screenSaverRetry = 0;
    let screenSaverRetryDelay = 5000;

    // A failed call is retried, otherwise the screen saver could start during playback: less and
    // less often while it keeps failing
    function retryScreenSaver(): void {
        if (screenSaverRetry) return;
        screenSaverRetry = setTimeout(() => {
            screenSaverRetry = 0;
            refreshScreenSaver();
        }, screenSaverRetryDelay);
        screenSaverRetryDelay = Math.min(screenSaverRetryDelay * 2, 60000);
    }

    function isPlaying(): boolean {
        return Array.from(document.querySelectorAll<HTMLMediaElement>('video, audio'))
            .some((media) => media.isConnected && !media.paused && !media.ended);
    }

    function setScreenSaver(enabled: boolean): void {
        const appcommon = typeof webapis !== 'undefined' ? webapis?.appcommon : undefined;
        if (!appcommon || screenSaverPending) return;

        const state = enabled
            ? appcommon.AppCommonScreenSaverState.SCREEN_SAVER_ON
            : appcommon.AppCommonScreenSaverState.SCREEN_SAVER_OFF;

        screenSaverPending = true;

        try {
            appcommon.setScreenSaver(state, () => {
                screenSaverPending = false;
                screenSaverEnabled = enabled;
                screenSaverRetryDelay = 5000;
                refreshScreenSaver();
            }, (error) => {
                screenSaverPending = false;
                console.warn('setScreenSaver failed', error);
                retryScreenSaver();
            });
        } catch (error) {
            screenSaverPending = false;
            console.warn('setScreenSaver failed', error);
            retryScreenSaver();
        }
    }

    // Media events are lost when the player removes its element (Stop): while the screen saver
    // is off, check again periodically
    function refreshScreenSaver(): void {
        const enabled = !isPlaying();

        if (enabled !== screenSaverEnabled) {
            setScreenSaver(enabled);
        }

        if (!screenSaverEnabled && !screenSaverTimer) {
            screenSaverTimer = setInterval(refreshScreenSaver, 5000);
        } else if (screenSaverEnabled && screenSaverTimer) {
            clearInterval(screenSaverTimer);
            screenSaverTimer = 0;
        }
    }

    for (const event of ['playing', 'pause', 'ended', 'emptied', 'error']) {
        document.addEventListener(event, (e) => {
            if (e.target instanceof HTMLMediaElement) refreshScreenSaver();
        }, true);
    }

    // Tizen pauses the media itself just before the app is hidden, and plays it again just before
    // it is visible: a pause this close to the hide was not the user's
    const PLATFORM_PAUSE_WINDOW = 1500;
    // The server stops a remux/transcode after a minute without news from the player, and later
    // ends the session
    const SERVER_STREAM_TIMEOUT = 60000;
    // Further than this from the position saved at the hide, the playback did not resume where it was
    const RESTART_TOLERANCE = 5;
    // HLS stream remuxed or transcoded by the server
    const SERVER_STREAM = /\/videos\/[^/]+\/master\.m3u8/i;

    // Streams of the current playback, as jellyfin-web last reported them to the server (the
    // subtitle index is not in the stream URL when the TV renders the subtitles)
    let lastReport: PlaybackReport = {};
    const trackedClients = new WeakSet<JellyfinApiClient>();
    const normalizeId = (id: string): string => id.replace(/-/g, '').toLowerCase();

    function trackPlaybackReports(): void {
        const api = window.ApiClient;
        if (!api || trackedClients.has(api)) return;
        trackedClients.add(api);

        for (const method of ['reportPlaybackStart', 'reportPlaybackProgress'] as const) {
            const report = api[method];
            if (typeof report !== 'function') continue;

            api[method] = function (this: JellyfinApiClient, info: PlaybackReport, ...rest: unknown[]): Promise<unknown> {
                if (info?.ItemId) {
                    lastReport = {
                        ItemId: normalizeId(info.ItemId),
                        MediaSourceId: info.MediaSourceId,
                        AudioStreamIndex: info.AudioStreamIndex,
                        SubtitleStreamIndex: info.SubtitleStreamIndex
                    };
                }
                return report.call(this, info, ...rest);
            };
        }
    }

    const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

    // Resolves true when the player loads a new source within the delay
    function waitForNewSource(ms: number): Promise<boolean> {
        return new Promise((resolve) => {
            const done = (loaded: boolean): void => {
                clearTimeout(timer);
                document.removeEventListener('loadstart', onLoad, true);
                resolve(loaded);
            };
            const onLoad = (): void => done(true);
            const timer = setTimeout(() => done(false), ms);
            document.addEventListener('loadstart', onLoad, true);
        });
    }

    // Back from standby, the network and the jellyfin-web websocket (the server only creates the
    // session again then) take a few seconds
    const RESTART_ATTEMPTS = 8;
    const RESTART_RETRY_DELAY = 2500;
    const RESTART_CHECK_DELAY = 8000;

    // Plays the item again from a position, with the same media source and streams, through the
    // remote control API of the server (what "Resume" does)
    async function restartServerStream(media: HTMLMediaElement, position: number): Promise<void> {
        const url = new URL(media.currentSrc);
        const itemId = /\/videos\/([^/]+)\/master\.m3u8/i.exec(url.pathname)?.[1];
        if (!itemId) throw new Error('No item in the stream URL');

        // Another server (multi-server): its session is not the one of window.ApiClient
        const server = window.ApiClient?.serverAddress();
        if (server && !media.currentSrc.toLowerCase().startsWith(server.toLowerCase())) {
            throw new Error('The stream is not from the current server');
        }

        const state = lastReport.ItemId === normalizeId(itemId) ? lastReport : {};
        const query: Record<string, string | number> = { playCommand: 'PlayNow', itemIds: normalizeId(itemId) };

        // Live TV: a new tune of the channel, its media source is gone
        const live = url.searchParams.has('LiveStreamId') || !Number.isFinite(media.duration);
        if (!live) {
            query.startPositionTicks = Math.round(position * 1e7);
            const mediaSourceId = state.MediaSourceId ?? url.searchParams.get('MediaSourceId');
            if (mediaSourceId) query.mediaSourceId = mediaSourceId;
        }

        const audio = state.AudioStreamIndex ?? url.searchParams.get('AudioStreamIndex');
        if (audio !== null && audio !== undefined) query.audioStreamIndex = audio;
        query.subtitleStreamIndex = state.SubtitleStreamIndex ?? url.searchParams.get('SubtitleStreamIndex') ?? -1;

        for (let attempt = 1; attempt <= RESTART_ATTEMPTS; attempt++) {
            try {
                const api = window.ApiClient;
                if (!api) throw new Error('No ApiClient');
                if (!navigator.onLine) throw new Error('Offline');

                const [session] = await api.getSessions({ deviceId: api.deviceId() });
                if (!session) throw new Error('No session for this device yet');

                console.log(`Restarting the playback at ${Math.round(position)} s (attempt ${attempt})`);
                const loaded = waitForNewSource(RESTART_CHECK_DELAY);
                await api.ajax({ type: 'POST', url: api.getUrl(`Sessions/${session.Id}/Playing`, query) });
                // The server accepts the command even when it cannot deliver it to the app yet
                if (await loaded) return;
                console.warn('The restart command was not delivered');
            } catch (error) {
                console.warn('Cannot restart the playback yet', error);
                await sleep(RESTART_RETRY_DELAY);
            }
        }

        throw new Error('Restart failed');
    }

    let hiddenAt = 0;
    const lastPause = new WeakMap<HTMLMediaElement, number>();

    document.addEventListener('pause', (e) => {
        if (e.target instanceof HTMLMediaElement) lastPause.set(e.target, Date.now());
    }, true);

    // window.ApiClient is created by jellyfin-web after this script
    document.addEventListener('playing', trackPlaybackReports, true);

    function resumeMedia(media: HTMLMediaElement): void {
        if (media.paused) {
            media.play().catch((error: unknown) => console.warn('Cannot resume the playback', error));
        }
    }

    // Pause the media while the app is in the background (Home, multitasking), resume it after
    document.addEventListener('visibilitychange', () => {
        const now = Date.now();
        const medias = Array.from(document.querySelectorAll<HTMLMediaElement>('video, audio'));

        if (document.hidden) {
            hiddenAt = now;

            for (const media of medias) {
                const pausedByTizen = media.paused && now - (lastPause.get(media) ?? 0) < PLATFORM_PAUSE_WINDOW;

                if (!media.paused || pausedByTizen) {
                    media.dataset.tizenResume = '1';
                    media.dataset.tizenPosition = String(media.currentTime);
                    if (!media.paused) media.pause();
                }
            }
            return;
        }

        const longBackground = now - hiddenAt >= SERVER_STREAM_TIMEOUT;

        for (const media of medias) {
            if (!media.dataset.tizenResume) continue;
            const position = Number(media.dataset.tizenPosition);
            delete media.dataset.tizenResume;
            delete media.dataset.tizenPosition;

            if (longBackground && position > 0 && SERVER_STREAM.test(media.currentSrc)) {
                // The server stopped the stream: Tizen reloads it from its beginning while the clock
                // keeps the old position, so only a new playback at that position plays the right part
                media.pause();
                restartServerStream(media, position).catch((error: unknown) => {
                    console.warn('Cannot restart the playback', error);
                    resumeMedia(media);
                });
                continue;
            }

            if (position > 0 && Math.abs(media.currentTime - position) > RESTART_TOLERANCE) {
                media.currentTime = position;
            }
            resumeMedia(media);
        }
    });

    window.addEventListener('load', registerKeys);
})();
