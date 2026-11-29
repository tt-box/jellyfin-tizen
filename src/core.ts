// Shared by the other parts: debug logs, Tizen version, product info

// Verbose logs of the NativeShell calls: localStorage.setItem('tizenDebug', 'true') and restart
const DEBUG = localStorage.getItem('tizenDebug') === 'true';

function debugLog(...args: unknown[]): void {
    if (DEBUG) console.log(...args);
}

console.log('Tizen adapter');

// Tizen platform version, from the user agent ("... Tizen 10.0) ...")
const TIZEN_VERSION = parseFloat(/Tizen (\d+(?:\.\d+)?)/.exec(navigator.userAgent)?.[1] ?? '0');

type ProfileBuilder = (options: ProfileOptions) => DeviceProfile;

type ProductInfo = NonNullable<NonNullable<typeof webapis>['productinfo']>;

function getProductInfo<T>(read: (productinfo: ProductInfo) => T | undefined): T | undefined {
    try {
        const productinfo = typeof webapis !== 'undefined' ? webapis?.productinfo : undefined;
        return productinfo ? read(productinfo) : undefined;
    } catch (error) {
        console.warn('productinfo is not available', error);
        return undefined;
    }
}
