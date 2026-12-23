/**
 * Channel +/- and the digits beyond the seek of a video (src/channels.ts): outside the player,
 * Channel +/- page the rows and grids; in the player of a Live TV channel, they zap and tune.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { type Adapter, type AjaxRequest, dispatchedCodes, type FakeChannel, type FakeCustomEvent, FakeEvent, type FakeMedia, isPopoverOpen, loadAdapter, logged, type Page, receivedKeys, TIZEN_10 } from '../helpers/adapter.ts';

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
    // The keys go on, already handled: the screen saver of jellyfin-web closes, its keyboard navigation leaves them
    assert.deepEqual(receivedKeys(adapter), [CH_DOWN, CH_DOWN, CH_DOWN, CH_UP, CH_UP, CH_UP]);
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
    /** The getSessions requests, and the item the server says the TV plays */
    sessions: { count: number; item: PlayedItem | null };
    /** The app reports the start of the item to the server, which then says it plays it */
    report: (item: PlayedItem) => void;
    /** What the app does on a command, the server having accepted it: by default the source of the channel loads */
    onCommand: (id: string) => void;
}

interface PlayedItem { Id: string; Type: string }

const channel = (id: string): PlayedItem => ({ Id: id, Type: 'TvChannel' });

/** The player loads a source */
function loadSource(media: FakeMedia, src: string): void {
    media.currentSrc = src;
    media.fire('loadstart');
}

/** The player plays an item of the server (a channel by default), at the src, reported to the server */
function tv(item: PlayedItem | null = channel('c-2'), channels: FakeChannel[] = CHANNELS, page: Page = {}): Tv {
    const adapter = loadAdapter(TIZEN_10, { hash: '#/video', medias: 1, ...page });
    const media = adapter.medias[0]!;
    media.currentSrc = 'http://thor/live/1.ts';
    const requests: AjaxRequest[] = [];
    const queries: Record<string, string | boolean>[] = [];
    const sessions = { count: 0, item };
    adapter.ApiClient = {
        deviceId: () => 'tv',
        getCurrentUserId: () => 'user1',
        getSessions: async (query) => {
            sessions.count++;
            return query.deviceId === 'tv' ? [{ Id: 's1', NowPlayingItem: sessions.item }] : [];
        },
        getLiveTvChannels: async (query) => {
            queries.push(query);
            return { Items: channels };
        },
        getUrl: (name, params) => 'http://thor/' + name + '?' + new URLSearchParams(params as Record<string, string>).toString(),
        ajax: async (request) => {
            requests.push(request);
            result.onCommand(new URL(request.url).searchParams.get('itemIds')!);
        },
        reportPlaybackStart: () => {}
    };
    void media.play(); // the adapter hooks the reports
    const report = (played: PlayedItem): void => {
        sessions.item = played;
        adapter.ApiClient!.reportPlaybackStart!({ ItemId: played.Id });
    };
    if (item) report(item);
    const tuned = (): string[] => requests.map((request) => {
        assert.equal(request.type, 'POST');
        const url = new URL(request.url);
        assert.equal(url.pathname, '/Sessions/s1/Playing');
        assert.equal(url.searchParams.get('playCommand'), 'PlayNow');
        return url.searchParams.get('itemIds')!;
    });
    const result: Tv = { adapter, media, tuned, requests, queries, sessions, report, onCommand: (id) => loadSource(media, 'http://thor/live/' + id + '-' + requests.length) };
    return result;
}

/** Channel +/- then the delay of the zap: tuned */
async function zap(adapter: Adapter, keyCode: number): Promise<void> {
    adapter.press(keyCode);
    await adapter.advance(300);
}

const overlay = (adapter: Adapter): string | undefined => adapter.document.querySelector('.tizenChannel')?.textContent?.replace(/^\..*\}/, '');

