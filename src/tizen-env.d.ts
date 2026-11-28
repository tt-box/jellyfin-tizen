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

interface TizenApplicationControl {
    operation: string;
    uri: string | null;
}

declare const tizen: {
    ApplicationControl: new (operation: string, uri?: string | null, mime?: string | null) => TizenApplicationControl;
    application: {
        getCurrentApplication(): {
            appInfo: { version: string };
            exit(): void;
        };
        launchAppControl(
            appControl: TizenApplicationControl,
            id?: string | null,
            onSuccess?: () => void,
            onError?: (error: Error) => void
        ): void;
    };
    systeminfo: {
        getPropertyValue(property: 'DISPLAY', onSuccess: (result: TizenDisplayInfo) => void, onError?: (error: Error) => void): void;
    };
    tvinputdevice: {
        registerKey(keyName: string): void;
        unregisterKey(keyName: string): void;
        registerKeyBatch?(keyNames: string[], onSuccess?: () => void, onError?: (error: Error) => void): void;
    };
};

declare const webapis: {
    productinfo?: {
        is8KPanelSupported?: () => boolean;
        isUdPanelSupported?: () => boolean;
        getDuid?: () => string;
        getRealModel?: () => string;
        getModel?: () => string;
    };
    appcommon?: {
        AppCommonScreenSaverState: { SCREEN_SAVER_OFF: number; SCREEN_SAVER_ON: number };
        setScreenSaver(state: number, onSuccess?: () => void, onError?: (error: Error) => void): void;
    };
} | undefined;

interface Window {
    NativeShell: unknown;
}
