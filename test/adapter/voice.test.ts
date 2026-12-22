/**
 * Voice control (src/voice.ts): the voice assistant of the TV (webapis.voiceinteraction) drives the
 * player of jellyfin-web, through its media keys and the position of the video.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { type Adapter, type AjaxRequest, type FakeMedia, type FakeSession, loadAdapter, logged, type Page, TIZEN_10 } from '../helpers/adapter.ts';

/** A TV playing a video in the player of jellyfin-web, at 100 s of 600 s */
function player(page: Page = {}): { adapter: Adapter; media: FakeMedia } {
    const adapter = loadAdapter(TIZEN_10, { voice: true, hash: '#/video', medias: 1, ...page });
    const media = adapter.medias[0]!;
    media.currentSrc = 'http://thor/jellyfin/Videos/1/stream';
    media.duration = 600;
    media.setTime(100);
    return { adapter, media };
}

/** The keys jellyfin-web got from the adapter (synthetic keydown events) */
const sentKeys = (adapter: Adapter): string[] => adapter.calls.keydowns.filter((key) => !key.trusted).map((key) => key.code);

test('the adapter listens to the voice assistant, the player state in the player only', () => {
    const { adapter, media } = player();
    assert.equal(adapter.voiceListening, true);
    assert.equal(adapter.voice('onupdatestate'), 'Player');
    assert.equal(adapter.voice('onrequestcontentcontext'), '[]');
    adapter.location.hash = '#/home';
    assert.equal(adapter.voice('onupdatestate'), 'None');
    adapter.location.hash = '#/video';
    media.currentSrc = '';
    assert.equal(adapter.voice('onupdatestate'), 'None');
});

test('a stopped player still in its page: not a video, though Chromium keeps its currentSrc', () => {
    const { adapter, media } = player();
    media.empty();
    assert.notEqual(media.currentSrc, '');
    assert.equal(adapter.voice('onupdatestate'), 'None');
    assert.equal(adapter.voice('onskipforward', 30), false);
    assert.equal(adapter.voice('onplay'), false);
    assert.deepEqual(media.seeks, []);
    assert.deepEqual(sentKeys(adapter), []);
    // The next video, before its first frame
    media.currentSrc = 'http://thor/jellyfin/Videos/2/stream';
    assert.equal(adapter.voice('onupdatestate'), 'Player');
});

test('play, pause, stop, exit, fast forward and rewind are the media keys of jellyfin-web', () => {
    const { adapter } = player();
    for (const name of ['onplay', 'onpause', 'onstop', 'onexit', 'onfastforward', 'onrewind']) assert.equal(adapter.voice(name), true, name);
    assert.deepEqual(sentKeys(adapter), ['MediaPlay', 'Pause', 'MediaStop', 'MediaStop', 'MediaFastForward', 'MediaRewind']);
});

test('skip forward and back by the seconds said, within the video; a position; restart', () => {
    const { adapter, media } = player();
    assert.equal(adapter.voice('onskipforward', 30), true);
    assert.equal(adapter.voice('onskipbackward', '45'), true);
    assert.equal(adapter.voice('onskipbackward', 1800), true);
    assert.equal(adapter.voice('onskipforward', 9000), true);
    assert.equal(adapter.voice('onsetplayposition', 4800), true);
    assert.equal(adapter.voice('onsetplayposition', 120), true);
    assert.deepEqual(media.seeks, [130, 85, 0, 600, 600, 120]);
});

test('start over: from 0, played when it was paused', async () => {
    const { adapter, media } = player();
    assert.equal(adapter.voice('onrestart'), true);
    assert.deepEqual(media.seeks, [0]);
    assert.deepEqual(sentKeys(adapter), ['MediaPlay']);
    await media.play();
    adapter.voice('onrestart');
    assert.deepEqual(media.seeks, [0, 0]);
    assert.deepEqual(sentKeys(adapter), ['MediaPlay']);
});

test('a position without a known duration is not capped', () => {
    const { adapter, media } = player();
    media.duration = NaN;
    adapter.voice('onskipforward', 900);
    assert.deepEqual(media.seeks, [1000]);
});