test('Live TV: Channel +/- zap to the next and previous channel by number, around the list', async () => {
    const { adapter, tuned, queries } = tv();
    assert.ok(adapter.press(CH_UP).defaultPrevented);
    // Shown at once, tuned a moment later
    await adapter.advance(0);
    assert.equal(overlay(adapter), '5.1 Five');
    await adapter.advance(299);
    assert.deepEqual(tuned(), []);
    await adapter.advance(1);
    assert.deepEqual(tuned(), ['c51']);
    assert.equal(overlay(adapter), '5.1 Five');
    // Before the new channel plays: from the one tuned
    for (let i = 0; i < 4; i++) await zap(adapter, CH_UP);
    assert.deepEqual(tuned(), ['c51', 'c7', 'c10', 'ca', 'cx']);
    await zap(adapter, CH_UP);
    await zap(adapter, CH_DOWN);
    assert.deepEqual(tuned().slice(5), ['c2', 'cx']);
    assert.deepEqual(receivedKeys(adapter), []);
    assert.deepEqual(dispatchedCodes(adapter), []);
    // The channels asked once, with the user
    assert.deepEqual(JSON.parse(JSON.stringify(queries)), [{ UserId: 'user1', EnableImages: false, EnableUserData: false }]);
});

test('Live TV: the overlay goes after 2.5 s, the list is asked again after 10 min', async () => {
    const { adapter, queries } = tv();
    await zap(adapter, CH_DOWN);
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
    await zap(adapter, CH_DOWN);
    await adapter.advance(2000);
    await zap(adapter, CH_DOWN);
    await adapter.advance(2499);
    assert.equal(!!adapter.document.querySelector('.tizenChannel'), true);
    await adapter.advance(1);
    assert.equal(!!adapter.document.querySelector('.tizenChannel'), false);
});

test('Live TV: a new source is a new item, asked to the server again, then once reported', async () => {
    const { adapter, media, sessions, tuned, report } = tv();
    await zap(adapter, CH_UP);
    // The session for the item, then one for the tune
    assert.equal(sessions.count, 2);
    loadSource(media, 'http://thor/live/2.ts');
    report(channel('c51'));
    // A channel chosen on a phone
    loadSource(media, 'http://thor/live/3.ts');
    report(channel('c10'));
    await zap(adapter, CH_UP);
    assert.equal(sessions.count, 4);
    assert.deepEqual(tuned(), ['c51', 'ca']);
});

test('Live TV: while the channel tuned loads, the keys go on from it, the server does not know it yet', async () => {
    const { adapter, media, sessions, tuned, report } = tv();
    await zap(adapter, CH_UP);
    // The previous source stopped, no video yet
    sessions.item = null;
    media.currentSrc = '';
    assert.ok(adapter.press(CH_UP).defaultPrevented);
    await adapter.advance(300);
    assert.deepEqual(tuned(), ['c51', 'c7']);
    // The new source, not reported yet, then the digits
    loadSource(media, 'http://thor/live/2.ts');
    await zap(adapter, CH_UP);
    adapter.press(50);
    await adapter.advance(1500);
    assert.deepEqual(tuned(), ['c51', 'c7', 'c10', 'c2']);
    // Reported: still the item of the source, later too
    loadSource(media, 'http://thor/live/3.ts');
    report(channel('c2'));
    await adapter.advance(20000);
    const { count } = sessions;
    adapter.press(50);
    await adapter.advance(1500);
    assert.equal(sessions.count, count);
    await zap(adapter, CH_DOWN);
    assert.deepEqual(tuned().slice(4), ['cx']);
    assert.deepEqual(dispatchedCodes(adapter), []);
});

test('Live TV: a channel tuned that never plays is forgotten after 20 s', async () => {
    const { adapter, media, tuned } = tv();
    await zap(adapter, CH_UP);
    await adapter.advance(20000);
    // The previous one still plays, as the server says
    await zap(adapter, CH_UP);
    assert.deepEqual(tuned(), ['c51', 'c51']);
    await adapter.advance(20000);
    media.currentSrc = '';
    adapter.press(CH_UP);
    assert.deepEqual(dispatchedCodes(adapter), ['MediaTrackNext']);
});

