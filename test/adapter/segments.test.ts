/**
 * Media segments (src/segments.ts): the intro, credits, recap, preview or commercial the video of
 * the player is in is skipped with the Green key, and a message says so when one starts.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { type Adapter, type AjaxRequest, FakeEvent, type FakeMedia, loadAdapter, logged, type Page, TIZEN_10 } from '../helpers/adapter.ts';

const ITEM = '2472f7a8b82333bb09cdbb4867b36f86';
const STREAM = 'http://thor/jellyfin/Videos/' + ITEM + '/stream.mkv?Static=true';
const KEY_GREEN = 404;
const TICKS = 10_000_000;

/** The segments of the server: an intro 10-70 s and the credits from 550 s */
const SEGMENTS = {
    Items: [
        { Type: 'Intro', StartTicks: 10 * TICKS, EndTicks: 70 * TICKS },
        { Type: 'Outro', StartTicks: 550 * TICKS, EndTicks: 700 * TICKS }
    ]
};

interface Player { adapter: Adapter; media: FakeMedia; requests: AjaxRequest[] }

/** A TV playing a video of 600 s in the player of jellyfin-web, at 0 s, signed in to a server with segments */
function player(page: Page = {}, answer: unknown = SEGMENTS, fail = false, error: unknown = { status: 404 }): Player {
    const adapter = loadAdapter(TIZEN_10, { hash: '#/video', medias: 1, html: '<button class="btnAudio"></button>', ...page });
    const media = adapter.medias[0]!;
    const requests: AjaxRequest[] = [];
    media.currentSrc = STREAM;
    media.duration = 600;
    adapter.ApiClient = {
        getUrl: (name) => 'http://thor/jellyfin/' + name,
        ajax: async (request) => {
            requests.push(request);
            if (fail) throw error;
            return adapter.inRealm(answer);
        }
    };
    return { adapter, media, requests };
}

/** The player moves to a position: its position events, the segments of a new item asked at the first one */
async function playAt(adapter: Adapter, media: FakeMedia, seconds: number): Promise<void> {
    media.setTime(seconds);
    media.fire('timeupdate');
    await adapter.advance(0);
}

/** The first positions of an item: the segments arrive between them */
async function startAt(adapter: Adapter, media: FakeMedia, seconds: number): Promise<void> {
    await playAt(adapter, media, seconds);
    assert.deepEqual(messages(adapter), []);
    await playAt(adapter, media, seconds);
}

/** The texts of the messages shown */
const messages = (adapter: Adapter): string[] => [...adapter.document.querySelectorAll('.tizenToast')].map((toast) => toast.textContent?.replace(/^[^]*}/, '') ?? '');

/** The clicks on the audio button: the action of Green in the Tizen settings */
function audioClicks(adapter: Adapter): string[] {
    const clicks: string[] = [];
    adapter.document.querySelector('.btnAudio')!.addEventListener('click', () => clicks.push('btnAudio'));
    return clicks;
}

test('the segments of the item are asked once, at its first position', async () => {
    const { adapter, media, requests } = player();
    await playAt(adapter, media, 1);
    await playAt(adapter, media, 2);
    assert.deepEqual(requests.map((request) => [request.type, request.url, request.dataType]), [['GET', 'http://thor/jellyfin/MediaSegments/' + ITEM, 'json']]);
});

test('a segment that starts shows which key skips it, once, and again when entered again', async () => {
    const { adapter, media } = player();
    await playAt(adapter, media, 5);
    assert.deepEqual(messages(adapter), []);
    await playAt(adapter, media, 10);
    assert.deepEqual(messages(adapter), ['Skip intro: Green key']);
    await playAt(adapter, media, 11);
    assert.equal(messages(adapter).length, 1);
    await playAt(adapter, media, 70);
    await adapter.advance(5000);
    assert.deepEqual(messages(adapter), []);
    await playAt(adapter, media, 30);
    assert.deepEqual(messages(adapter), ['Skip intro: Green key']);
});

test('Green in a segment seeks to its end, capped at the end of the video, instead of its action', async () => {
    const { adapter, media } = player();
    const clicks = audioClicks(adapter);
    await playAt(adapter, media, 30);
    assert.ok(adapter.press(KEY_GREEN).defaultPrevented);
    assert.deepEqual(media.seeks, [70]);
    await playAt(adapter, media, 560);
    adapter.press(KEY_GREEN);
    assert.deepEqual(media.seeks, [70, 600]);
    assert.deepEqual(clicks, []);
});