test('an offset or a position that is not a number is left to the TV', () => {
    const { adapter, media } = player();
    for (const value of [undefined, '', 'abc', -5, Infinity, null]) {
        assert.equal(adapter.voice('onskipforward', value), false, String(value));
        assert.equal(adapter.voice('onsetplayposition', value), false, String(value));
    }
    assert.deepEqual(media.seeks, []);
});

test('outside the player, the player commands are left to the TV', () => {
    const { adapter, media } = player({ hash: '#/home' });
    for (const name of ['onplay', 'onpause', 'onstop', 'onrestart']) assert.equal(adapter.voice(name), false, name);
    assert.equal(adapter.voice('onskipforward', 30), false);
    assert.equal(adapter.voice('onsetplayposition', 30), false);
    assert.deepEqual(sentKeys(adapter), []);
    assert.deepEqual(media.seeks, []);
});

/** The server of jellyfin-web: the session of the app, with its subtitle tracks, and the commands sent */
function server(adapter: Adapter, session: Partial<FakeSession> = {}, fail = false): AjaxRequest[] {
    const commands: AjaxRequest[] = [];
    const streams = [{ Type: 'Audio', Index: 1 }, { Type: 'Subtitle', Index: 3 }, { Type: 'Subtitle', Index: 5, IsDefault: true }];
    adapter.ApiClient = {
        deviceId: () => 'tv',
        getSessions: async (query) => (query.deviceId === 'tv' ? [{ Id: 's1', NowPlayingItem: { MediaStreams: streams }, PlayState: { SubtitleStreamIndex: -1 }, ...session }] : []),
        getUrl: (name) => 'http://thor/' + name,
        ajax: async (request) => {
            if (fail) throw new Error('offline');
            commands.push(request);
        }
    };
    return commands;
}

const sentIndexes = (commands: AjaxRequest[]): string[] => commands.map((request) => {
    assert.equal(request.type, 'POST');
    assert.equal(request.url, 'http://thor/Sessions/s1/Command');
    assert.equal(request.contentType, 'application/json');
    const body = JSON.parse(request.data!) as { Name: string; Arguments: { Index: string } };
    assert.equal(body.Name, 'SetSubtitleStreamIndex');
    return body.Arguments.Index;
});

test('subtitles on: the default track, by a command of the server to the app; off: -1', async () => {
    for (const [mode, expected] of [['MEDIA_FUNCTION_ON', ['5']], ['on', ['5']], ['MEDIA_FUNCTION_OFF', ['-1']], ['off', ['-1']]] as const) {
        const { adapter } = player();
        const commands = server(adapter);
        assert.equal(adapter.voice('onchangesubtitlemode', mode), true);
        await adapter.advance(0);
        assert.deepEqual(sentIndexes(commands), expected, mode);
    }
});

test('subtitles on: the first track without a default one; a track already on is kept', async () => {
    const first = player().adapter;
    const firstCommands = server(first, { NowPlayingItem: { MediaStreams: [{ Type: 'Audio', Index: 1 }, { Type: 'Subtitle', Index: 3 }, { Type: 'Subtitle', Index: 4 }] } });
    first.voice('onchangesubtitlemode', 'on');
    await first.advance(0);
    assert.deepEqual(sentIndexes(firstCommands), ['3']);

    const kept = player().adapter;
    const keptCommands = server(kept, { PlayState: { SubtitleStreamIndex: 3 } });
    kept.voice('onchangesubtitlemode', 'on');
    kept.voice('onchangesubtitlemode', 'off');
    await kept.advance(0);
    assert.deepEqual(sentIndexes(keptCommands), ['-1']);
});

test('subtitles on: a track of index 0 is a track, to turn on or already on', async () => {
    const streams = [{ Type: 'Subtitle', Index: 0 }, { Type: 'Audio', Index: 1 }];
    const off = player().adapter;
    const sent = server(off, { NowPlayingItem: { MediaStreams: streams } });
    off.voice('onchangesubtitlemode', 'on');
    await off.advance(0);
    assert.deepEqual(sentIndexes(sent), ['0']);

    const on = player().adapter;
    const kept = server(on, { NowPlayingItem: { MediaStreams: streams }, PlayState: { SubtitleStreamIndex: 0 } });
    on.voice('onchangesubtitlemode', 'on');
    await on.advance(0);
    assert.deepEqual(kept, []);
});

