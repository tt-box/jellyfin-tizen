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
    assert.equal(JSON.stringify(adapter.voice('onrequestcontentcontext')), '[]');
    adapter.location.hash = '#/home';
    assert.equal(adapter.voice('onupdatestate'), 'None');
    adapter.location.hash = '#/video';
    media.currentSrc = '';
    assert.equal(adapter.voice('onupdatestate'), 'None');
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