test('a movie started after a channel tuned has its keys, before its report too', async () => {
    const { adapter, media, sessions, tuned, report } = tv();
    await zap(adapter, CH_UP);
    loadSource(media, 'http://thor/live/2.ts');
    report(channel('c51'));
    sessions.item = { Id: 'm1', Type: 'Movie' };
    loadSource(media, 'http://thor/movie.mkv');
    adapter.press(CH_UP);
    await adapter.advance(300);
    assert.deepEqual(dispatchedCodes(adapter), ['MediaTrackNext']);
    assert.deepEqual(tuned(), ['c51']);
});

test('an answer of the server older than the start report is not kept', async () => {
    const { adapter, media, sessions, tuned, report } = tv({ Id: 'm1', Type: 'Movie' });
    // A channel started from a phone: the server still says the movie
    loadSource(media, 'http://thor/live/1.ts');
    adapter.press(CH_UP);
    await adapter.advance(300);
    assert.deepEqual(dispatchedCodes(adapter), ['MediaTrackNext']);
    // The server knows the channel, the app has not reported it (or not through ApiClient)
    sessions.item = channel('c2');
    await zap(adapter, CH_DOWN);
    assert.deepEqual(tuned(), ['cx']);
    await adapter.advance(20000);
    // Reported by the app, not handled by the server yet
    loadSource(media, 'http://thor/live/2.ts');
    report(channel('c2'));
    sessions.item = { Id: 'm1', Type: 'Movie' };
    adapter.press(CH_UP);
    await adapter.advance(300);
    sessions.item = channel('c2');
    await zap(adapter, CH_UP);
    assert.deepEqual(tuned(), ['cx', 'c51']);
});

test('Live TV: Channel + held goes through the channels, only the last one is tuned', async () => {
    const { adapter, tuned } = tv();
    adapter.press(CH_UP);
    const shown: (string | undefined)[] = [];
    for (let i = 0; i < 3; i++) {
        await adapter.advance(100);
        adapter.press(CH_UP, { repeat: true });
        await adapter.advance(0);
        shown.push(overlay(adapter));
    }
    assert.deepEqual(shown, ['7 Seven', '10 Ten', 'Arte']);
    await adapter.advance(300);
    assert.deepEqual(tuned(), ['ca']);
    // Back to the current channel: nothing to tune
    adapter.press(CH_UP);
    adapter.press(CH_DOWN);
    await adapter.advance(300);
    assert.deepEqual(tuned(), ['ca']);
});

test('Live TV: a number typed replaces a zap that waits, and the other way round; a zap is dropped when the player is left', async () => {
    const { adapter, tuned, sessions } = tv();
    adapter.press(CH_UP);
    adapter.press(55);
    await adapter.advance(1500);
    assert.deepEqual(tuned(), ['c7']);
    adapter.press(50);
    adapter.press(CH_UP);
    await adapter.advance(1500);
    assert.deepEqual(tuned(), ['c7', 'c10']);
    // The digit is dropped at once, a number typed then starts again
    adapter.press(50);
    adapter.press(CH_UP);
    adapter.press(55);
    await adapter.advance(0);
    assert.equal(overlay(adapter), '7');
    await adapter.advance(1500);
    adapter.press(CH_UP);
    await adapter.advance(0);
    adapter.location.hash = '#/home';
    const asked = sessions.count;
    await adapter.advance(300);
    assert.deepEqual(tuned(), ['c7', 'c10', 'c7']);
    // Before anything is asked to the server
    assert.equal(sessions.count, asked);
});

