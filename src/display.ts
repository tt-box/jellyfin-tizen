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

// Full HD: the most the videos get when the Tizen settings limit them to 1080p
const FULL_HD_WIDTH = 1920;
const FULL_HD_HEIGHT = 1080;

function isVideoLimitedTo1080p(): boolean {
    return readChoice('maxVideoResolution') === '1080p';
}

// A UHD panel (not an 8K one) plays the DCI 4K videos too, 4096 wide
const getWidestVideo = (width: number): number => (width >= 3840 && width < 7680 ? Math.max(width, 4096) : width);

// The screen of AppHost.screen(): jellyfin-web caps the width of the converted videos with it, when its
// maximum resolution is the one of the screen. The panel, or at most Full HD, with the widest video it
// plays: a DCI 4K one is not converted for its width only.
function getScreenSize(): { width: number; height: number } | null {
    if (!systeminfo) return null;
    const limited = isVideoLimitedTo1080p();
    return {
        width: limited ? Math.min(systeminfo.resolutionWidth, FULL_HD_WIDTH) : getWidestVideo(systeminfo.resolutionWidth),
        height: limited ? Math.min(systeminfo.resolutionHeight, FULL_HD_HEIGHT) : systeminfo.resolutionHeight
    };
}

// The display info of the last start: the panel does not change, so AppHost.init does not wait for
// tizen.systeminfo (up to SYSTEM_INFO_TIMEOUT); the answer still updates it
const DISPLAY_CACHE_KEY = '_tizenDisplayInfo';

function readDisplayCache(): TizenDisplayInfo | undefined {
    try {
        const cached = JSON.parse(readStorage(DISPLAY_CACHE_KEY) ?? 'null') as Partial<TizenDisplayInfo> | null;
        return cached && Number.isFinite(cached.resolutionWidth) && Number.isFinite(cached.resolutionHeight) ? cached as TizenDisplayInfo : undefined;
    } catch {
        return undefined;
    }
}

function getSystemInfo(): Promise<TizenDisplayInfo | undefined> {
    const cached = systeminfoPromise ? undefined : readDisplayCache();
    const query = getSystemInfoFromTv();
    if (!cached) return query;
    applyDisplayInfo(cached);
    return Promise.resolve(systeminfo);
}

function getSystemInfoFromTv(): Promise<TizenDisplayInfo | undefined> {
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
                writeStorage(DISPLAY_CACHE_KEY, JSON.stringify({ resolutionWidth: result.resolutionWidth, resolutionHeight: result.resolutionHeight }));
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
