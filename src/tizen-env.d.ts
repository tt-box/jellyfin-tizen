// Minimal typings for the Tizen / Samsung web APIs used by tizen.ts

interface TizenDisplayInfo {
    resolutionWidth: number;
    resolutionHeight: number;
    dotsPerInchWidth: number;
    dotsPerInchHeight: number;
    physicalWidth: number;
    physicalHeight: number;
    brightness: number;
}

declare const tizen: {
    application: {
        getCurrentApplication(): {
            appInfo: { version: string };
            exit(): void;
        };
    };
    systeminfo: {
        getPropertyValue(property: 'DISPLAY', onSuccess: (result: TizenDisplayInfo) => void, onError?: (error: Error) => void): void;
    };
    tvinputdevice: {
        registerKey(keyName: string): void;
        unregisterKey(keyName: string): void;
    };
};

declare const webapis: {
    productinfo: {
        is8KPanelSupported?: () => boolean;
        isUdPanelSupported?: () => boolean;
    };
};

interface Window {
    NativeShell: unknown;
}