test('Live TV: a tune the server refuses leaves the previous channel the current one', async () => {
    const { adapter, tuned } = tv();
    const ajax = adapter.ApiClient!.ajax!;
    adapter.ApiClient!.ajax = async () => {
        throw new Error('HTTP 500');
    };
    await zap(adapter, CH_UP);
    assert.deepEqual(logged(adapter, 'warn'), ['Cannot change the channel']);
    adapter.ApiClient!.ajax = ajax;
    await zap(adapter, CH_UP);
    assert.deepEqual(tuned(), ['c51']);

    // Refused after another one was tuned: that one stays
    let refuse: (error: Error) => void = () => {};
    adapter.ApiClient!.ajax = () => new Promise((_, reject) => { refuse = reject; });
    await zap(adapter, CH_UP);
    adapter.ApiClient!.ajax = ajax;
    await zap(adapter, CH_UP);
    refuse(new Error('HTTP 500'));
    await adapter.advance(0);
    await zap(adapter, CH_UP);
    assert.deepEqual(tuned(), ['c51', 'c10', 'ca']);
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
    assert.deepEqual(dispatchedCodes(adapter), ['MediaTrackNext', 'Digit5']); // Channel - held: one item only
    assert.ok(adapter.press(53, { repeat: true }).defaultPrevented);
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
    await zap(single.adapter, CH_UP);
    assert.deepEqual(single.tuned(), []);

    // The channel is not in the list
    const missing = tv({ Id: 'other', Type: 'TvChannel' });
    await zap(missing.adapter, CH_UP);
    assert.deepEqual(logged(missing.adapter, 'warn'), ['Cannot change the channel']);

    // No Live TV in the API client, then no session for the tune
    const old = tv();
    delete old.adapter.ApiClient!.getLiveTvChannels;
    await zap(old.adapter, CH_UP);
    old.adapter.ApiClient!.getLiveTvChannels = async () => ({ Items: CHANNELS });
    const getSessions = old.adapter.ApiClient!.getSessions!;
    old.adapter.ApiClient!.getSessions = async () => [];
    old.adapter.press(49);
    old.adapter.press(48);
    await old.adapter.advance(1500);
    old.adapter.ApiClient!.getSessions = getSessions;
    await zap(old.adapter, CH_UP);
    assert.deepEqual(logged(old.adapter, 'warn'), ['Cannot change the channel', 'Cannot change the channel']);
    assert.deepEqual(old.tuned(), ['c51']); // from 2: 10 was not tuned
});

test('Live TV: in an open dialog or a text field, the keys are left to them', async () => {
    const { adapter, sessions } = tv(undefined, undefined, { html: '<div class="dialogContainer"><div class="dialog opened"></div></div>' });
    assert.ok(!adapter.press(CH_UP).defaultPrevented);
    assert.ok(!adapter.press(53).defaultPrevented);
    await adapter.advance(0);
    assert.equal(sessions.count, 0);
});

test('a channel that never started: the movie played instead has its keys once reported', async () => {
    const { adapter, media, tuned, report } = tv();
    await zap(adapter, CH_UP);
    // The tuner is taken: no report of the channel; a movie is played within the 20 s
    loadSource(media, 'http://thor/movie.mkv');
    report({ Id: 'm1', Type: 'Movie' });
    adapter.press(CH_UP);
    adapter.press(50);
    await adapter.advance(1500);
    assert.deepEqual(dispatchedCodes(adapter), ['MediaTrackNext', 'Digit2']);
    assert.deepEqual(tuned(), ['c51']);
});

test('Live TV: the report of the channel of the zap before is not another item', async () => {
    const { adapter, media, tuned, report } = tv();
    await zap(adapter, CH_UP);
    await zap(adapter, CH_UP);
    assert.deepEqual(tuned(), ['c51', 'c7']);
    loadSource(media, 'http://thor/live/2.ts');
    report(channel('c51')); // loaded late, the last channel comes next
    await zap(adapter, CH_UP);
    assert.deepEqual(tuned(), ['c51', 'c7', 'c10']);
});

test('a channel tuned is given up 3 s after the player is left, not when it comes back before', async () => {
    for (const [away, expected] of [[2999, []], [3000, ['MediaTrackNext']]] as const) {
        const { adapter, media, sessions } = tv();
        await adapter.advance(0);
        await zap(adapter, CH_UP);
        sessions.item = { Id: 'm1', Type: 'Movie' };
        adapter.location.hash = '#/home';
        (adapter.window.dispatchEvent as (event: FakeEvent) => boolean)(new FakeEvent('hashchange'));
        await adapter.advance(away);
        // jellyfin-web goes to its player with history.pushState: no hashchange event
        adapter.location.hash = '#/video';
        await adapter.advance(1000);
        // Before the report of the movie
        loadSource(media, 'http://thor/movie.mkv');
        adapter.press(CH_UP);
        await adapter.advance(3000);
        assert.deepEqual(dispatchedCodes(adapter), expected, String(away));
    }
});

