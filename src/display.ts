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