test('Green held in a segment skips it, without its action after the skip', async () => {
    const { adapter, media } = player();
    const clicks = audioClicks(adapter);
    await playAt(adapter, media, 30);
    adapter.press(KEY_GREEN);
    for (let i = 0; i < 3; i++) assert.ok(adapter.press(KEY_GREEN, { repeat: true }).defaultPrevented);
    assert.deepEqual(media.seeks, [70]);
    assert.deepEqual(clicks, []);
});

test('Green outside a segment keeps its action, at the end of a segment too', async () => {
    const { adapter, media } = player();
    const clicks = audioClicks(adapter);
    await playAt(adapter, media, 9.99);
    adapter.press(KEY_GREEN);
    await playAt(adapter, media, 70);
    adapter.press(KEY_GREEN);
    assert.deepEqual(media.seeks, []);
    assert.deepEqual(clicks, ['btnAudio', 'btnAudio']);
});

test('a dialog of jellyfin-web, another key or a key of a script do not skip', async () => {
    const { adapter, media } = player({ html: '<button class="btnAudio"></button><div class="dialogContainer"><div class="dialog opened"></div></div>' });
    await playAt(adapter, media, 30);
    adapter.press(KEY_GREEN);
    adapter.document.querySelector('.dialogContainer')!.remove();
    adapter.press(403);
    adapter.press(KEY_GREEN, { trusted: false });
    assert.deepEqual(media.seeks, []);
    adapter.press(KEY_GREEN);
    assert.deepEqual(media.seeks, [70]);
});

test('each segment type in English and French; unknown segments are not skipped', async () => {
    const types: [string, string, string][] = [
        ['Intro', 'Skip intro: Green key', "Passer l'intro : touche verte"],
        ['Outro', 'Skip credits: Green key', 'Passer le générique : touche verte'],
        ['Recap', 'Skip recap: Green key', 'Passer le résumé : touche verte'],
        ['Preview', 'Skip preview: Green key', "Passer l'aperçu : touche verte"],
        ['Commercial', 'Skip commercial: Green key', 'Passer la publicité : touche verte']
    ];
    for (const [type, en, fr] of types) {
        for (const [lang, expected] of [['en', en], ['fr-FR', fr]]) {
            const { adapter, media } = player({}, { Items: [{ Type: type, StartTicks: 0, EndTicks: 20 * TICKS }] });
            adapter.document.querySelector('html')!.setAttribute('lang', lang!);
            await startAt(adapter, media, 1);
            assert.deepEqual(messages(adapter), [expected], type + ' ' + lang);
        }
    }
    const { adapter, media } = player({}, { Items: [{ Type: 'Unknown', StartTicks: 0, EndTicks: 20 * TICKS }] });
    await playAt(adapter, media, 1);
    adapter.press(KEY_GREEN);
    assert.deepEqual(messages(adapter), []);
    assert.deepEqual(media.seeks, []);
});

test('malformed segments are left out, the others kept', async () => {
    const answer = {
        Items: [null, { Type: 'Intro', StartTicks: 0, EndTicks: 0 }, { Type: 'Intro', StartTicks: '0', EndTicks: 20 * TICKS }, { Type: 'Intro', StartTicks: 0, EndTicks: String(20 * TICKS) },
            { Type: 'Intro', StartTicks: 0 }, { Type: 5, StartTicks: 0, EndTicks: 20 * TICKS }, { Type: 'Recap', StartTicks: 30 * TICKS, EndTicks: 40 * TICKS }]
    };
    const { adapter, media } = player({}, answer);
    await playAt(adapter, media, 0);
    adapter.press(KEY_GREEN);
    assert.deepEqual(media.seeks, []);
    await playAt(adapter, media, 35);
    adapter.press(KEY_GREEN);
    assert.deepEqual(media.seeks, [40]);
});

