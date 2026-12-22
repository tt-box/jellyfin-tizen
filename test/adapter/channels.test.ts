/**
 * Channel +/- and the digits beyond the seek of a video (src/channels.ts): outside the player,
 * Channel +/- page the rows and grids; in the player of a Live TV channel, they zap and tune.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { type Adapter, type AjaxRequest, dispatchedCodes, type FakeChannel, type FakeCustomEvent, type FakeMedia, isPopoverOpen, loadAdapter, logged, type Page, receivedKeys, TIZEN_10 } from '../helpers/adapter.ts';

const CH_UP = 427;
const CH_DOWN = 428;

/** A grid of jellyfin-web: n cards in an items container, the one at index focused */
function grid(n: number, index: number, page: Page = {}): Adapter {
    const cards = Array.from({ length: n }, (_, i) => `<button class="card" id="card${i}"></button>`).join('');
    const adapter = loadAdapter(TIZEN_10, { hash: '#/movies', html: `<div class="itemsContainer">${cards}</div>`, ...page });
    adapter.document.querySelector(`#card${index}`)!.focus();
    return adapter;
}

const focusedId = (adapter: Adapter): string => (adapter.document.activeElement as unknown as { id: string }).id;

test('outside the player, Channel - and + move the focus 12 items on in the grid, within its ends', () => {
    const adapter = grid(30, 2);
    assert.ok(adapter.press(CH_DOWN).defaultPrevented);
    assert.equal(focusedId(adapter), 'card14');
    adapter.press(CH_DOWN);
    adapter.press(CH_DOWN);
    assert.equal(focusedId(adapter), 'card29');
    adapter.press(CH_UP);
    assert.equal(focusedId(adapter), 'card17');
    adapter.press(CH_UP);
    adapter.press(CH_UP);
    assert.equal(focusedId(adapter), 'card0');
    assert.deepEqual(receivedKeys(adapter), []);
    assert.deepEqual(dispatchedCodes(adapter), []);
});

test('the hidden items are skipped; list items and scroller rows page too', () => {
    const adapter = grid(20, 0);
    for (const id of ['card3', 'card5']) adapter.document.querySelector('#' + id)!.classList.add('hide');
    adapter.press(CH_DOWN);
    assert.equal(focusedId(adapter), 'card14');

    const list = loadAdapter(TIZEN_10, { hash: '#/music', html: '<div class="scrollSlider">' + Array.from({ length: 15 }, (_, i) => `<div class="listItem" tabindex="0" id="item${i}"><button id="inner${i}"></button></div>`).join('') + '</div>' });
    list.document.querySelector('#inner1')!.focus();
    list.press(CH_DOWN);
    assert.equal(focusedId(list), 'item13');
});

test('a row of jellyfin-web with its own paging (data-navcommands) gets the command instead', () => {
    const adapter = grid(30, 2);
    const commands: unknown[] = [];
    adapter.document.querySelector('.itemsContainer')!.addEventListener('command', (event) => {
        commands.push((event as unknown as FakeCustomEvent).detail);
        event.preventDefault();
    });
    assert.ok(adapter.press(CH_DOWN).defaultPrevented);
    assert.ok(adapter.press(CH_UP).defaultPrevented);
    assert.deepEqual(JSON.parse(JSON.stringify(commands)), [{ command: 'pagedown' }, { command: 'pageup' }]);
    assert.equal(focusedId(adapter), 'card2');
});

