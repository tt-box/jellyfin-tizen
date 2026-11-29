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
