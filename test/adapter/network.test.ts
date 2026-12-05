/**
 * Network of the TV (src/network.ts): the restart of a server stream waits for the gateway
 * (webapis.network), and the About section shows the connection.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { background, loadAdapter, logged, playback, RESTART, SERVER_STREAM, TIZEN_10 } from '../helpers/adapter.ts';
import type { Adapter, NetworkPage } from '../helpers/adapter.ts';

test('the restart waits for the gateway of the network, then stops listening to it', async () => {
    const { adapter, media, requests } = playback({ src: SERVER_STREAM, page: { network: { gateway: false } } });
    await background(adapter, media, 600_000);
    await adapter.advance(10_000);
    assert.deepEqual(requests, []);
    assert.equal(adapter.networkListeners, 1);

    adapter.setGateway(true);
    await adapter.advance(0);
    assert.deepEqual(requests, [RESTART]);
    assert.equal(adapter.networkListeners, 0);
});

test('a network state that is still down keeps waiting', async () => {
    const { adapter, media, requests } = playback({ src: SERVER_STREAM, page: { network: { gateway: false } } });
    await background(adapter, media, 600_000);
    adapter.setGateway(false);
    await adapter.advance(0);
    assert.deepEqual(requests, []);
    assert.equal(adapter.networkListeners, 1);
});

test('the network does not come back: the attempt fails after 30 s, the next one waits again 2.5 s later', async () => {
    const { adapter, media, requests } = playback({ src: SERVER_STREAM, page: { network: { gateway: false } } });
    await background(adapter, media, 600_000);
    const failures = (): number => logged(adapter, 'warn').filter((message) => message === 'Cannot restart the playback yet').length;
    await adapter.advance(29_000);
    assert.equal(failures(), 0);
    await adapter.advance(1_000);
    assert.equal(failures(), 1);
    assert.equal(adapter.networkListeners, 0);
    await adapter.advance(2_500);
    assert.equal(adapter.networkListeners, 1);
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
