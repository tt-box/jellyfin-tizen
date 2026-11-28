(() => {
    console.log('Tizen adapter');

    interface SystemInfo extends TizenDisplayInfo {}

    type ProfileBuilder = (options: Record<string, unknown>) => unknown;

    // Similar to jellyfin-web
    function generateDeviceId(): string {
        return btoa([navigator.userAgent, new Date().getTime()].join('|')).replace(/=/g, '1');
    }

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
        deviceName: 'Samsung Smart TV',
        appName: 'Jellyfin for Tizen',
        appVersion: tizen.application.getCurrentApplication().appInfo.version
    };

    // List of supported features
    const SupportedFeatures = [
        'exit',
        'exitmenu',
        'externallinkdisplay',
        'htmlaudioautoplay',
        'htmlvideoautoplay',
        'physicalvolumecontrol',
        'displaylanguage',
        'otherapppromotions',
        'targetblank',
        'screensaver',
        'multiserver',
        'subtitleappearancesettings',
        'subtitleburnsettings'
    ];

    let systeminfo: SystemInfo | undefined;

    function getSystemInfo(): Promise<SystemInfo> {
        if (systeminfo) {
            return Promise.resolve(systeminfo);
        }

        return new Promise((resolve) => {
            tizen.systeminfo.getPropertyValue('DISPLAY', (result) => {
                let devicePixelRatio = 1;

                if (typeof webapis.productinfo.is8KPanelSupported === 'function' && webapis.productinfo.is8KPanelSupported()) {
                    console.log('8K UHD is supported');
                    devicePixelRatio = 4;
                } else if (typeof webapis.productinfo.isUdPanelSupported === 'function' && webapis.productinfo.isUdPanelSupported()) {
                    console.log('4K UHD is supported');
                    devicePixelRatio = 2;
                } else {
                    console.log('UHD is not supported');
                }

                const info: SystemInfo = {
                    ...result,
                    resolutionWidth: Math.floor(result.resolutionWidth * devicePixelRatio),
                    resolutionHeight: Math.floor(result.resolutionHeight * devicePixelRatio)
                };
                systeminfo = info;

                resolve(info);
            });
        });
    }

    function postMessage(...args: unknown[]): void {
        console.log(...args);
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
                return profileBuilder({ enableMkvProgressive: false, enableSsaRender: true });
            },

            getSyncProfile(profileBuilder: ProfileBuilder) {
                postMessage('AppHost.getSyncProfile');
                return profileBuilder({ enableMkvProgressive: false });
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

        downloadFile(url: string) {
            postMessage('downloadFile', { url });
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
        },

        updateMediaSession(mediaInfo: unknown) {
            postMessage('updateMediaSession', { mediaInfo });
        },

        hideMediaSession() {
            postMessage('hideMediaSession');
        }
    };

    window.addEventListener('load', () => {
        tizen.tvinputdevice.registerKey('MediaPlay');
        tizen.tvinputdevice.registerKey('MediaPause');
        tizen.tvinputdevice.registerKey('MediaStop');
        tizen.tvinputdevice.registerKey('MediaTrackPrevious');
        tizen.tvinputdevice.registerKey('MediaTrackNext');
        tizen.tvinputdevice.registerKey('MediaRewind');
        tizen.tvinputdevice.registerKey('MediaFastForward');
    });

    function updateKeys(): void {
        if (location.hash.includes('/queue') || location.hash.includes('/video')) {
            // Disable on-screen playback control, if available on the page
            tizen.tvinputdevice.registerKey('MediaPlayPause');
        } else {
            tizen.tvinputdevice.unregisterKey('MediaPlayPause');
        }
    }

    window.addEventListener('viewshow', updateKeys);
})();