test('subtitles on without a track: nothing sent, logged with the debug logs', async () => {
    const { adapter } = player({ storage: { tizenDebug: 'true' } });
    const commands = server(adapter, { NowPlayingItem: { MediaStreams: [{ Type: 'Audio', Index: 1 }] } });
    adapter.voice('onchangesubtitlemode', 'on');
    await adapter.advance(0);
    assert.deepEqual(commands, []);
    assert.ok(logged(adapter, 'log').includes('[tizen] voice: no subtitle track'));
});

test('subtitles without a session or a server: a warning', async () => {
    const { adapter } = player();
    server(adapter, {}, true);
    adapter.voice('onchangesubtitlemode', 'off');
    await adapter.advance(0);
    const lost = player().adapter;
    lost.ApiClient = { deviceId: () => 'tv', getSessions: async () => [] };
    lost.voice('onchangesubtitlemode', 'off');
    await lost.advance(0);
    assert.deepEqual([...logged(adapter, 'warn'), ...logged(lost, 'warn')], ['Cannot change the subtitles', 'Cannot change the subtitles']);
});

test('subtitles without jellyfin-web signed in, or outside the player: left to the TV', () => {
    assert.equal(player().adapter.voice('onchangesubtitlemode', 'on'), false);
    const home = player({ hash: '#/home' }).adapter;
    const commands = server(home);
    assert.equal(home.voice('onchangesubtitlemode', 'on'), false);
    assert.deepEqual(commands, []);
});

test('next and previous chapter: the chapter buttons of the player, when it shows them', () => {
    const { adapter } = player({ html: '<button class="btnPreviousChapter"></button><button class="btnNextChapter"></button>' });
    const clicks: string[] = [];
    for (const name of ['btnPreviousChapter', 'btnNextChapter']) adapter.document.querySelector('.' + name)!.addEventListener('click', () => clicks.push(name));
    assert.equal(adapter.voice('onnavigation', 'NAV_NEXT'), true);
    assert.equal(adapter.voice('onnavigation', 'NAV_PREVIOUS'), true);
    assert.equal(adapter.voice('onnavigation', 'NAV_UP'), false);
    assert.equal(adapter.voice('onnavigation'), false);
    assert.deepEqual(clicks, ['btnNextChapter', 'btnPreviousChapter']);

    adapter.document.querySelector('.btnNextChapter')!.classList.add('hide');
    assert.equal(adapter.voice('onnavigation', 'NAV_NEXT'), false);
    adapter.location.hash = '#/home';
    assert.equal(adapter.voice('onnavigation', 'NAV_PREVIOUS'), false);
    assert.deepEqual(clicks, ['btnNextChapter', 'btnPreviousChapter']);
});

/** A card of jellyfin-web as the tests use it */
interface Card {
    className: string;
    focus(): void;
    setAttribute(name: string, value: string): void;
    getAttribute(name: string): string | null;
    addEventListener(type: string, listener: () => void): void;
    getBoundingClientRect: () => Rect;
}
interface Rect { left: number; top: number; right: number; bottom: number; width: number; height: number }
/** An item of the content context the TV gets */
interface VoiceContentItem { positionX: number; positionY: number; title: string; alias: string[]; bFocused: boolean }

/** Cards of jellyfin-web laid out on a 1920 x 1080 screen: [title, left, top] (linkedom has no layout) */
function cards(adapter: Adapter, layout: readonly (readonly [string, number, number])[]): Card[] {
    adapter.window.innerWidth = 1920;
    adapter.window.innerHeight = 1080;
    return layout.map(([title, left, top]) => {
        const card = adapter.document.createElement('button') as unknown as Card;
        card.className = 'card';
        if (title) card.setAttribute('aria-label', title);
        card.getBoundingClientRect = () => ({ left, top, right: left + 200, bottom: top + 300, width: 200, height: 300 });
        (adapter.document.body as unknown as { append(node: unknown): void }).append(card);
        return card;
    });
}

