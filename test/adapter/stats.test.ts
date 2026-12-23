/**
 * Playback statistics (src/stats.ts): the Info key in the video player shows and hides an overlay
 * with the play method of the server, the source, the stream, the bitrate and the decoder.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { type Adapter, type DomElement, type FakeMedia, type FakeSession, flush, isPopoverOpen, loadAdapter, logged, type Page, receivedKeys, SERVER, TIZEN_10 } from '../helpers/adapter.ts';

const KEY_INFO = 457;

const HEVC = { Type: 'Video', Codec: 'hevc', Width: 3840, Height: 2160, BitRate: 45200000, VideoRangeType: 'HDR10' };
const DIRECT_PLAY: FakeSession = {
    Id: 'session1',
    PlayState: { PlayMethod: 'DirectPlay' },
    NowPlayingItem: { MediaStreams: [{ Type: 'Audio', Codec: 'eac3' }, HEVC] },
    // A conversion info left from an earlier playback: not for a direct play
    TranscodingInfo: { VideoCodec: 'h264', Bitrate: 1000000, TranscodeReasons: ['ContainerNotSupported'] }
};
const TRANSCODE: FakeSession = {
    Id: 'session1',
    PlayState: { PlayMethod: 'Transcode' },
    NowPlayingItem: { MediaStreams: [HEVC] },
    TranscodingInfo: {
        VideoCodec: 'h264', AudioCodec: 'aac', Width: 1920, Height: 1080, Bitrate: 20000000, IsVideoDirect: false, IsAudioDirect: false,
        TranscodeReasons: ['VideoCodecNotSupported', 'AudioCodecNotSupported']
    }
};
const DIRECT_STREAM: FakeSession = {
    Id: 'session1',
    PlayState: { PlayMethod: 'DirectStream' },
    NowPlayingItem: { MediaStreams: [HEVC] },
    TranscodingInfo: { AudioCodec: 'aac', IsVideoDirect: true, IsAudioDirect: false, TranscodeReasons: [] }
};

interface Player {
    adapter: Adapter;
    media: FakeMedia;
    queries: Record<string, string>[];
}

/**
 * A 4K video playing in the player of jellyfin-web, at 100 s, buffered to 130.5 s; the server
 * answers the sessions in turn (the last one again)
 */
function player(sessions: FakeSession[] = [DIRECT_PLAY], page: Page = {}): Player {
    const adapter = loadAdapter(TIZEN_10, { hash: '#/video', medias: 1, ...page });
    const media = adapter.medias[0]!;
    media.currentSrc = SERVER + '/Videos/1/stream';
    media.setTime(100);
    media.videoWidth = 3840;
    media.videoHeight = 2160;
    media.bufferedRanges = [[0, 50], [90, 130.5]];
    media.frames = { dropped: 24, total: 48000 };
    const queries: Record<string, string>[] = [];
    adapter.ApiClient = {
        deviceId: () => 'dev',
        getSessions: async (query) => {
            queries.push({ ...query });
            return adapter.inRealm([sessions.length > 1 ? sessions.shift()! : sessions[0]!]);
        }
    };
    return { adapter, media, queries };
}

const overlay = (adapter: Adapter) => adapter.document.querySelector('.tizenStats');
const text = (element: { textContent: string | null } | null): string => element?.textContent ?? '';

/** The values of the overlay, by row */
const stats = (adapter: Adapter): Record<string, string> => Object.fromEntries([...adapter.document.querySelectorAll('.tizenStats dd')]
    .map((value) => [value.getAttribute('data-stat'), text(value)]));
const labels = (adapter: Adapter): string[] => [...adapter.document.querySelectorAll('.tizenStats dt')].map(text);

/** Info, then the answer of the server */
async function open(adapter: Adapter): Promise<void> {
    assert.ok(adapter.press(KEY_INFO).defaultPrevented);
    await flush();
}

test('Info held toggles the statistics once', async () => {
    const { adapter } = player();
    await open(adapter);
    for (let i = 0; i < 3; i++) {
        assert.ok(adapter.press(KEY_INFO, { repeat: true }).defaultPrevented);
        assert.ok(overlay(adapter));
    }
    assert.deepEqual(receivedKeys(adapter), []);
});