test('Live TV: a digit held is typed once, before and after the item is known', async () => {
    const { adapter, tuned } = tv();
    for (const repeat of [false, true, true]) assert.ok(adapter.press(55, { repeat }).defaultPrevented);
    await adapter.advance(0);
    assert.equal(overlay(adapter), '7');
    assert.ok(adapter.press(55, { repeat: true }).defaultPrevented);
    await adapter.advance(1500);
    assert.deepEqual(tuned(), ['c7']);
    assert.deepEqual(dispatchedCodes(adapter), []);
});

test('Live TV: a keyboard whose digits already have their code types the channel too', async () => {
    const { adapter, tuned } = tv();
    assert.ok(adapter.press(55, { code: 'Digit7' }).defaultPrevented);
    await adapter.advance(1500);
    assert.deepEqual(tuned(), ['c7']);
    // On another video, jellyfin-web gets it as it is
    const movie = tv({ Id: 'm1', Type: 'Movie' });
    movie.adapter.press(53);
    await movie.adapter.advance(0);
    assert.ok(!movie.adapter.press(53, { code: 'Digit5' }).defaultPrevented);
});

test('Live TV: another server has its own channels', async () => {
    const { adapter, tuned, queries } = tv();
    await zap(adapter, CH_UP);
    assert.equal(queries.length, 1);
    adapter.ApiClient = { ...adapter.ApiClient! };
    await zap(adapter, CH_UP);
    assert.equal(queries.length, 2);
    assert.deepEqual(tuned(), ['c51', 'c7']);
});

test('a server that never answers: the first key goes to the player after 3 s, the ones pressed meanwhile are dropped', async () => {
    const { adapter, sessions } = tv(null);
    const api = adapter.ApiClient!;
    const getSessions = api.getSessions!;
    api.getSessions = () => new Promise(() => {});
    adapter.press(53);
    await adapter.advance(1000);
    for (const key of [54, 55, CH_UP]) adapter.press(key);
    await adapter.advance(1999);
    assert.deepEqual(dispatchedCodes(adapter), []);
    await adapter.advance(1);
    assert.deepEqual(dispatchedCodes(adapter), ['Digit5']);
    await adapter.advance(20_000);
    assert.deepEqual(dispatchedCodes(adapter), ['Digit5']);
    // The server is back: the next key works
    api.getSessions = getSessions;
    adapter.press(CH_UP);
    await adapter.advance(0);
    assert.deepEqual(dispatchedCodes(adapter), ['Digit5', 'MediaTrackNext']);
    assert.equal(sessions.count, 1);
});

test('Live TV: a channel list that never comes is given up after 10 s, the keys pressed meanwhile are dropped', async () => {
    const { adapter, tuned } = tv();
    const api = adapter.ApiClient!;
    const getLiveTvChannels = api.getLiveTvChannels!;
    api.getLiveTvChannels = () => new Promise(() => {});
    adapter.press(CH_UP);
    await adapter.advance(5000);
    adapter.press(CH_UP);
    api.getLiveTvChannels = getLiveTvChannels;
    await adapter.advance(10_000);
    assert.deepEqual(tuned(), []);
    assert.deepEqual(logged(adapter, 'warn'), ['Cannot change the channel']);
    await zap(adapter, CH_UP);
    assert.deepEqual(tuned(), ['c51']);
});