const clicked = (cardList: readonly Card[]): string[] => {
    const titles: string[] = [];
    for (const card of cardList) card.addEventListener('click', () => titles.push(card.getAttribute('aria-label') ?? ''));
    return titles;
};

test('the cards on the screen for the assistant: in rows from the top, left to right, the focused one', () => {
    const { adapter } = player({ hash: '#/home' });
    const list = cards(adapter, [['Dune', 400, 100], ['Alien', 100, 100], ['Heat', 100, 500], ['', 700, 100], ['Below', 100, 1200], ['Left', -300, 100]]);
    list[2]!.focus();
    const items = JSON.parse(adapter.voice('onrequestcontentcontext') as string) as VoiceContentItem[];
    assert.deepEqual(items, [
        { positionX: 1, positionY: 1, title: 'Alien', alias: [], bFocused: false },
        { positionX: 2, positionY: 1, title: 'Dune', alias: [], bFocused: false },
        { positionX: 1, positionY: 2, title: 'Heat', alias: [], bFocused: true }
    ]);
});

test('the content context is built by the API of the TV when it has it', () => {
    const { adapter } = player({ hash: '#/home' });
    cards(adapter, [['Dune', 100, 100]]);
    const voice = (adapter.window.webapis as { voiceinteraction: Record<string, unknown> }).voiceinteraction;
    const built: unknown[] = [];
    // A method of the API: it needs its object
    voice.buildVoiceInteractionContentContextResponse = function (this: unknown, items: unknown): string {
        if (this !== voice) throw new TypeError('Illegal invocation');
        built.push(items);
        return 'built';
    };
    assert.equal(adapter.voice('onrequestcontentcontext'), 'built');
    assert.equal((built[0] as VoiceContentItem[])[0]!.title, 'Dune');
});

test('"the second one": in the row of the focused card, else the first row; -1 the last, 0 the focused one', () => {
    const { adapter } = player({ hash: '#/home' });
    const list = cards(adapter, [['A1', 100, 100], ['A2', 400, 100], ['A3', 700, 100], ['B1', 100, 500], ['B2', 400, 500]]);
    const titles = clicked(list);
    assert.equal(adapter.voice('onselection', 2), true);
    assert.equal(adapter.voice('onselection', -1), true);
    list[3]!.focus();
    assert.equal(adapter.voice('onselection', '2'), true);
    list[3]!.focus();
    assert.equal(adapter.voice('onselection', 0), true);
    // null and '' are not 0
    for (const position of [3, -3, 1.5, 'x', '', null, undefined]) assert.equal(adapter.voice('onselection', position), false, String(position));
    assert.deepEqual(titles, ['A2', 'A3', 'B2', 'B1']);
});

test('"this one" (0) without a focused card on the screen: left to the TV', () => {
    const { adapter } = player({ hash: '#/home', html: '<button id="other"></button>' });
    const list = cards(adapter, [['A1', 100, 100], ['Below', 100, 1200]]);
    const titles = clicked(list);
    assert.equal(adapter.voice('onselection', 0), false);
    adapter.document.querySelector('#other')!.focus();
    assert.equal(adapter.voice('onselection', 0), false);
    list[1]!.focus();
    assert.equal(adapter.voice('onselection', 0), false);
    assert.deepEqual(titles, []);
});

test('a title on the screen: same words without accents or case, else the first that contains them', () => {
    const { adapter } = player({ hash: '#/home' });
    const titles = clicked(cards(adapter, [['Amélie', 100, 100], ['Dune: Part Two', 400, 100], ['Dune', 700, 100]]));
    assert.equal(adapter.voice('ontitleselection', 'amelie'), true);
    assert.equal(adapter.voice('ontitleselection', 'DUNE'), true);
    assert.equal(adapter.voice('ontitleselection', 'part two'), true);
    for (const title of ['Heat', '', ' : ', undefined]) assert.equal(adapter.voice('ontitleselection', title), false, String(title));
    assert.deepEqual(titles, ['Amélie', 'Dune', 'Dune: Part Two']);
});