test('outside the player, Channel +/- go on to jellyfin-web out of a row or a grid, in a dialog, and the digits always', () => {
    const adapter = loadAdapter(TIZEN_10, { hash: '#/home', html: '<button id="alone"></button><div class="itemsContainer"><button class="card" id="card0"></button></div>' });
    assert.ok(!adapter.press(CH_DOWN).defaultPrevented); // the body
    adapter.document.querySelector('#alone')!.focus();
    assert.ok(!adapter.press(CH_DOWN).defaultPrevented);
    adapter.document.querySelector('#card0')!.focus();
    assert.ok(!adapter.press(53).defaultPrevented);
    adapter.document.body.insertAdjacentHTML('beforeend', '<div class="dialogContainer"><div class="dialog opened"></div></div>');
    assert.ok(!adapter.press(CH_DOWN).defaultPrevented);
    assert.deepEqual(receivedKeys(adapter), [CH_DOWN, CH_DOWN, 53, CH_DOWN]);
});

const CHANNELS: FakeChannel[] = [
    { Id: 'c10', ChannelNumber: '10', Name: 'Ten' },
    { Id: 'c-2', ChannelNumber: '2', Name: 'Two' },
    { Id: 'cx', Name: 'Web' },
    { Id: 'c51', ChannelNumber: '5.1', Name: 'Five' },
    { Id: 'c7', Number: '7', Name: 'Seven' },
    { Id: 'ca', Name: 'Arte' }
];

interface Tv {
    adapter: Adapter;
    media: FakeMedia;
    /** The channels tuned (PlayNow) */
    tuned: () => string[];
    requests: AjaxRequest[];
    queries: Record<string, string | boolean>[];
    sessions: { count: number };
}

/** The player plays an item of the server (a channel by default), at the src */
function tv(item: { Id: string; Type: string } | null = { Id: 'c-2', Type: 'TvChannel' }, channels: FakeChannel[] = CHANNELS, page: Page = {}): Tv {
    const adapter = loadAdapter(TIZEN_10, { hash: '#/video', medias: 1, ...page });
    const media = adapter.medias[0]!;
    media.currentSrc = 'http://thor/live/1.ts';
    const requests: AjaxRequest[] = [];
    const queries: Record<string, string | boolean>[] = [];
    const sessions = { count: 0 };
    adapter.ApiClient = {
        deviceId: () => 'tv',
        getCurrentUserId: () => 'user1',
        getSessions: async (query) => {
            sessions.count++;
            return query.deviceId === 'tv' ? [{ Id: 's1', NowPlayingItem: item }] : [];
        },
        getLiveTvChannels: async (query) => {
            queries.push(query);
            return { Items: channels };
        },
        getUrl: (name, params) => 'http://thor/' + name + '?' + new URLSearchParams(params as Record<string, string>).toString(),
        ajax: async (request) => void requests.push(request)
    };
    const tuned = (): string[] => requests.map((request) => {
        assert.equal(request.type, 'POST');
        const url = new URL(request.url);
        assert.equal(url.pathname, '/Sessions/s1/Playing');
        assert.equal(url.searchParams.get('playCommand'), 'PlayNow');
        return url.searchParams.get('itemIds')!;
    });
    return { adapter, media, tuned, requests, queries, sessions };
}

const overlay = (adapter: Adapter): string | undefined => adapter.document.querySelector('.tizenChannel')?.textContent?.replace(/^\..*\}/, '');

test('Live TV: Channel +/- zap to the next and previous channel by number, around the list', async () => {
    const { adapter, tuned, queries } = tv();
    assert.ok(adapter.press(CH_UP).defaultPrevented);
    await adapter.advance(0);
    assert.deepEqual(tuned(), ['c51']);
    assert.equal(overlay(adapter), '5.1 Five');
    // Before the new channel plays: from the one tuned
    for (let i = 0; i < 4; i++) {
        adapter.press(CH_UP);
        await adapter.advance(0);
    }
    assert.deepEqual(tuned(), ['c51', 'c7', 'c10', 'ca', 'cx']);
    adapter.press(CH_UP);
    await adapter.advance(0);
    adapter.press(CH_DOWN);
    await adapter.advance(0);
    assert.deepEqual(tuned().slice(5), ['c2', 'cx']);
    assert.deepEqual(receivedKeys(adapter), []);
    assert.deepEqual(dispatchedCodes(adapter), []);
    // The channels asked once, with the user
    assert.deepEqual(JSON.parse(JSON.stringify(queries)), [{ UserId: 'user1', EnableImages: false, EnableUserData: false }]);
});