test('a key that waited for the server is dropped when the player was left, plays another video or shows a dialog since', async () => {
    const leave: ((adapter: Adapter, media: FakeMedia) => void)[] = [
        (adapter) => { adapter.location.hash = '#/home'; },
        (_, media) => { media.currentSrc = 'http://thor/Videos/2/stream'; },
        (adapter) => { (adapter.document as unknown as { body: { innerHTML: string } }).body.innerHTML += '<div class="dialogContainer"><div class="dialog opened"></div></div>'; }
    ];
    for (const change of leave) {
        const { adapter, media } = tv(null);
        const api = adapter.ApiClient!;
        let answer: (sessions: []) => void = () => {};
        api.getSessions = () => new Promise((resolve) => { answer = resolve; });
        adapter.press(53);
        await adapter.advance(500);
        change(adapter, media);
        answer([]);
        await adapter.advance(0);
        assert.deepEqual(dispatchedCodes(adapter), []);
    }
});

test('a video reported without a stream of a tuner, with a known end, gets its keys at once, without the server', async () => {
    const { adapter, media, sessions } = tv({ Id: 'movie', Type: 'Movie' });
    media.duration = 6000;
    adapter.press(53);
    assert.deepEqual(dispatchedCodes(adapter), ['Digit5']);
    assert.equal(sessions.count, 0);
    // A stream of a tuner, or without an end: the server tells
    for (const [LiveStreamId, duration] of [['live1', 6000], [undefined, Infinity]] as const) {
        const live = tv();
        live.adapter.ApiClient!.reportPlaybackStart!({ ItemId: 'c2', LiveStreamId });
        live.media.duration = duration;
        live.adapter.press(CH_UP);
        await live.adapter.advance(0);
        assert.deepEqual(dispatchedCodes(live.adapter), []);
        assert.equal(live.sessions.count, 1);
    }
});

test('Live TV: a digit that waited for the server is not typed over the page the player was left for', async () => {
    const { adapter, tuned } = tv();
    const api = adapter.ApiClient!;
    const getSessions = api.getSessions!.bind(api);
    api.getSessions = async (options) => {
        await new Promise((resolve) => { (adapter.window.setTimeout as typeof setTimeout)(resolve, 500); });
        return getSessions(options);
    };
    adapter.press(55);
    await adapter.advance(400);
    adapter.location.hash = '#/home';
    await adapter.advance(100);
    assert.equal(overlay(adapter), overlay(tv().adapter));
    await adapter.advance(5000);
    assert.deepEqual(tuned(), []);
});

/** The server answers each getSessions of the app when the test says so */
function slowSessions(adapter: Adapter): (() => void)[] {
    const api = adapter.ApiClient!;
    const getSessions = api.getSessions!.bind(api);
    const answers: (() => void)[] = [];
    api.getSessions = async (options) => {
        const sessions = await getSessions(options);
        await new Promise<void>((resolve) => { answers.push(resolve); });
        return sessions;
    };
    return answers;
}

test('Live TV: two channels tuned on a slow server, only the last one is asked, whatever the order of the answers', async () => {
    for (const order of [[0, 1], [1, 0]]) {
        const { adapter, tuned } = tv();
        await zap(adapter, CH_UP);
        assert.deepEqual(tuned(), ['c51']);
        const answers = slowSessions(adapter);
        await zap(adapter, CH_UP);
        await zap(adapter, CH_UP);
        assert.equal(answers.length, 2);
        for (const index of order) {
            answers[index]!();
            await adapter.advance(0);
        }
        assert.deepEqual(tuned(), ['c51', 'c10']);
    }
});

test('Live TV: the player left while the server is waited for: the channel does not start over the page', async () => {
    const { adapter, tuned } = tv();
    await zap(adapter, CH_UP);
    const answers = slowSessions(adapter);
    await zap(adapter, CH_UP);
    adapter.location.hash = '#/home';
    answers[0]!();
    await adapter.advance(0);
    assert.deepEqual(tuned(), ['c51']);
    assert.deepEqual(logged(adapter, 'warn'), []);
});

// --- One command at a time: jellyfin-web loses the one that comes while it loads another ----------

const FAILED = 'The channel cannot be played, try again';
const toasts = (adapter: Adapter): string[] => [...adapter.document.querySelectorAll('.tizenToast')].map((toast) => toast.textContent?.replace(/^[^]*}/, '') ?? '');