test('nothing on the screen: no item, no selection', () => {
    const { adapter } = player({ hash: '#/home' });
    assert.equal(adapter.voice('onrequestcontentcontext'), '[]');
    assert.equal(adapter.voice('onselection', 1), false);
    assert.equal(adapter.voice('ontitleselection', 'Dune'), false);
});

test('next and previous episode: the track buttons of the player, in the player only', () => {
    const { adapter } = player({ html: '<button class="btnPreviousTrack"></button><button class="btnNextTrack"></button>' });
    const clicks: string[] = [];
    for (const name of ['btnPreviousTrack', 'btnNextTrack']) adapter.document.querySelector('.' + name)!.addEventListener('click', () => clicks.push(name));
    assert.equal(adapter.voice('onchangenexttrack'), true);
    assert.equal(adapter.voice('onchangeprevioustrack'), true);
    adapter.location.hash = '#/home';
    assert.equal(adapter.voice('onchangenexttrack'), false);
    assert.equal(adapter.voice('onchangeprevioustrack'), false);
    assert.deepEqual(clicks, ['btnNextTrack', 'btnPreviousTrack']);
});

test('search: the search page of jellyfin-web with the words, anywhere', () => {
    const { adapter } = player({ hash: '#/home' });
    assert.equal(adapter.voice('onsearchterm', 'origin', '  Dune: Part Two '), true);
    assert.equal(adapter.location.hash, '#/search?query=Dune%3A%20Part%20Two');
    for (const term of ['', '  ', undefined, 42]) assert.equal(adapter.voice('onsearchterm', 'origin', term), false);
});

test('each command is logged with the debug logs, handled or left to the TV', () => {
    const { adapter } = player({ storage: { tizenDebug: 'true' } });
    adapter.voice('onpause');
    adapter.voice('onskipforward', 'x');
    assert.ok(logged(adapter, 'log').includes('[tizen] voice: onpause [] handled'));
    assert.ok(logged(adapter, 'log').includes('[tizen] voice: onskipforward ["x"] left to the TV'));
});

test('turned off in the Tizen settings, without the API or its privileges: no voice control', () => {
    const off = player({ storage: { 'tizen.voiceControl': 'false' } }).adapter;
    assert.equal(off.voiceListening, false);
    assert.equal(off.voice('onplay'), undefined);

    assert.equal(player({ voice: false }).adapter.voice('onplay'), undefined);

    const refused = player({ voice: 'throw' }).adapter;
    assert.equal(refused.voiceListening, false);
    assert.deepEqual(logged(refused, 'warn'), ['Voice control not available']);
    assert.deepEqual(refused.calls.errors, []);
});

/** The texts of a card under its image */
function addTexts(card: Card, ...texts: string[]): void {
    (card as unknown as { innerHTML: string }).innerHTML = texts.map((text) => `<div class="cardText">${text}</div>`).join('');
}

test('a card is found by its other texts: the series of an episode, in the row of the focused card first', () => {
    const { adapter } = player({ hash: '#/home' });
    const list = cards(adapter, [['Good News About Hell', 100, 100], ['Half Loop', 100, 500], ['Severance', 400, 500], ['Heat', 700, 500]]);
    addTexts(list[0]!, 'Severance', 'Good News About Hell', ' ');
    addTexts(list[1]!, 'Severance', 'Severance');
    const items = JSON.parse(adapter.voice('onrequestcontentcontext') as string) as VoiceContentItem[];
    assert.deepEqual(items.map((item) => item.alias), [['Severance'], ['Severance'], [], []]);

    const titles = clicked(list);
    assert.equal(adapter.voice('ontitleselection', 'severance'), true); // the title first
    list[2]!.setAttribute('aria-label', 'Alien');
    list[0]!.focus();
    assert.equal(adapter.voice('ontitleselection', 'severance'), true);
    list[3]!.focus();
    assert.equal(adapter.voice('ontitleselection', 'severance'), true); // the row of Heat
    assert.equal(adapter.voice('ontitleselection', 'sever'), true);
    assert.deepEqual(titles, ['Severance', 'Good News About Hell', 'Half Loop', 'Half Loop']);
});