test('Info in the player shows the statistics of a direct play, in a manual popover; Info again hides it', async () => {
    const { adapter, queries } = player();
    const timers = adapter.clock.pending;
    await open(adapter);
    assert.equal(adapter.clock.pending, timers + 1);
    const element = overlay(adapter)!;
    assert.equal(element.getAttribute('popover'), 'manual');
    assert.equal(isPopoverOpen(element), true);
    assert.equal(element.getAttribute('lang'), 'en');
    assert.equal(text(element.querySelector('h2')), 'Playback statistics');
    assert.ok(text(element.querySelector('style')).includes('.tizenStats{'));
    assert.deepEqual(queries, [{ deviceId: 'dev' }]);
    assert.deepEqual(labels(adapter), ['Play method', 'Source', 'Bitrate', 'Decoded', 'Dropped frames', 'Buffer ahead']);
    assert.deepEqual(stats(adapter), {
        method: 'Direct play',
        source: 'HEVC 3840×2160 HDR10',
        bitrate: '45.2 Mb/s',
        decoded: '3840×2160',
        frames: '24 / 48000 (0.05%)',
        buffer: '30.5 s'
    });

    // The key does not reach jellyfin-web (no OSD)
    assert.ok(adapter.press(KEY_INFO).defaultPrevented);
    assert.equal(isPopoverOpen(element), false);
    assert.equal(overlay(adapter), null);
    assert.deepEqual(receivedKeys(adapter), []);
    // Its timer is stopped: no more requests
    assert.equal(adapter.clock.pending, timers);
    await adapter.advance(10000);
    await flush();
    assert.equal(queries.length, 1);
});

test('a transcode: its reasons, the stream the server sends and its bitrate', async () => {
    const { adapter } = player([TRANSCODE]);
    await open(adapter);
    assert.deepEqual(labels(adapter), ['Play method', 'Conversion reasons', 'Source', 'Stream', 'Bitrate', 'Decoded', 'Dropped frames', 'Buffer ahead']);
    const values = stats(adapter);
    assert.equal(values.method, 'Transcode');
    assert.equal(values.reasons, 'VideoCodecNotSupported, AudioCodecNotSupported');
    assert.equal(values.stream, 'H264 1920×1080 · AAC');
    assert.equal(values.bitrate, '20.0 Mb/s');
});

test('a direct stream: the copied video, no reasons, the bitrate of the source', async () => {
    const { adapter } = player([DIRECT_STREAM]);
    await open(adapter);
    const values = stats(adapter);
    assert.equal(values.method, 'Direct stream (remux)');
    assert.equal(values.reasons, undefined);
    assert.equal(values.stream, 'copied · AAC');
    assert.equal(values.bitrate, '45.2 Mb/s');
});

test('refreshed every second, the session read every 5 s only', async () => {
    const { adapter, media, queries } = player([DIRECT_PLAY, TRANSCODE]);
    await open(adapter);
    media.setTime(110);
    media.frames = { dropped: 30, total: 48500 };
    await adapter.advance(1000);
    assert.equal(stats(adapter).buffer, '20.5 s');
    assert.equal(stats(adapter).frames, '30 / 48500 (0.06%)');
    await adapter.advance(3000);
    await flush();
    assert.equal(queries.length, 1);
    assert.equal(stats(adapter).method, 'Direct play');
    await adapter.advance(1000);
    await flush();
    assert.equal(queries.length, 2);
    assert.equal(stats(adapter).method, 'Transcode');
});

test('one request at a time: a slow server is not asked again meanwhile', async () => {
    const { adapter, queries } = player();
    let answer: (sessions: FakeSession[]) => void = () => {};
    adapter.ApiClient!.getSessions = (query) => {
        queries.push({ ...query });
        return new Promise((resolve) => { answer = resolve; });
    };
    await open(adapter);
    await adapter.advance(9000);
    assert.equal(queries.length, 1);
    assert.equal(stats(adapter).method, '—');
    answer(adapter.inRealm([TRANSCODE]));
    await flush();
    assert.equal(stats(adapter).method, 'Transcode');
    // The next read, at its time (10 s)
    await adapter.advance(5000);
    await flush();
    assert.equal(queries.length, 2);
});

test('hidden by itself when the player stops or leaves the page; an answer after the close shows nothing', async () => {
    const { adapter, media, queries } = player();
    const timers = adapter.clock.pending;
    await open(adapter);
    media.currentSrc = '';
    await adapter.advance(1000);
    assert.equal(overlay(adapter), null);
    assert.equal(adapter.clock.pending, timers);

    media.currentSrc = SERVER + '/Videos/1/stream';
    await open(adapter);
    adapter.location.hash = '#/details?id=1';
    await adapter.advance(1000);
    assert.equal(overlay(adapter), null);

    // Shown and hidden before the server answers
    adapter.location.hash = '#/video';
    adapter.press(KEY_INFO);
    adapter.press(KEY_INFO);
    await flush();
    assert.equal(overlay(adapter), null);
    assert.equal(queries.length, 3);
});