test('no segments, or a 404: asked again at the next playback only, the server may have found them since', async () => {
    for (const fail of [false, true]) {
        const { adapter, media, requests } = player({}, { Items: [] }, fail);
        await playAt(adapter, media, 30);
        await playAt(adapter, media, 31);
        assert.equal(requests.length, 1);
        adapter.ApiClient!.ajax = async (request) => {
            requests.push(request);
            return adapter.inRealm(SEGMENTS);
        };
        // Not a playback of the player
        adapter.addMedia('audio').fire('loadstart');
        await playAt(adapter, media, 32);
        assert.equal(requests.length, 1);
        media.fire('loadstart');
        await startAt(adapter, media, 30);
        assert.equal(requests.length, 2);
        assert.deepEqual(messages(adapter), ['Skip intro: Green key']);
        // Known now: not at the next one
        media.fire('loadstart');
        await playAt(adapter, media, 31);
        assert.equal(requests.length, 2);
    }
});

test('a server without segments changes nothing and is not asked again', async () => {
    for (const [answer, fail] of [[{ Items: [] }, false], [{}, false], [null, false], [SEGMENTS, true]] as const) {
        const { adapter, media, requests } = player({}, answer, fail);
        const clicks = audioClicks(adapter);
        await playAt(adapter, media, 30);
        await playAt(adapter, media, 31);
        adapter.press(KEY_GREEN);
        assert.equal(requests.length, 1);
        assert.deepEqual(messages(adapter), []);
        assert.deepEqual(media.seeks, []);
        assert.deepEqual(clicks, ['btnAudio']);
        await adapter.advance(600_000);
        await playAt(adapter, media, 32);
        assert.equal(requests.length, 1);
    }
});

test('after a network or server error, the segments are asked again after 10 s', async () => {
    for (const error of [new TypeError('Failed to fetch'), { status: 500 }, undefined]) {
        const { adapter, media, requests } = player({}, SEGMENTS, true, error ?? null);
        const failing = adapter.ApiClient!.ajax!;
        await playAt(adapter, media, 30);
        await adapter.advance(9999);
        await playAt(adapter, media, 31);
        assert.equal(requests.length, 1);
        adapter.ApiClient!.ajax = async (request) => {
            await failing(request).catch(() => {});
            return adapter.inRealm(SEGMENTS);
        };
        await adapter.advance(1);
        await startAt(adapter, media, 32);
        assert.equal(requests.length, 2);
        assert.deepEqual(messages(adapter), ['Skip intro: Green key']);
        await adapter.advance(600_000);
        await playAt(adapter, media, 33);
        assert.equal(requests.length, 2);
    }
});

test('a server that keeps failing is asked less and less, every 5 min at last', async () => {
    const { adapter, media, requests } = player({}, SEGMENTS, true, { status: 503 });
    await playAt(adapter, media, 30);
    let count = 1;
    for (const seconds of [10, 20, 40, 80, 160, 300, 300]) {
        await adapter.advance(seconds * 1000 - 1);
        await playAt(adapter, media, 30);
        assert.equal(requests.length, count, seconds + ' s');
        await adapter.advance(1);
        await playAt(adapter, media, 30);
        assert.equal(requests.length, ++count, seconds + ' s');
    }
});

test('signed out: nothing asked, asked at a position once signed in', async () => {
    const { adapter, media, requests } = player();
    const api = adapter.ApiClient;
    adapter.ApiClient = undefined;
    await playAt(adapter, media, 30);
    assert.deepEqual(messages(adapter), []);
    adapter.ApiClient = api;
    await startAt(adapter, media, 31);
    assert.equal(requests.length, 1);
    assert.deepEqual(messages(adapter), ['Skip intro: Green key']);
});

test('another item has its own segments; a stream of the server by HLS too', async () => {
    const { adapter, media, requests } = player();
    await startAt(adapter, media, 30);
    media.currentSrc = 'http://thor/jellyfin/videos/aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee/master.m3u8?MediaSourceId=abc';
    await playAt(adapter, media, 30);
    await playAt(adapter, media, 30);
    assert.deepEqual(requests.map((request) => request.url), ['http://thor/jellyfin/MediaSegments/' + ITEM, 'http://thor/jellyfin/MediaSegments/aaaaaaaabbbbccccddddeeeeeeeeeeee']);
    // A new item in the same segment: its message too
    assert.equal(messages(adapter).length, 2);
});

