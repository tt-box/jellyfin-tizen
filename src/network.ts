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

// The connection, for the About section: Ethernet, Wi-Fi (band and signal), or undefined
function getConnectionInfo(): string | undefined {
    const network = getNetwork();
    if (!network) return undefined;
    const type = network.getActiveConnectionType();
    if (type === 3) return 'Ethernet';
    if (type !== 1) return type === 0 ? '—' : undefined;
    const frequency = network.getWiFiFrequency?.();
    const band = frequency ? (frequency >= 5900 ? '6 GHz' : frequency >= 5000 ? '5 GHz' : '2.4 GHz') : '';
    const level = network.getWiFiSignalStrengthLevel?.();
    return ['Wi-Fi', band, level ? level + '/5' : ''].filter(Boolean).join(', ');
}