test('Live TV: the overlay goes after 2.5 s, the list is asked again after 10 min', async () => {
    const { adapter, queries } = tv();
    adapter.press(CH_DOWN);
    await adapter.advance(0);
    const box = adapter.document.querySelector('.tizenChannel')!;
    assert.equal(isPopoverOpen(box), true);
    assert.equal(box.getAttribute('role'), 'status');
    await adapter.advance(2499);
    assert.ok(adapter.document.querySelector('.tizenChannel'));
    await adapter.advance(1);
    assert.equal(adapter.document.querySelector('.tizenChannel'), null);
    await adapter.advance(600000);
    adapter.press(CH_DOWN);
    await adapter.advance(0);
    assert.equal(queries.length, 2);
});

test('Live TV: each overlay shows its own 2.5 s, whatever is left of the one before', async () => {
    const { adapter } = tv();
    adapter.press(CH_DOWN);
    await adapter.advance(2000);
    adapter.press(CH_DOWN);
    await adapter.advance(2499);
    assert.ok(adapter.document.querySelector('.tizenChannel'));
    await adapter.advance(1);
    assert.equal(adapter.document.querySelector('.tizenChannel'), null);
});

test('Live TV: a new source is a new item, asked to the server again', async () => {
    const { adapter, media, sessions } = tv();
    adapter.press(CH_UP);
    await adapter.advance(0);
    adapter.press(CH_UP);
    await adapter.advance(0);
    // The session for the item, then one per tune
    assert.equal(sessions.count, 3);
    media.currentSrc = 'http://thor/live/2.ts';
    adapter.press(CH_UP);
    await adapter.advance(0);
    assert.equal(sessions.count, 5);
});

test('Live TV: digits typed within 1.5 s tune the channel of their number', async () => {
    const { adapter, tuned } = tv();
    assert.ok(adapter.press(49).defaultPrevented);
    await adapter.advance(1000);
    adapter.press(48);
    await adapter.advance(0);
    assert.equal(overlay(adapter), '10');
    await adapter.advance(1499);
    assert.deepEqual(tuned(), []);
    await adapter.advance(1);
    assert.deepEqual(tuned(), ['c10']);
    assert.equal(overlay(adapter), '10 Ten');

    // "07" is 7 (its Number, without ChannelNumber); "05.1" can only be typed as 5: none
    for (const keyCode of [48, 55]) adapter.press(keyCode);
    await adapter.advance(1500);
    assert.deepEqual(tuned(), ['c10', 'c7']);
    assert.deepEqual(dispatchedCodes(adapter), []);
});

test('Live TV: an unknown number shows it, the current channel is not tuned again, 4 digits at most', async () => {
    const { adapter, tuned } = tv();
    (adapter.navigator as { language?: string }).language = 'fr-FR';
    adapter.press(57);
    await adapter.advance(1500);
    assert.equal(overlay(adapter), 'Aucune chaîne 9');
    adapter.press(50);
    await adapter.advance(1500);
    assert.deepEqual(tuned(), []);
    for (const keyCode of [49, 50, 51, 52, 53]) adapter.press(keyCode);
    await adapter.advance(0);
    assert.equal(overlay(adapter), '2345');
    await adapter.advance(1500);
    assert.equal(overlay(adapter), 'Aucune chaîne 2345');
    assert.deepEqual(tuned(), []);
});

test('Live TV: the digits typed are dropped when the player is left before the tune', async () => {
    const { adapter, tuned } = tv();
    adapter.press(49);
    adapter.press(48);
    await adapter.advance(0);
    adapter.location.hash = '#/home';
    await adapter.advance(1500);
    assert.deepEqual(tuned(), []);
});