test('Live TV: channels asked while another one loads wait for its source, only the last one is played', async () => {
    const player = tv();
    const { adapter, media, tuned } = player;
    // The player stops, then the tuner takes its time
    player.onCommand = () => media.empty();
    await zap(adapter, CH_UP);
    await zap(adapter, CH_UP);
    await adapter.advance(5000);
    await zap(adapter, CH_UP);
    assert.equal(overlay(adapter), '10 Ten');
    // Longer than the time a channel has to load: the keys still go on from the last one asked
    await adapter.advance(25_000);
    await zap(adapter, CH_UP);
    assert.equal(overlay(adapter), 'Arte');
    assert.deepEqual(tuned(), ['c51']);
    loadSource(media, 'http://thor/live/c51');
    await adapter.advance(200);
    assert.deepEqual(tuned(), ['c51', 'ca']);
    await adapter.advance(60_000);
    assert.deepEqual(tuned(), ['c51', 'ca']);
});

test('Live TV: the player left, or ended on an error, while a channel waits for the one before', async () => {
    const left = tv();
    left.onCommand = () => left.media.empty();
    await zap(left.adapter, CH_UP);
    await zap(left.adapter, CH_UP);
    left.adapter.location.hash = '#/home';
    await left.adapter.advance(200);
    loadSource(left.media, 'http://thor/live/c51');
    await left.adapter.advance(60_000);
    assert.deepEqual(left.tuned(), ['c51']);
    assert.deepEqual(toasts(left.adapter), []);

    // The first channel cannot be played: jellyfin-web removes its player, the next one starts at once
    const failed = tv();
    failed.onCommand = () => failed.media.empty();
    await zap(failed.adapter, CH_UP);
    await zap(failed.adapter, CH_UP);
    failed.media.remove();
    await failed.adapter.advance(200);
    assert.deepEqual(failed.tuned(), ['c51', 'c7']);
});

test('Live TV: a channel the server cannot deliver yet (back from a standby) is asked again every 8 s, 3 times', async () => {
    const player = tv();
    const { adapter, media, tuned, sessions } = player;
    player.onCommand = () => {};
    await zap(adapter, CH_UP);
    await adapter.advance(7999);
    assert.deepEqual(tuned(), ['c51']);
    await adapter.advance(1);
    assert.deepEqual(tuned(), ['c51', 'c51']);
    // Delivered
    loadSource(media, 'http://thor/live/c51');
    await adapter.advance(60_000);
    assert.deepEqual(tuned(), ['c51', 'c51']);
    assert.deepEqual(toasts(adapter), []);

    const lost = tv();
    lost.onCommand = () => {};
    await zap(lost.adapter, CH_UP);
    await lost.adapter.advance(23_999);
    assert.deepEqual(lost.tuned(), ['c51', 'c51', 'c51']);
    assert.deepEqual(toasts(lost.adapter), []);
    await lost.adapter.advance(1);
    assert.deepEqual(toasts(lost.adapter), [FAILED]);
    // The previous one is the current one again
    await zap(lost.adapter, CH_DOWN);
    assert.equal(lost.tuned().at(-1), 'cx');
    assert.ok(sessions.count > 0);

    // The app hidden meanwhile: not asked again in the background
    const hidden = tv();
    hidden.onCommand = () => {};
    await zap(hidden.adapter, CH_UP);
    hidden.adapter.setHidden(true);
    await hidden.adapter.advance(60_000);
    assert.deepEqual(hidden.tuned(), ['c51']);
});

test('Live TV: a channel the server refuses says so, in the player only', async () => {
    for (const [hash, expected] of [['#/video', [FAILED]], ['#/home', []]] as const) {
        const { adapter } = tv();
        let refuse: (error: Error) => void = () => {};
        adapter.ApiClient!.ajax = () => new Promise((_, reject) => { refuse = reject; });
        await zap(adapter, CH_UP);
        adapter.location.hash = hash;
        refuse(new Error('HTTP 500'));
        await adapter.advance(0);
        assert.deepEqual(toasts(adapter), expected);
    }
});
