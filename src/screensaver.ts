// Screen saver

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

function installScreensaver(): void {
    for (const event of ['playing', 'pause', 'ended', 'emptied', 'error']) {
        document.addEventListener(event, (e) => {
            if (e.target instanceof HTMLMediaElement) refreshScreenSaver();
        }, true);
    }
}
