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

    function getTizenVersion(): number {
        return parseFloat(/Tizen (\d+(?:\.\d+)?)/.exec(navigator.userAgent)?.[1] ?? '0');
    }

    // Widest video the TV can direct play: the panel resolution (DCI 4K included on a UHD panel)
    function getMaxVideoWidth(): number | undefined {
        if (!systeminfo) return undefined;
        const width = systeminfo.resolutionWidth;
        if (width >= 7680) return undefined; // 8K panel: no limit
        return width >= 3840 ? 4096 : width;
    }

    // HEVC Main10 is decoded by every Tizen 6+ TV (2021+), but canPlayType does not always report it:
    // without it, 10-bit/HDR HEVC would be transcoded for nothing
    function fixHevcProfile(profile: DeviceProfile): void {
        if (getTizenVersion() < 6) return;

        const video = document.createElement('video');
        if (video.canPlayType('video/mp4; codecs="hvc1.2.4.L153"').replace(/no/, '')) return;

        for (const codecProfile of profile.CodecProfiles ?? []) {
            if (codecProfile.Type !== 'Video' || codecProfile.Codec !== 'hevc') continue;

            for (const condition of codecProfile.Conditions ?? []) {
                if (condition.Property === 'VideoProfile' && !condition.Value.includes('main 10')) {
                    console.log('Forcing HEVC Main10 support');
                    condition.Value = 'main|main 10';
                }

                if (condition.Property === 'VideoLevel' && Number(condition.Value) < 153) {
                    condition.Value = '153';
                }
            }
        }
    }

    function getProductInfo<T>(read: (productinfo: NonNullable<NonNullable<typeof webapis>['productinfo']>) => T | undefined): T | undefined {
        try {
            const productinfo = typeof webapis !== 'undefined' ? webapis?.productinfo : undefined;
            return productinfo ? read(productinfo) : undefined;
        } catch (error) {
            console.warn('productinfo is not available', error);
            return undefined;
        }
    }

    // Stable across reinstalls when the DUID is available, otherwise similar to jellyfin-web
    function generateDeviceId(): string {
        const duid = getProductInfo((productinfo) => productinfo.getDuid?.());
        const seed = duid ? `tizen|${duid}` : [navigator.userAgent, new Date().getTime()].join('|');
        return btoa(seed).replace(/=/g, '1');
    }

    function getDeviceName(): string {
        const model = getProductInfo((productinfo) => productinfo.getRealModel?.() || productinfo.getModel?.());
        return model ? `Samsung ${model}` : 'Samsung Smart TV';
    }

    // Kept once generated, so that existing server sessions stay the same device
    function getDeviceId(): string {
        // Use variable '_deviceId2' to mimic jellyfin-web
        let deviceId = localStorage.getItem('_deviceId2');

        if (!deviceId) {
            deviceId = generateDeviceId();
            localStorage.setItem('_deviceId2', deviceId);
        }

        return deviceId;
    }

    const AppInfo = {
        deviceId: getDeviceId(),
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

    // Give up on the display info after this delay, so that startup never hangs
    const SYSTEM_INFO_TIMEOUT = 2000;

    let systeminfo: SystemInfo | undefined;
    let systeminfoPromise: Promise<SystemInfo | undefined> | undefined;

    function getPanelScale(): number {
        if (getProductInfo((productinfo) => productinfo.is8KPanelSupported?.())) {
            console.log('8K UHD is supported');
            return 4;
        }

        if (getProductInfo((productinfo) => productinfo.isUdPanelSupported?.())) {
            console.log('4K UHD is supported');
            return 2;
        }

        console.log('UHD is not supported');
        return 1;
    }

    function getSystemInfo(): Promise<SystemInfo | undefined> {
        if (systeminfoPromise) {
            return systeminfoPromise;
        }

        systeminfoPromise = new Promise((resolve) => {
            let timer = 0;

            const done = (result?: TizenDisplayInfo): void => {
                if (!timer) return;
                clearTimeout(timer);
                timer = 0;

                if (result) {
                    // DISPLAY gives the UI resolution (1920x1080): scale it to the panel resolution,
                    // unless it is already a UHD one
                    const scale = result.resolutionWidth >= 3840 ? 1 : getPanelScale();

                    systeminfo = {
                        ...result,
                        resolutionWidth: Math.floor(result.resolutionWidth * scale),
                        resolutionHeight: Math.floor(result.resolutionHeight * scale)
                    };
                }

                resolve(systeminfo);
            };

            timer = setTimeout(() => {
                console.warn('DISPLAY info timed out');
                done();
            }, SYSTEM_INFO_TIMEOUT);

            try {
                tizen.systeminfo.getPropertyValue('DISPLAY', done, (error) => {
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

    function postMessage(...args: unknown[]): void {
        console.log(...args);
    }

    function openUrl(url: string): void {
        try {
            const appControl = new tizen.ApplicationControl('http://tizen.org/appcontrol/operation/view', url);
            tizen.application.launchAppControl(appControl, null, undefined, (error) => {
                console.error('openUrl failed', error);
            });
        } catch (error) {
            console.error('openUrl failed', error);
        }
    }

    window.NativeShell = {
        AppHost: {
            init() {
                postMessage('AppHost.init', AppInfo);
                return getSystemInfo().then(() => AppInfo);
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
                postMessage('AppHost.deviceId', AppInfo.deviceId);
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
            postMessage('openUrl', {
                url,
                target
            });
            openUrl(url);
        },

        updateMediaSession(mediaInfo: unknown) {
            postMessage('updateMediaSession', { mediaInfo });
        },

        hideMediaSession() {
            postMessage('hideMediaSession');
        }
    };

    // Remote control keys delivered to the app instead of the TV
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

    // Tizen key codes that jellyfin-web does not know: re-dispatched with the KeyboardEvent.code
    // jellyfin-web falls back to (keyboardNavigation getKeyName)
    const KeyCodes: Record<number, string> = {
        19: 'Pause', // MediaPause
        427: 'MediaTrackNext', // ChannelUp
        428: 'MediaTrackPrevious' // ChannelDown
    };

    for (let digit = 0; digit <= 9; digit++) {
        KeyCodes[48 + digit] = `Digit${digit}`; // Seek to N*10% in the video OSD
    }

    function isTextInput(element: Element | null): boolean {
        return element instanceof HTMLTextAreaElement
            || (element instanceof HTMLInputElement && !['button', 'checkbox', 'radio', 'range', 'submit'].includes(element.type));
    }

    window.addEventListener('keydown', (e) => {
        const code = KeyCodes[e.keyCode];

        if (!code || !e.isTrusted || e.code === code) return;

        const target = document.activeElement;

        // Keep digits typed in text fields
        if (code.startsWith('Digit') && isTextInput(target)) return;

        e.preventDefault();
        e.stopImmediatePropagation();

        (target || document.body).dispatchEvent(new KeyboardEvent('keydown', {
            code,
            bubbles: true,
            cancelable: true
        }));
    }, true);

    // Keep the TV screen saver off while media is playing
    function setScreenSaver(enabled: boolean): void {
        try {
            const appcommon = typeof webapis !== 'undefined' ? webapis?.appcommon : undefined;
            if (!appcommon) return;

            const state = enabled
                ? appcommon.AppCommonScreenSaverState.SCREEN_SAVER_ON
                : appcommon.AppCommonScreenSaverState.SCREEN_SAVER_OFF;

            appcommon.setScreenSaver(state, undefined, (error) => {
                console.warn('setScreenSaver failed', error);
            });
        } catch (error) {
            console.warn('setScreenSaver failed', error);
        }
    }

    function isPlaying(): boolean {
        return Array.from(document.querySelectorAll<HTMLMediaElement>('video, audio'))
            .some((media) => !media.paused && !media.ended);
    }

    let screenSaverEnabled = true;

    function updateScreenSaver(e: Event): void {
        if (!(e.target instanceof HTMLMediaElement)) return;

        const enabled = !isPlaying();

        if (enabled !== screenSaverEnabled) {
            screenSaverEnabled = enabled;
            setScreenSaver(enabled);
        }
    }

    for (const event of ['playing', 'pause', 'ended', 'emptied', 'error']) {
        document.addEventListener(event, updateScreenSaver, true);
    }

    window.addEventListener('load', registerKeys);
})();