test('another video keeps next, previous and the seek of the digits, at once once known', async () => {
    const { adapter, tuned, sessions } = tv({ Id: 'm1', Type: 'Movie' });
    assert.ok(adapter.press(CH_UP).defaultPrevented);
    await adapter.advance(0);
    assert.ok(adapter.press(53).defaultPrevented);
    assert.ok(adapter.press(CH_DOWN, { repeat: true }).defaultPrevented);
    assert.deepEqual(dispatchedCodes(adapter), ['MediaTrackNext', 'Digit5', 'MediaTrackPrevious']);
    assert.deepEqual(adapter.calls.keydowns.filter((key) => !key.trusted).map((key) => key.repeat), [false, false, true]);
    assert.equal(sessions.count, 1);
    assert.deepEqual(tuned(), []);
});

test('without ApiClient, a session or its item, the keys go to the player as before', async () => {
    const { adapter } = tv(null);
    adapter.press(CH_UP);
    await adapter.advance(0);
    adapter.ApiClient = undefined;
    adapter.press(CH_DOWN);
    await adapter.advance(0);
    assert.deepEqual(dispatchedCodes(adapter), ['MediaTrackNext', 'MediaTrackPrevious']);

    const failing = tv();
    failing.adapter.ApiClient!.getSessions = async () => {
        throw new Error('offline');
    };
    failing.adapter.press(CH_UP);
    await failing.adapter.advance(0);
    assert.deepEqual(dispatchedCodes(failing.adapter), ['MediaTrackNext']);
    assert.deepEqual(logged(failing.adapter, 'warn'), ['Cannot read the playing item']);

    // No video playing: as before, at once
    const stopped = tv();
    stopped.media.currentSrc = '';
    stopped.adapter.press(CH_UP);
    assert.deepEqual(dispatchedCodes(stopped.adapter), ['MediaTrackNext']);
    assert.equal(stopped.sessions.count, 0);
});

test('Live TV: a failing zap is logged, the next keys still work', async () => {
    // One channel: nothing to zap to
    const single = tv(undefined, [{ Id: 'c2', ChannelNumber: '2' }]);
    single.adapter.press(CH_UP);
    await single.adapter.advance(0);
    assert.deepEqual(single.tuned(), []);

    // The channel is not in the list
    const missing = tv({ Id: 'other', Type: 'TvChannel' });
    missing.adapter.press(CH_UP);
    await missing.adapter.advance(0);
    assert.deepEqual(logged(missing.adapter, 'warn'), ['Cannot change the channel']);

    // No Live TV in the API client, then no session for the tune
    const old = tv();
    delete old.adapter.ApiClient!.getLiveTvChannels;
    old.adapter.press(CH_UP);
    await old.adapter.advance(0);
    old.adapter.ApiClient!.getLiveTvChannels = async () => ({ Items: CHANNELS });
    const getSessions = old.adapter.ApiClient!.getSessions!;
    old.adapter.ApiClient!.getSessions = async () => [];
    old.adapter.press(49);
    old.adapter.press(48);
    await old.adapter.advance(1500);
    old.adapter.ApiClient!.getSessions = getSessions;
    old.adapter.press(CH_UP);
    await old.adapter.advance(0);
    assert.deepEqual(logged(old.adapter, 'warn'), ['Cannot change the channel', 'Cannot change the channel']);
    assert.deepEqual(old.tuned(), ['ca']); // from 10, tuned without its command
});

test('Live TV: in an open dialog or a text field, the keys are left to them', async () => {
    const { adapter, sessions } = tv(undefined, undefined, { html: '<div class="dialogContainer"><div class="dialog opened"></div></div>' });
    assert.ok(!adapter.press(CH_UP).defaultPrevented);
    assert.ok(!adapter.press(53).defaultPrevented);
    await adapter.advance(0);
    assert.equal(sessions.count, 0);
});