test('only the video of the player: other pages, sources and medias are ignored', async () => {
    for (const src of ['', 'not a url', 'http://thor/music/song.mp3']) {
        const { adapter, media, requests } = player();
        media.currentSrc = src;
        await playAt(adapter, media, 30);
        adapter.press(KEY_GREEN);
        assert.deepEqual(requests, [], src);
        assert.deepEqual(media.seeks, []);
    }
    const home = player({ hash: '#/home' });
    await playAt(home.adapter, home.media, 30);
    assert.deepEqual(home.requests, []);

    const { adapter, media, requests } = player();
    const audio = adapter.addMedia('audio');
    audio.currentSrc = STREAM;
    audio.fire('timeupdate');
    adapter.document.body.dispatchEvent(new FakeEvent('timeupdate'));
    await adapter.advance(0);
    assert.deepEqual(requests, []);
    await playAt(adapter, media, 30);
    assert.equal(requests.length, 1);
});

test('the segments and the skips are in the debug logs', async () => {
    const { adapter, media } = player({ storage: { tizenDebug: 'true' } });
    await playAt(adapter, media, 30);
    adapter.press(KEY_GREEN);
    assert.ok(logged(adapter, 'log').includes('[tizen] segments of ' + ITEM + ': Intro, Outro'));
    assert.ok(logged(adapter, 'log').includes('[tizen] skipping the segment Intro'));
    const failing = player({ storage: { tizenDebug: 'true' } }, SEGMENTS, true);
    await playAt(failing.adapter, failing.media, 30);
    assert.ok(logged(failing.adapter, 'log').includes('[tizen] no segments for ' + ITEM));
});

test('a version of a movie has its own segments: the media source of the stream, as jellyfin-web', async () => {
    const version = 'aaaabbbbccccddddeeeeffff00001111';
    for (const name of ['MediaSourceId', 'mediaSourceId']) {
        const { adapter, media, requests } = player();
        media.currentSrc = STREAM + '&' + name + '=' + version;
        await startAt(adapter, media, 30);
        assert.deepEqual(requests.map((request) => request.url), ['http://thor/jellyfin/MediaSegments/' + version]);
        assert.equal(messages(adapter).length, 1);
    }
});

test('the next episode, in a segment that starts at the same time: its message too', async () => {
    const { adapter, media } = player();
    await startAt(adapter, media, 30);
    assert.equal(messages(adapter).length, 1);
    // Its segments already known: no position outside a segment between both
    media.currentSrc = STREAM.replace(ITEM, 'b'.repeat(32));
    await playAt(adapter, media, 5);
    media.currentSrc = STREAM;
    await playAt(adapter, media, 30);
    assert.equal(messages(adapter).length, 2);
    media.currentSrc = STREAM.replace(ITEM, 'b'.repeat(32));
    await playAt(adapter, media, 30);
    assert.equal(messages(adapter).length, 3);
});

test('Green held does not skip the segment that follows; pressed again, it does', async () => {
    const { adapter, media } = player({}, { Items: [
        { Type: 'Recap', StartTicks: 0, EndTicks: 60 * TICKS },
        { Type: 'Intro', StartTicks: 60 * TICKS, EndTicks: 120 * TICKS }
    ] });
    await playAt(adapter, media, 30);
    adapter.press(KEY_GREEN);
    for (let i = 0; i < 3; i++) assert.ok(adapter.press(KEY_GREEN, { repeat: true }).defaultPrevented);
    assert.deepEqual(media.seeks, [60]);
    adapter.press(KEY_GREEN);
    assert.deepEqual(media.seeks, [60, 120]);
    // Pressed outside a segment: its repeats skip nothing when one starts
    media.setTime(130);
    adapter.press(KEY_GREEN);
    media.setTime(30);
    adapter.press(KEY_GREEN, { repeat: true });
    assert.deepEqual(media.seeks, [60, 120]);
});

test('a server that never answers: the segments are asked again', async () => {
    const { adapter, media, requests } = player();
    adapter.ApiClient!.ajax = (request) => {
        requests.push(request);
        return new Promise(() => {});
    };
    await playAt(adapter, media, 1);
    await adapter.advance(19_999);
    await playAt(adapter, media, 21);
    assert.equal(requests.length, 1);
    await adapter.advance(1);
    await playAt(adapter, media, 22);
    assert.equal(requests.length, 2);
});
