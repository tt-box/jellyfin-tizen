// Shared by the other parts: debug logs, Tizen version, product info

// Parts only declare: the startup runs in src/main.ts, one install function per part

// localStorage can throw (storage disabled or full): a failed read is "not set", a failed write is
// lost (false)
function readStorage(key: string): string | null {
    try {
        return localStorage.getItem(key);
    } catch (error) {
        console.warn(`Cannot read ${key}`, error);
        return null;
    }
}

function writeStorage(key: string, value: string): boolean {
    try {
        localStorage.setItem(key, value);
        return true;
    } catch (error) {
        console.warn(`Cannot write ${key}`, error);
        return false;
    }
}

function removeStorage(key: string): void {
    try {
        localStorage.removeItem(key);
    } catch (error) {
        console.warn(`Cannot remove ${key}`, error);
    }
}

// When the adapter started: the startup times of the debug logs are from it
const STARTED_AT = Date.now();

// Verbose logs of the NativeShell calls: the Tizen settings (src/settings.ts), or
// localStorage.setItem('tizenDebug', 'true') and restart
let DEBUG = false;

function debugLog(...args: unknown[]): void {
    if (DEBUG) console.log(...args);
}

function installCore(): void {
    console.log('Tizen adapter');
    DEBUG = readSetting('debug');
    // localStorage (the sign-in, the settings) kept even when the TV runs short of space
    navigator.storage?.persist?.().then((granted) => debugLog('[tizen] persistent storage ' + granted), (error: unknown) => console.warn('No persistent storage', error));
}

type ProfileBuilder = (options: ProfileOptions) => DeviceProfile;

type ProductInfo = NonNullable<NonNullable<typeof webapis>['productinfo']>;

function getProductInfo<T>(read: (productinfo: ProductInfo) => T | undefined): T | undefined {
    try {
        const productinfo = typeof webapis === 'undefined' ? undefined : webapis?.productinfo;
        return productinfo ? read(productinfo) : undefined;
    } catch (error) {
        console.warn('productinfo is not available', error);
        return undefined;
    }
}
