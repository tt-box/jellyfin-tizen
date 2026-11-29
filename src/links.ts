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