test('what the server or the TV does not tell is a dash; a failing server keeps the last session', async () => {
    const { adapter, media } = player([{ Id: 'session1' }], { storage: { tizenDebug: 'true' } });
    media.videoWidth = 0;
    media.frames = null;
    media.bufferedRanges = [];
    await open(adapter);
    assert.deepEqual(stats(adapter), { method: '—', source: '—', bitrate: '—', decoded: '—', frames: '—', buffer: '0.0 s' });

    const { adapter: failing } = player();
    await open(failing);
    failing.ApiClient!.getSessions = () => Promise.reject(new Error('network'));
    await failing.advance(5000);
    await flush();
    assert.equal(stats(failing).method, 'Direct play');

    const { adapter: signedOut } = player([DIRECT_PLAY], { storage: { tizenDebug: 'true' } });
    signedOut.ApiClient = undefined;
    await open(signedOut);
    assert.equal(stats(signedOut).method, '—');
    assert.equal(stats(signedOut).buffer, '30.5 s');
});

test('a failing session is in the debug logs', async () => {
    const { adapter } = player([DIRECT_PLAY], { storage: { tizenDebug: 'true' } });
    adapter.ApiClient!.getSessions = () => Promise.reject(new Error('network'));
    await open(adapter);
    assert.ok(logged(adapter, 'log').includes('[tizen] stats: no session'));
    assert.equal(stats(adapter).method, '—');
});

test('Info goes to jellyfin-web without a video, in a dialog or in a text field', () => {
    const { adapter, media } = player();
    adapter.document.body.insertAdjacentHTML('beforeend', '<div class="dialogContainer"><div class="dialog opened"></div></div>');
    assert.ok(!adapter.press(KEY_INFO).defaultPrevented);
    adapter.document.querySelector('.dialogContainer')!.remove();
    adapter.document.body.insertAdjacentHTML('beforeend', '<input id="field" type="text">');
    adapter.document.querySelector('#field')!.focus();
    assert.ok(!adapter.press(KEY_INFO).defaultPrevented);
    adapter.document.querySelector('#field')!.blur();
    media.currentSrc = '';
    assert.ok(!adapter.press(KEY_INFO).defaultPrevented);
    assert.equal(overlay(adapter), null);
    assert.deepEqual(receivedKeys(adapter), [KEY_INFO, KEY_INFO, KEY_INFO]);
});

test('in French', async () => {
    const { adapter } = player([DIRECT_STREAM]);
    (adapter.document as unknown as { documentElement: DomElement }).documentElement.setAttribute('lang', 'fr');
    await open(adapter);
    assert.equal(overlay(adapter)!.getAttribute('lang'), 'fr');
    assert.equal(text(overlay(adapter)!.querySelector('h2')), 'Statistiques de lecture');
    assert.deepEqual(labels(adapter), ['Méthode de lecture', 'Source', 'Flux', 'Débit', 'Décodé', 'Images perdues', 'Tampon']);
    assert.equal(stats(adapter).method, 'Flux direct (remux)');
    assert.equal(stats(adapter).stream, 'copié · AAC');
    assert.equal(stats(adapter).bitrate, '45,2 Mbit/s');
    assert.equal(stats(adapter).frames, '24 / 48000 (0,05 %)');
    assert.equal(stats(adapter).buffer, '30,5 s');
});

test('a popover that cannot show: no overlay, a warning, the player goes on', async () => {
    const { adapter } = player();
    const {prototype} = (adapter.window.HTMLElement as { prototype: Record<string, unknown> });
    const {showPopover} = prototype;
    prototype.showPopover = () => {
        throw new Error('NotSupportedError');
    };
    try {
        assert.ok(adapter.press(KEY_INFO).defaultPrevented);
    } finally {
        prototype.showPopover = showPopover;
    }
    assert.equal(overlay(adapter), null);
    assert.deepEqual(logged(adapter, 'warn'), ['Cannot show the playback statistics']);
    await adapter.advance(2000);
    // Info again tries again
    await open(adapter);
    assert.ok(overlay(adapter));
});

test('a server that never answers is asked again after 10 s', async () => {
    const { adapter, queries } = player();
    adapter.ApiClient!.getSessions = (query) => {
        queries.push({ ...query });
        return new Promise(() => {});
    };
    await open(adapter);
    await adapter.advance(9000);
    assert.equal(queries.length, 1);
    await adapter.advance(6000);
    assert.equal(queries.length, 2);
});
