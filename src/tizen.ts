(() => {
    console.log('Tizen adapter');

    type SystemInfo = TizenDisplayInfo;

    interface ProfileCondition {
        Condition: string;
        Property: string;
        Value: string;
        IsRequired?: boolean;
    }

    interface DeviceProfile {
        CodecProfiles?: { Type: string; Codec?: string; Conditions?: ProfileCondition[] }[];
    }

    type ProfileBuilder = (options: Record<string, unknown>) => DeviceProfile;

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

    const AppInfo = {
        deviceId: localStorage.getItem(DEVICE_ID_KEY) ?? '',
        deviceName: getDeviceName(),
        appName: 'Jellyfin for Tizen',
        appVersion: tizen.application.getCurrentApplication().appInfo.version
    };

    // List of supported features (values of jellyfin-web AppFeature)
    const SupportedFeatures = [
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

    let systeminfo: SystemInfo | undefined;
    let systeminfoPromise: Promise<SystemInfo | undefined> | undefined;

    function getPanelScale(): number {
        if (getProductInfo((productinfo) => productinfo.is8KPanelSupported?.())) return 4;
        if (getProductInfo((productinfo) => productinfo.isUdPanelSupported?.())) return 2;
        return 1;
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

    function getSystemInfo(): Promise<SystemInfo | undefined> {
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

        const url = new URL(anchor.href, location.href);
        if (url.origin !== location.origin && /^https?:$/.test(url.protocol)) {
            e.preventDefault();
            openUrl(url.href);
        }
    });

    // ---------------------------------------------------------------------------------------------
    // NativeShell

    function postMessage(...args: unknown[]): void {
        console.log(...args);
    }

    window.NativeShell = {
        AppHost: {
            init() {
                postMessage('AppHost.init', { deviceName: AppInfo.deviceName, appVersion: AppInfo.appVersion });
                return Promise.all([getSystemInfo(), getDeviceId()]).then(([, deviceId]) => {
                    AppInfo.deviceId = deviceId;
                    return AppInfo;
                });
            },

            appName() {
                postMessage('AppHost.appName', AppInfo.appName);
                return AppInfo.appName;
            },

            appVersion() {
                postMessage('AppHost.appVersion', AppInfo.appVersion);
                return AppInfo.appVersion;
            },

            deviceId() {
                postMessage('AppHost.deviceId');
                return AppInfo.deviceId;
            },

            deviceName() {
                postMessage('AppHost.deviceName', AppInfo.deviceName);
                return AppInfo.deviceName;
            },

            exit() {
                postMessage('AppHost.exit');
                tizen.application.getCurrentApplication().exit();
            },

            getDefaultLayout() {
                postMessage('AppHost.getDefaultLayout', 'tv');
                return 'tv';
            },

            getDeviceProfile(profileBuilder: ProfileBuilder) {
                postMessage('AppHost.getDeviceProfile');
                preferFmp4Hls();
                const profile = profileBuilder({
                    enableSsaRender: true,
                    maxVideoWidth: getMaxVideoWidth()
                });
                fixHevcProfile(profile);
                return profile;
            },

            screen() {
                return systeminfo ? {
                    width: systeminfo.resolutionWidth,
                    height: systeminfo.resolutionHeight
                } : null;
            },

            supports(command?: string) {
                const isSupported = !!command && SupportedFeatures.includes(command.toLowerCase());
                postMessage('AppHost.supports', {
                    command,
                    isSupported
                });
                return isSupported;
            }
        },

        enableFullscreen() {
            postMessage('enableFullscreen');
        },

        disableFullscreen() {
            postMessage('disableFullscreen');
        },

        getPlugins() {
            postMessage('getPlugins');
            return [];
        },

        openUrl(url: string, target?: string) {
            postMessage('openUrl', { url, target });
            openUrl(url);
        },

        updateMediaSession(mediaInfo: unknown) {
            postMessage('updateMediaSession', { mediaInfo });
        },

        hideMediaSession() {
            postMessage('hideMediaSession');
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

    // Tizen key codes that jellyfin-web does not know: re-dispatched with the KeyboardEvent.code
    // jellyfin-web falls back to (keyboardNavigation getKeyName)
    const KeyCodes: Record<number, string> = {
        [KEY_PAUSE]: 'Pause',
        [KEY_CHANNEL_UP]: 'MediaTrackNext',
        [KEY_CHANNEL_DOWN]: 'MediaTrackPrevious'
    };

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

        const code = KeyCodes[e.keyCode];
        if (!code || e.code === code) return;

        // Digits and Channel +/- only drive the video player: elsewhere (dialogs, text fields,
        // other pages) they keep their default behavior
        if (e.keyCode !== KEY_PAUSE && (!isVideoPage() || isDialogOpen() || isTextInput(target))) return;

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
                refreshScreenSaver();
            }, (error) => {
                screenSaverPending = false;
                console.warn('setScreenSaver failed', error);
            });
        } catch (error) {
            screenSaverPending = false;
            console.warn('setScreenSaver failed', error);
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

    // Pause the video while the app is in the background (Home, multitasking), resume it after
    document.addEventListener('visibilitychange', () => {
        for (const video of document.querySelectorAll('video')) {
            if (document.hidden) {
                if (!video.paused) {
                    video.dataset.tizenResume = '1';
                    video.pause();
                }
            } else if (video.dataset.tizenResume) {
                delete video.dataset.tizenResume;
                void video.play();
            }
        }
    });

    window.addEventListener('load', registerKeys);
})();
