// Screen saver

// TV screen saver state as last confirmed by the TV (true = may start)
let screenSaverEnabled = true;
let screenSaverPending = false;
let screenSaverTimer = 0;
let screenSaverRetry = 0;
let screenSaverRetryDelay = 5000;
// A call the TV never answers is given up after this, and retried
const SCREEN_SAVER_CALL_TIMEOUT = 10000;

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

// A YouTube trailer too: its video is in an iframe (src/youtube.ts). Not a theme video: a page left on the
// TV would never get its screen saver
const isPlaying = (): boolean => getPlayingMedias().some((media) => !isThemeVideo(media)) || isTrailerPlaying();

function setScreenSaver(enabled: boolean): void {
    const appcommon = typeof webapis === 'undefined' ? undefined : webapis?.appcommon;
    if (!appcommon || screenSaverPending) return;

    const state = enabled
        ? appcommon.AppCommonScreenSaverState.SCREEN_SAVER_ON
        : appcommon.AppCommonScreenSaverState.SCREEN_SAVER_OFF;

    screenSaverPending = true;

    // Only the first of the answers and the guard counts
    let settled = false;
    const settle = (): boolean => {
        if (settled) return false;
        settled = true;
        clearTimeout(guard);
        screenSaverPending = false;
        return true;
    };
    const fail = (message: string, error?: unknown): void => {
        if (!settle()) return;
        console.warn(message, error);
        retryScreenSaver();
    };
    const guard = setTimeout(() => fail('setScreenSaver did not answer'), SCREEN_SAVER_CALL_TIMEOUT);

    try {
        appcommon.setScreenSaver(state, () => {
            // Also after the guard: the TV did it all the same, and a screen saver turned off is
            // turned on again
            settle();
            screenSaverEnabled = enabled;
            screenSaverRetryDelay = 5000;
            refreshScreenSaver();
        }, (error) => fail('setScreenSaver failed', error));
    } catch (error) {
        fail('setScreenSaver failed', error);
    }
}

// Media events are lost when the player removes its element (Stop): while the screen saver
// is off, check again periodically. While a theme video plays too: jellyfin-web plays the movie in the
// same player, whose 'playing' comes before the page of the player, as one of the theme video
function refreshScreenSaver(): void {
    // Not blocked (Tizen settings): the screen saver of the TV is left alone, only one the adapter
    // turned off is turned on again
    const blocking = readSetting('blockScreenSaver');
    const enabled = !blocking || !isPlaying();

    if (!blocking && screenSaverEnabled) {
        clearTimeout(screenSaverRetry);
        screenSaverRetry = 0;
        screenSaverRetryDelay = 5000;
    }

    if (enabled !== screenSaverEnabled) {
        setScreenSaver(enabled);
    }

    const watching = !screenSaverEnabled || (blocking && getPlayingMedias().some(isThemeVideo));
    if (watching && !screenSaverTimer) {
        screenSaverTimer = setInterval(refreshScreenSaver, 5000);
    } else if (!watching && screenSaverTimer) {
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
