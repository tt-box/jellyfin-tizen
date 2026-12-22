// Network: the state of the TV connection (webapis.network, privilege network.public)

// The restart of a server stream waits for the network this long at most before an attempt
const NETWORK_WAIT = 30000;

type NetworkApi = NonNullable<NonNullable<typeof webapis>['network']>;

function getNetwork(): NetworkApi | undefined {
    return typeof webapis !== 'undefined' ? webapis?.network : undefined;
}

// Connected to the local network (the Jellyfin server is usually on it): the gateway answers.
// Without the network API, what the browser thinks.
function isNetworkUp(): boolean {
    try {
        const network = getNetwork();
        if (network) return network.isConnectedToGateway();
    } catch (error) {
        debugLog('[tizen] network: isConnectedToGateway failed', error);
    }
    return navigator.onLine;
}

// Resolves when the network is up, or after a time: true when it is up
function waitForNetwork(timeout = NETWORK_WAIT): Promise<boolean> {
    if (isNetworkUp()) return Promise.resolve(true);
    const network = getNetwork();
    return new Promise((resolve) => {
        let id: number | undefined;
        const done = (): void => {
            clearTimeout(timer);
            window.removeEventListener('online', check);
            try {
                if (id !== undefined) network?.removeNetworkStateChangeListener(id);
            } catch (error) {
                debugLog('[tizen] network: removeNetworkStateChangeListener failed', error);
            }
            resolve(isNetworkUp());
        };
        const check = (): void => {
            if (isNetworkUp()) done();
        };
        const timer = setTimeout(done, timeout);
        window.addEventListener('online', check);
        try {
            if (network) id = network.addNetworkStateChangeListener(check);
        } catch (error) {
            debugLog('[tizen] network: addNetworkStateChangeListener failed', error);
        }
    });
}

// webapis.network.getActiveConnectionType(): 0 none, 1 Wi-Fi, 3 Ethernet
const CONNECTION_NONE = 0;
const CONNECTION_WIFI = 1;
const CONNECTION_ETHERNET = 3;

// The connection, for the About section: Ethernet, Wi-Fi (band and signal), or undefined
function getConnectionInfo(): string | undefined {
    const network = getNetwork();
    if (!network) return undefined;
    const type = network.getActiveConnectionType();
    if (type === CONNECTION_ETHERNET) return 'Ethernet';
    if (type !== CONNECTION_WIFI) return type === CONNECTION_NONE ? '—' : undefined;
    const frequency = network.getWiFiFrequency?.();
    const band = frequency ? (frequency >= 5900 ? '6 GHz' : frequency >= 5000 ? '5 GHz' : '2.4 GHz') : '';
    const level = network.getWiFiSignalStrengthLevel?.();
    return ['Wi-Fi', band, level ? level + '/5' : ''].filter(Boolean).join(', ');
}

// --- Bitrate on Ethernet --------------------------------------------------------------------------

// The quality of jellyfin-web for the local network (appSettings, IsInNetwork true): its bandwidth
// test (on by default) is short and often underestimates a wired network, so a 4K remux gets
// transcoded. The internet keys (-Video-false) are left alone.
const LOCAL_AUTO_BITRATE_KEY = 'enableautobitratebitrate-Video-true';
const LOCAL_MAX_BITRATE_KEY = 'maxbitrate-Video-true';
// 120 Mbps, the highest quality of jellyfin-web: a value out of its list leaves the quality selector
// of the playback settings empty, and saving that page would turn the test back on
const ETHERNET_MAX_BITRATE = '120000000';
// Set when the adapter wrote the default above (not the user): only then is it taken back
const ETHERNET_BITRATE_MARK = 'tizen.ethernetBitrateDefault';

function getConnectionType(): number | undefined {
    try {
        return getNetwork()?.getActiveConnectionType();
    } catch (error) {
        debugLog('[tizen] network: getActiveConnectionType failed', error);
        return undefined;
    }
}

function hasEthernetBitrate(): boolean {
    return readStorage(LOCAL_AUTO_BITRATE_KEY) === 'false' && readStorage(LOCAL_MAX_BITRATE_KEY) === ETHERNET_MAX_BITRATE;
}

/**
 * On Ethernet (and the Tizen setting on), the local quality of jellyfin-web is 120 Mbps without its
 * bandwidth test, as a default: only when the user has not chosen a local quality yet. On Wi-Fi or
 * with the setting off, a default of the adapter is taken back (the test of jellyfin-web again).
 * A quality the user chose since (playback settings, player menu) is theirs: never touched.
 * Not connected (yet): nothing changes, evaluated again when the network changes.
 */
function applyEthernetBitrate(): void {
    const marked = readStorage(ETHERNET_BITRATE_MARK) === 'true';
    if (marked && !hasEthernetBitrate()) {
        removeStorage(ETHERNET_BITRATE_MARK);
        debugLog('[tizen] bitrate: the local quality was changed by the user, kept');
        return;
    }
    const enabled = readSetting('ethernetBitrate');
    const connection = getConnectionType();
    if (enabled && connection === CONNECTION_NONE) {
        debugLog('[tizen] bitrate: no connection yet, local quality left as it is');
        return;
    }
    const wanted = enabled && connection === CONNECTION_ETHERNET;
    if (wanted && !marked && readStorage(LOCAL_AUTO_BITRATE_KEY) === null) {
        writeStorage(LOCAL_AUTO_BITRATE_KEY, 'false');
        writeStorage(LOCAL_MAX_BITRATE_KEY, ETHERNET_MAX_BITRATE);
        writeStorage(ETHERNET_BITRATE_MARK, 'true');
        debugLog('[tizen] bitrate: Ethernet, local quality 120 Mbps without the bandwidth test');
    } else if (!wanted && marked) {
        removeStorage(LOCAL_AUTO_BITRATE_KEY);
        removeStorage(LOCAL_MAX_BITRATE_KEY);
        removeStorage(ETHERNET_BITRATE_MARK);
        debugLog('[tizen] bitrate: back to the bandwidth test of jellyfin-web');
    } else {
        debugLog(`[tizen] bitrate: local quality left as it is (${wanted ? 'Ethernet' : 'no Ethernet or setting off'})`);
    }
}

// At the start, then at each change of the network (a cold start is often before the connection)
function installEthernetBitrate(): void {
    applyEthernetBitrate();
    window.addEventListener('online', applyEthernetBitrate);
    try {
        getNetwork()?.addNetworkStateChangeListener(applyEthernetBitrate);
    } catch (error) {
        debugLog('[tizen] network: addNetworkStateChangeListener failed', error);
    }
}

/** The local quality of jellyfin-web, for the About section: undefined when its test chooses it */
function getLocalBitrate(): { mbps: number; ethernetDefault: boolean } | undefined {
    if (readStorage(LOCAL_AUTO_BITRATE_KEY) !== 'false') return undefined;
    // The fallback of jellyfin-web for a missing or unreadable value
    const bitrate = parseInt(readStorage(LOCAL_MAX_BITRATE_KEY) ?? '0', 10) || 1500000;
    return { mbps: bitrate / 1000000, ethernetDefault: readStorage(ETHERNET_BITRATE_MARK) === 'true' };
}
