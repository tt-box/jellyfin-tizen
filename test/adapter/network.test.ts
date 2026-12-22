/**
 * Network of the TV (src/network.ts): the restart of a server stream waits for the gateway
 * (webapis.network), and the About section shows the connection.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { background, loadAdapter, logged, playback, RESTART, SERVER_STREAM, TIZEN_10 } from '../helpers/adapter.ts';
import type { Adapter, DomElement, NetworkPage } from '../helpers/adapter.ts';

// The adapter always listens for the bitrate on Ethernet: one more listener while a restart waits
test('the restart waits for the gateway of the network, then stops listening to it', async () => {
    const { adapter, media, requests } = playback({ src: SERVER_STREAM, page: { network: { gateway: false } } });
    await background(adapter, media, 600_000);
    await adapter.advance(10_000);
    assert.deepEqual(requests, []);
    assert.equal(adapter.networkListeners, 2);

    adapter.setGateway(true);
    await adapter.advance(0);
    assert.deepEqual(requests, [RESTART]);
    assert.equal(adapter.networkListeners, 1);
});

test('a network state that is still down keeps waiting', async () => {
    const { adapter, media, requests } = playback({ src: SERVER_STREAM, page: { network: { gateway: false } } });
    await background(adapter, media, 600_000);
    adapter.setGateway(false);
    await adapter.advance(0);
    assert.deepEqual(requests, []);
    assert.equal(adapter.networkListeners, 2);
});

test('the network does not come back: the attempt fails after 30 s, the next one waits again 2.5 s later', async () => {
    const { adapter, media, requests } = playback({ src: SERVER_STREAM, page: { network: { gateway: false } } });
    await background(adapter, media, 600_000);
    const failures = (): number => logged(adapter, 'warn').filter((message) => message === 'Cannot restart the playback yet').length;
    await adapter.advance(29_000);
    assert.equal(failures(), 0);
    await adapter.advance(1_000);
    assert.equal(failures(), 1);
    assert.equal(adapter.networkListeners, 1);
    await adapter.advance(2_500);
    assert.equal(adapter.networkListeners, 2);
    assert.deepEqual(requests, []);
});

test('a network API that throws: what the browser thinks', async () => {
    const { adapter, media, requests } = playback({ src: SERVER_STREAM, page: { network: 'throw' } });
    adapter.navigator.onLine = false;
    await background(adapter, media, 600_000);
    adapter.navigator.onLine = true;
    (adapter.window.dispatchEvent as (event: unknown) => boolean)(new (adapter.window.Event as typeof Event)('online'));
    await adapter.advance(0);
    assert.deepEqual(requests, [RESTART]);
});

// --- About ----------------------------------------------------------------------------------------

const MENU = '<div id="myPreferencesMenuPage" data-role="page"><div class="verticalSection">'
    + '<a class="emby-button lnkDisplayPreferences listItem-border" href="#/x"><div class="listItem"><div class="listItemBody"><div class="listItemBodyText">Display</div></div></div></a></div></div>';

function networkRow(network: NetworkPage | 'throw' | undefined): string {
    const adapter: Adapter = loadAdapter(TIZEN_10, { html: MENU, network });
    adapter.document.querySelector('#myPreferencesMenuPage')!.dispatchEvent(new (adapter.window.Event as typeof Event)('viewshow', { bubbles: true }) as never);
    adapter.click(adapter.document.querySelector('.lnkTizenSettings')!);
    const row = Array.from(adapter.document.querySelectorAll('.tizenSettingsAboutRow')).find((element) => element.querySelector('.tizenSettingsAboutLabel')!.textContent === 'Network')!;
    return row.querySelector('.tizenSettingsAboutValue')!.textContent!;
}

test('About: the connection, Ethernet or Wi-Fi with its band and signal', () => {
    assert.equal(networkRow({ type: 3 }), 'Ethernet');
    assert.equal(networkRow({ type: 1, frequency: 5180, signal: 4 }), 'Wi-Fi, 5 GHz, 4/5');
    assert.equal(networkRow({ type: 1, frequency: 2412, signal: 2 }), 'Wi-Fi, 2.4 GHz, 2/5');
    assert.equal(networkRow({ type: 1, frequency: 5955, signal: 5 }), 'Wi-Fi, 6 GHz, 5/5');
    assert.equal(networkRow({ type: 1 }), 'Wi-Fi');
    assert.equal(networkRow({ type: 0 }), '—');
    assert.equal(networkRow({ type: 2 }), '—');
    assert.equal(networkRow(undefined), '—');
    assert.equal(networkRow('throw'), '—');
});

// --- Bitrate on Ethernet --------------------------------------------------------------------------

const AUTO = 'enableautobitratebitrate-Video-true';
const MAX = 'maxbitrate-Video-true';
const MARK = 'tizen.ethernetBitrateDefault';

function bitrateAdapter(network: NetworkPage | 'throw' | undefined, storage: Record<string, string> = {}): Adapter {
    return loadAdapter(TIZEN_10, { html: MENU, network, storage: { tizenDebug: 'true', ...storage } });
}

function bitrateKeys(adapter: Adapter): (string | undefined)[] {
    return [AUTO, MAX, MARK].map((key) => adapter.store.get(key));
}

function openSettings(adapter: Adapter): void {
    adapter.document.querySelector('#myPreferencesMenuPage')!.dispatchEvent(new (adapter.window.Event as typeof Event)('viewshow', { bubbles: true }) as never);
    adapter.click(adapter.document.querySelector('.lnkTizenSettings')!);
}

function aboutRow(adapter: Adapter, label: string): string {
    const row = Array.from(adapter.document.querySelectorAll('.tizenSettingsAboutRow')).find((element) => element.querySelector('.tizenSettingsAboutLabel')!.textContent === label)!;
    return row.querySelector('.tizenSettingsAboutValue')!.textContent!;
}

function setToggle(adapter: Adapter, checked: boolean): void {
    const input = adapter.document.querySelector('input[data-setting="ethernetBitrate"]')!;
    (input as unknown as { checked: boolean }).checked = checked;
    input.dispatchEvent(new (adapter.window.Event as typeof Event)('change', { bubbles: true }) as never);
}

test('Ethernet: the local quality is 120 Mbps without the bandwidth test, the internet one is left alone', () => {
    const adapter = bitrateAdapter({ type: 3 });
    assert.deepEqual(bitrateKeys(adapter), ['false', '120000000', 'true']);
    assert.equal(adapter.store.get('enableautobitratebitrate-Video-false'), undefined);
    assert.equal(adapter.store.get('maxbitrate-Video-false'), undefined);
    assert.ok(logged(adapter, 'log').includes('[tizen] bitrate: Ethernet, local quality 120 Mbps without the bandwidth test'));
    openSettings(adapter);
    assert.equal(aboutRow(adapter, 'Local quality'), '120 Mbps, Ethernet default');
});

test('Ethernet: a default already written is kept as it is', () => {
    const adapter = bitrateAdapter({ type: 3 }, { [AUTO]: 'false', [MAX]: '120000000', [MARK]: 'true' });
    assert.deepEqual(bitrateKeys(adapter), ['false', '120000000', 'true']);
    assert.ok(logged(adapter, 'log').includes('[tizen] bitrate: local quality left as it is (Ethernet)'));
});

test('Ethernet: a local quality the user chose (Auto or a value) is never touched', () => {
    const auto = bitrateAdapter({ type: 3 }, { [AUTO]: 'true' });
    assert.deepEqual(bitrateKeys(auto), ['true', undefined, undefined]);
    openSettings(auto);
    assert.equal(aboutRow(auto, 'Local quality'), 'Auto (bandwidth test)');

    const chosen = bitrateAdapter({ type: 3 }, { [AUTO]: 'false', [MAX]: '40000000' });
    assert.deepEqual(bitrateKeys(chosen), ['false', '40000000', undefined]);
    openSettings(chosen);
    assert.equal(aboutRow(chosen, 'Local quality'), '40 Mbps');
});

test('Ethernet: a default changed by the user since is theirs, even back on Wi-Fi', () => {
    const changed = bitrateAdapter({ type: 1 }, { [AUTO]: 'false', [MAX]: '80000000', [MARK]: 'true' });
    assert.deepEqual(bitrateKeys(changed), ['false', '80000000', undefined]);
    assert.ok(logged(changed, 'log').includes('[tizen] bitrate: the local quality was changed by the user, kept'));

    const auto = bitrateAdapter({ type: 3 }, { [AUTO]: 'true', [MAX]: '120000000', [MARK]: 'true' });
    assert.deepEqual(bitrateKeys(auto), ['true', '120000000', undefined]);
});

test('Wi-Fi: the bandwidth test of jellyfin-web, a default of the adapter is taken back', () => {
    const wifi = bitrateAdapter({ type: 1 });
    assert.deepEqual(bitrateKeys(wifi), [undefined, undefined, undefined]);
    assert.ok(logged(wifi, 'log').includes('[tizen] bitrate: local quality left as it is (no Ethernet or setting off)'));
    openSettings(wifi);
    assert.equal(aboutRow(wifi, 'Local quality'), 'Auto (bandwidth test)');

    const back = bitrateAdapter({ type: 1 }, { [AUTO]: 'false', [MAX]: '120000000', [MARK]: 'true' });
    assert.deepEqual(bitrateKeys(back), [undefined, undefined, undefined]);
    assert.ok(logged(back, 'log').includes('[tizen] bitrate: back to the bandwidth test of jellyfin-web'));
});

test('no connection yet (cold start): nothing changes, evaluated again when the network comes or changes', () => {
    const kept = bitrateAdapter({ type: 0 }, { [AUTO]: 'false', [MAX]: '120000000', [MARK]: 'true' });
    assert.deepEqual(bitrateKeys(kept), ['false', '120000000', 'true']);
    assert.ok(logged(kept, 'log').includes('[tizen] bitrate: no connection yet, local quality left as it is'));
    kept.setConnection(1);
    assert.deepEqual(bitrateKeys(kept), [undefined, undefined, undefined]);

    const adapter = bitrateAdapter({ type: 0 });
    assert.deepEqual(bitrateKeys(adapter), [undefined, undefined, undefined]);
    adapter.setConnection(3);
    assert.deepEqual(bitrateKeys(adapter), ['false', '120000000', 'true']);
    adapter.setConnection(0);
    assert.deepEqual(bitrateKeys(adapter), ['false', '120000000', 'true']);

    // The setting off takes the default back, connected or not
    openSettings(adapter);
    setToggle(adapter, false);
    assert.deepEqual(bitrateKeys(adapter), [undefined, undefined, undefined]);
});

test('the online event of the browser evaluates the connection again too', () => {
    const adapter = bitrateAdapter({ type: 0 });
    // The type is known, no state listener called
    const state = (adapter.window as unknown as { webapis: { network: { getActiveConnectionType: () => number } } }).webapis.network;
    state.getActiveConnectionType = () => 3;
    (adapter.window.dispatchEvent as (event: unknown) => boolean)(new (adapter.window.Event as typeof Event)('online'));
    assert.deepEqual(bitrateKeys(adapter), ['false', '120000000', 'true']);
});

test('no network API or one that throws: the bandwidth test of jellyfin-web, no error', () => {
    for (const network of [undefined, 'throw'] as const) {
        const adapter = bitrateAdapter(network);
        assert.deepEqual(bitrateKeys(adapter), [undefined, undefined, undefined]);
        assert.deepEqual(adapter.calls.errors, []);
    }
    assert.ok(logged(bitrateAdapter('throw'), 'log').includes('[tizen] network: getActiveConnectionType failed'));
});

test('the setting off: no default on Ethernet; turned off and on in the dialog, taken back and set again at once', () => {
    const off = bitrateAdapter({ type: 3 }, { 'tizen.ethernetBitrate': 'false' });
    assert.deepEqual(bitrateKeys(off), [undefined, undefined, undefined]);

    const adapter = bitrateAdapter({ type: 3 });
    openSettings(adapter);
    setToggle(adapter, false);
    assert.deepEqual(bitrateKeys(adapter), [undefined, undefined, undefined]);
    setToggle(adapter, true);
    assert.deepEqual(bitrateKeys(adapter), ['false', '120000000', 'true']);
});

test('About: the local quality, the fallback of jellyfin-web without a value, in French', () => {
    const adapter = bitrateAdapter({ type: 1 }, { [AUTO]: 'false' });
    (adapter.document as unknown as { documentElement: DomElement }).documentElement.setAttribute('lang', 'fr');
    openSettings(adapter);
    assert.equal(aboutRow(adapter, 'Qualité locale'), '1,5 Mbit/s');

    const ethernet = bitrateAdapter({ type: 3 });
    (ethernet.document as unknown as { documentElement: DomElement }).documentElement.setAttribute('lang', 'fr');
    openSettings(ethernet);
    assert.equal(aboutRow(ethernet, 'Qualité locale'), '120 Mbit/s, défaut Ethernet');

    const auto = bitrateAdapter({ type: 1 });
    (auto.document as unknown as { documentElement: DomElement }).documentElement.setAttribute('lang', 'fr');
    openSettings(auto);
    assert.equal(aboutRow(auto, 'Qualité locale'), 'Auto (test de débit)');
});
