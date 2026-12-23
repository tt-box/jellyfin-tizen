import assert from 'node:assert/strict';
import { test } from 'node:test';
import { background, DIRECT_STREAM, FakeEvent, type FakeItem, flush, isPopoverOpen, ITEM, loadAdapter, logged, NEW_STREAM, playback, type Playback, POSITION, RESTART, SERVER, SERVER_STREAM, TIZEN_10 } from '../helpers/adapter.ts';

// --- Short background: Tizen pauses and resumes the media itself ---------------------------------

const WAITING = 'Restarting the playback, waiting for the server…';
const FAILED = 'The server does not answer: press Play to try again';

test('the playback resumes after a short background, at its position', async () => {
    const { adapter, media, requests } = playback({ src: SERVER_STREAM });
    await background(adapter, media, 10_000);
    assert.equal(media.paused, false);
    assert.equal(media.currentTime, POSITION);
    assert.deepEqual(media.seeks, []);
    assert.deepEqual(requests, []);
});

test('a pause less than 1.5 s before the hide is the one of Tizen (resumed), not from 1.5 s (the user\'s, kept)', async () => {
    const tizen = playback();
    await background(tizen.adapter, tizen.media, 10_000, { pausedBeforeHideMs: 1499 });
    assert.equal(tizen.media.paused, false);

    const user = playback();
    await background(user.adapter, user.media, 10_000, { pausedBeforeHideMs: 1500 });
    assert.equal(user.media.paused, true);
    assert.equal(user.media.plays, 1); // only the one of the playback
});

test('a media playing at the hide is paused by the adapter and resumed', () => {
    const adapter = loadAdapter(TIZEN_10, { medias: 1 });
    const [media] = adapter.medias;
    media!.play();

    adapter.setHidden(true);
    assert.equal(media!.paused, true);
    adapter.setHidden(false);
    assert.equal(media!.paused, false);
    assert.equal(media!.plays, 2);
});

test('a media paused long before the hide, or never played, is left alone', () => {
    const adapter = loadAdapter(TIZEN_10, { medias: 1 });
    const [media] = adapter.medias;
    adapter.setHidden(true);
    adapter.setHidden(false);
    assert.equal(media!.paused, true);
    assert.equal(media!.plays, 0);
    assert.deepEqual(media!.seeks, []);
});

test('the position is restored when the media moved more than 5 s away, not at 5 s', async () => {
    const moved = playback();
    await background(moved.adapter, moved.media, 10_000, { reloadedAt: POSITION - 5.5 });
    assert.deepEqual(moved.media.seeks, [POSITION]);

    const close = playback();
    await background(close.adapter, close.media, 10_000, { reloadedAt: POSITION - 5 });
    assert.deepEqual(close.media.seeks, []);
    assert.equal(close.media.currentTime, POSITION - 5);
});

test('the resume marks are removed from the media after the return', async () => {
    const { adapter, media } = playback();
    await background(adapter, media, 10_000);
    assert.equal(media.getAttribute('data-tizen-resume'), null);
    assert.equal(media.getAttribute('data-tizen-position'), null);
});

test('a refused play() after the return is logged, the media stays paused', async () => {
    const { adapter, media } = playback();
    media.failPlay = true;
    await background(adapter, media, 10_000);
    assert.equal(media.paused, true);
    assert.deepEqual(logged(adapter, 'warn'), ['Cannot resume the playback']);
});

// --- Long background: the server stopped its stream ----------------------------------------------

test('a direct play resumes at its position after a long background', async () => {
    const { adapter, media, requests } = playback({ src: DIRECT_STREAM });
    await background(adapter, media, 600_000);
    assert.equal(media.paused, false);
    assert.deepEqual(media.seeks, [POSITION]);
    assert.deepEqual(requests, []);
});

test('a server stream is played again from its position, with its streams, from 60 s of background, not before', async () => {
    const before = playback({ src: SERVER_STREAM });
    await background(before.adapter, before.media, 59_999);
    assert.deepEqual(before.requests, []);
    assert.equal(before.media.paused, false);

    const after = playback({ src: SERVER_STREAM });
    await background(after.adapter, after.media, 60_000);
    assert.deepEqual(after.requests, [RESTART]);
    assert.deepEqual(after.queries, [{ deviceId: 'dev' }]);
    assert.equal(after.media.paused, true); // until the new playback starts
});

test('Tizen plays the stopped stream before the app is visible: paused at once, only the new playback plays', async () => {
    const { adapter, media } = playback({ src: SERVER_STREAM, deliver: false });
    await background(adapter, media, 600_000, { resumedByTizen: true });
    assert.equal(media.paused, true);
    await adapter.advance(8 * 8_000 - 1); // while the command is sent again
    assert.equal(media.paused, true);
});

test('the streams of the last report are used: reportPlaybackStart too', async () => {
    const { adapter, media, requests } = playback({ src: SERVER_STREAM, report: 'reportPlaybackStart' });
    await background(adapter, media, 600_000);
    assert.deepEqual(requests, [RESTART]);
});

test('without a report of this item, the streams come from the URL, subtitles off', async () => {
    const { adapter, media, requests } = playback({ src: SERVER_STREAM, reportedItem: 'another-item' });
    await background(adapter, media, 600_000);
    assert.deepEqual(requests, ['Sessions/session1/Playing?playCommand=PlayNow&itemIds=' + ITEM + '&startPositionTicks=15380000000&mediaSourceId=abc&audioStreamIndex=1&subtitleStreamIndex=-1']);
});

test('a report with a dashed item id is the same item', async () => {
    const { adapter, media, requests } = playback({ src: SERVER_STREAM, reportedItem: '2472F7A8-B823-33BB-09CD-BB4867B36F86' });
    await background(adapter, media, 600_000);
    assert.deepEqual(requests, [RESTART]);
});

test('without a report, the streams of the server session are used when it plays this item', async () => {
    const PlayState = { MediaSourceId: 'src2', AudioStreamIndex: 2, SubtitleStreamIndex: 3 };
    const sessionStreams = 'Sessions/session1/Playing?playCommand=PlayNow&itemIds=' + ITEM + '&startPositionTicks=15380000000&mediaSourceId=src2&audioStreamIndex=2&subtitleStreamIndex=3';
    const urlStreams = 'Sessions/session1/Playing?playCommand=PlayNow&itemIds=' + ITEM + '&startPositionTicks=15380000000&mediaSourceId=abc&audioStreamIndex=1&subtitleStreamIndex=-1';

    for (const [session, expected] of [
        [{ Id: 'session1', NowPlayingItem: { Id: '2472f7a8-b823-33bb-09cd-bb4867b36f86' }, PlayState }, sessionStreams],
        [{ Id: 'session1', PlayState }, sessionStreams], // the session does not say which item
        [{ Id: 'session1', NowPlayingItem: { Id: 'another-item' }, PlayState }, urlStreams],
        [{ Id: 'session1', NowPlayingItem: { Id: ITEM }, PlayState: null }, urlStreams]
    ] as const) {
        const { adapter, media, requests } = playback({ src: SERVER_STREAM, reportedItem: 'another-item', sessions: [[session]] });
        await background(adapter, media, 600_000);
        assert.deepEqual(requests, [expected], JSON.stringify(session));
    }
});

test('no audio track known, from the session nor the URL: none is asked', async () => {
    const session = { Id: 'session1', NowPlayingItem: { Id: ITEM }, PlayState: { MediaSourceId: 'src2', AudioStreamIndex: null, SubtitleStreamIndex: 3 } };
    const { adapter, media, requests } = playback({ src: SERVER_STREAM.replace('&AudioStreamIndex=1', ''), reportedItem: 'another-item', sessions: [[session]] });
    await background(adapter, media, 600_000);
    assert.deepEqual(requests, ['Sessions/session1/Playing?playCommand=PlayNow&itemIds=' + ITEM + '&startPositionTicks=15380000000&mediaSourceId=src2&subtitleStreamIndex=3']);
});

test('the last report wins over the server session', async () => {
    const session = { Id: 'session1', NowPlayingItem: { Id: ITEM }, PlayState: { MediaSourceId: 'src2', AudioStreamIndex: 2, SubtitleStreamIndex: 3 } };
    const { adapter, media, requests } = playback({ src: SERVER_STREAM, sessions: [[session]] });
    await background(adapter, media, 600_000);
    assert.deepEqual(requests, [RESTART]);
});

test('a live TV stream is tuned again, without position nor media source', async () => {
    const { adapter, media, requests } = playback({ src: SERVER_STREAM + '&LiveStreamId=live1' });
    await background(adapter, media, 600_000);
    assert.deepEqual(requests, ['Sessions/session1/Playing?playCommand=PlayNow&itemIds=' + ITEM + '&audioStreamIndex=1&subtitleStreamIndex=5']);
});

test('a stream with an infinite duration is live TV too', async () => {
    const { adapter, media, requests } = playback({ src: SERVER_STREAM, duration: Infinity });
    await background(adapter, media, 600_000);
    assert.deepEqual(requests, ['Sessions/session1/Playing?playCommand=PlayNow&itemIds=' + ITEM + '&audioStreamIndex=1&subtitleStreamIndex=5']);
});

test('a stream at position 0 is only resumed', async () => {
    const { adapter, media, requests } = playback({ src: SERVER_STREAM });
    media.setTime(0);
    await background(adapter, media, 600_000);
    assert.deepEqual(requests, []);
    assert.equal(media.paused, false);
});

test('a stream of another server is not restarted through the current one', async () => {
    const { adapter, media, requests } = playback({ src: SERVER_STREAM.replace(SERVER, 'http://other/jellyfin') });
    await background(adapter, media, 600_000);
    assert.deepEqual(requests, []);
    assert.equal(media.paused, false);
    assert.deepEqual(logged(adapter, 'warn'), ['Cannot restart the playback']);
});

test('the current server is told by its origin and base path, not by the start of the URL', async () => {
    const restarted = async (src: string): Promise<boolean> => {
        const { adapter, media, requests } = playback({ src });
        await background(adapter, media, 600_000);
        return requests.length > 0;
    };
    // Same host on another port, a neighbour base path: other servers
    assert.equal(await restarted(SERVER_STREAM.replace('http://thor/', 'http://thor:8096/')), false);
    assert.equal(await restarted(SERVER_STREAM.replace(SERVER, SERVER + '2')), false);
    // The base path in another case: the same server
    assert.equal(await restarted(SERVER_STREAM.replace('/jellyfin/', '/JellyFin/')), true);
});

test('a restart given up keeps its last error as the cause', async () => {
    const { adapter, media } = playback({ src: SERVER_STREAM, sessions: Array.from({ length: 20 }, () => []) });
    await background(adapter, media, 600_000);
    await adapter.advance(20_000);
    const failure = adapter.calls.logs.find(([level, message]) => level === 'warn' && message === 'Cannot restart the playback')?.[2] as { message: string; cause?: { message: string } };
    assert.equal(failure.message, 'Restart failed');
    assert.equal(failure.cause?.message, 'No session for this device yet');
});

test('the restart waits for the server session to come back', async () => {
    const { adapter, media, requests } = playback({ src: SERVER_STREAM, sessions: [[], []] });
    await background(adapter, media, 600_000);
    await adapter.advance(4_999); // attempts at 0 and 2.5 s
    assert.deepEqual(requests, []);
    await adapter.advance(1);
    assert.deepEqual(requests, [RESTART]);
});

test('the restart waits for the network', async () => {
    const { adapter, media, requests } = playback({ src: SERVER_STREAM });
    adapter.navigator.onLine = false;
    await background(adapter, media, 600_000);
    await adapter.advance(5_000);
    assert.deepEqual(requests, []);

    adapter.navigator.onLine = true;
    (adapter.window.dispatchEvent as (event: FakeEvent) => boolean)(new FakeEvent('online'));
    await adapter.advance(0);
    assert.deepEqual(requests, [RESTART]);
});

test('an undelivered command is sent again, 8 times at most, then the playback stays paused', async () => {
    const { adapter, media, requests } = playback({ src: SERVER_STREAM, deliver: false });
    await background(adapter, media, 600_000);
    await adapter.advance(7 * 8_000);
    assert.equal(requests.length, 8);
    assert.equal(media.paused, true);

    await adapter.advance(7_999);
    assert.deepEqual(toasts(adapter), []);
    await adapter.advance(1);
    assert.equal(requests.length, 8);
    assert.deepEqual(toasts(adapter), [FAILED]);
    assert.equal(media.paused, true);
    assert.equal(logged(adapter, 'warn').filter((message) => message === 'The restart command was not delivered').length, 8);
});

test('the server never comes back: the playback stays paused, Play tries again, then restarts it', async () => {
    const { adapter, media, requests, queries } = playback({ src: SERVER_STREAM, sessions: Array.from({ length: 20 }, () => []) });
    await background(adapter, media, 600_000);
    await adapter.advance(19_999); // 8 attempts, 2.5 s apart, and the last wait
    assert.equal(media.paused, true);

    await adapter.advance(1);
    assert.deepEqual(requests, []);
    assert.equal(queries.length, 8);
    // Not the stopped stream, which would play another part
    assert.equal(media.paused, true);
    assert.deepEqual(toasts(adapter), [FAILED]);

    // Hidden and back: still paused, nothing sent
    await background(adapter, media, 600_000);
    await adapter.advance(30_000);
    assert.equal(queries.length, 8);
    assert.equal(media.paused, true);

    // 12 answers without a session are left
    void media.play();
    await adapter.advance(20_000);
    assert.equal(queries.length, 16);
    assert.deepEqual(toasts(adapter), [FAILED]);
    void media.play();
    await adapter.advance(10_000);
    assert.deepEqual(requests, [RESTART]);
});

test('sought after a failed restart: Play restarts from there', async () => {
    const { adapter, media, requests } = playback({ src: SERVER_STREAM, sessions: Array.from({ length: 8 }, () => []) });
    await background(adapter, media, 600_000);
    await adapter.advance(20_000);
    media.setTime(3000);
    void media.play();
    await adapter.advance(0);
    assert.equal(new URLSearchParams(requests[0]!.split('?')[1]).get('startPositionTicks'), String(3000 * 1e7));
});

test('sought while a restart that fails runs: Play restarts from there too', async () => {
    const { adapter, media, requests } = playback({ src: SERVER_STREAM, sessions: Array.from({ length: 8 }, () => []) });
    await background(adapter, media, 600_000);
    media.setTime(3000);
    await adapter.advance(20_000);
    void media.play();
    await adapter.advance(0);
    assert.equal(new URLSearchParams(requests[0]!.split('?')[1]).get('startPositionTicks'), String(3000 * 1e7));
});

test('a stream of another server cannot be restarted: it only resumes, without a message', async () => {
    const { adapter, media, requests } = playback({ src: SERVER_STREAM.replace('http://thor/', 'http://other/') });
    await background(adapter, media, 600_000);
    await adapter.advance(0);
    assert.deepEqual(requests, []);
    assert.equal(media.paused, false);
    assert.deepEqual(toasts(adapter), []);
});

test('jellyfin-web has no API client any more: the playback stays paused', async () => {
    const { adapter, media, requests } = playback({ src: SERVER_STREAM });
    adapter.ApiClient = undefined;
    await background(adapter, media, 600_000);
    await adapter.advance(20_000);
    assert.deepEqual(requests, []);
    assert.equal(media.paused, true);
});

test('the playback reports are hooked once per API client, and passed through', async () => {
    const adapter = loadAdapter(TIZEN_10, { medias: 1 });
    const [media] = adapter.medias;
    const reports: unknown[] = [];
    adapter.ApiClient = { reportPlaybackStart: (info) => { reports.push(info); return 'sent'; } };
    const original = adapter.ApiClient.reportPlaybackStart;
    media!.fire('playing');
    const hooked = adapter.ApiClient.reportPlaybackStart;
    assert.notEqual(hooked, original);
    media!.fire('playing');
    assert.equal(adapter.ApiClient.reportPlaybackStart, hooked); // not hooked twice
    assert.equal(adapter.ApiClient.reportPlaybackStart!({ ItemId: 'a' }), 'sent');
    adapter.ApiClient.reportPlaybackStart!({});
    // With the volume of the TV (src/volume.ts)
    assert.deepEqual(reports, [{ ItemId: 'a', VolumeLevel: 20, IsMuted: false }, { VolumeLevel: 20, IsMuted: false }]);

    // An API client without the reports (or not created yet) is left as it is
    const bare = {};
    adapter.ApiClient = bare;
    media!.fire('playing');
    assert.deepEqual(Object.keys(bare), []);
    adapter.ApiClient = undefined;
    media!.fire('playing');
    await flush();
    assert.deepEqual(adapter.calls.errors, []);
});

// --- Playback reports not seen (jellyfin-web reporting another way) -------------------------------

const reportWarnings = (adapter: ReturnType<typeof loadAdapter>): string[] => logged(adapter, 'warn').filter((message) => message.startsWith("No playback report captured after 30 s of playback"));

test('a playback without any report through ApiClient is warned once, after 30 s', async () => {
    const adapter = loadAdapter(TIZEN_10, { medias: 1 });
    const [media] = adapter.medias;
    media!.play();
    await adapter.advance(29_999);
    assert.deepEqual(reportWarnings(adapter), []);
    await adapter.advance(1);
    assert.equal(reportWarnings(adapter).length, 1);

    media!.pause();
    media!.play();
    await adapter.advance(60_000);
    assert.equal(reportWarnings(adapter).length, 1);
});

test('no report warning with reports, or when the playback stopped within 30 s', async () => {
    const reported = playback();
    await reported.adapter.advance(60_000);
    assert.deepEqual(reportWarnings(reported.adapter), []);

    const stopped = loadAdapter(TIZEN_10, { medias: 1 });
    stopped.medias[0]!.play();
    await stopped.advance(10_000);
    stopped.medias[0]!.pause();
    await stopped.advance(60_000);
    assert.deepEqual(reportWarnings(stopped), []);
});


// --- Restart given up, or not delivered -------------------------------------------------------------

test('a NaN duration (not known yet) is not live: the restart keeps the position and media source', async () => {
    const { adapter, media, requests } = playback({ src: SERVER_STREAM, duration: NaN });
    await background(adapter, media, 600_000);
    assert.deepEqual(requests, [RESTART]);
});

test('the app hidden again during the retries: no more commands, no resume', async () => {
    const { adapter, media, requests } = playback({ src: SERVER_STREAM, deliver: false });
    await background(adapter, media, 600_000);
    assert.equal(requests.length, 1);
    adapter.setHidden(true);
    await adapter.advance(120_000);
    assert.equal(requests.length, 1);
    assert.equal(media.paused, true);
    assert.equal(media.plays, 1);
    assert.deepEqual(logged(adapter, 'log').filter((message) => message.startsWith('Restart given up')).length, 1);
});

test('the app back after a restart given up: restarted then, from the same position', async () => {
    const { adapter, media, requests } = playback({ src: SERVER_STREAM, deliver: false });
    await background(adapter, media, 600_000);
    adapter.setHidden(true);
    await adapter.advance(120_000);
    // Tizen plays the media again just before the return, from its beginning
    media.setTime(0);
    void media.play();
    adapter.setHidden(false);
    await flush();
    assert.deepEqual(requests, [RESTART, RESTART]);
    assert.equal(media.paused, true);
});

test('hidden and back during the wait of a restart: it goes on, no second one beside it', async () => {
    const { adapter, media, requests } = playback({ src: SERVER_STREAM, deliver: false });
    await background(adapter, media, 600_000);
    await adapter.advance(1_000);
    await background(adapter, media, 1_000);
    void media.play(); // Play pressed meanwhile: the old stream is dead
    await flush();
    assert.equal(media.paused, true);
    await adapter.advance(5_999);
    assert.equal(requests.length, 1);
    await adapter.advance(1);
    assert.equal(requests.length, 2);
});

test('hidden during the last attempt: nothing plays in the background, restarted on the return', async () => {
    const { adapter, media, requests } = playback({ src: SERVER_STREAM, deliver: false });
    await background(adapter, media, 600_000);
    await adapter.advance(7 * 8_000);
    assert.equal(requests.length, 8);
    adapter.setHidden(true);
    await adapter.advance(120_000);
    assert.equal(media.paused, true);
    adapter.setHidden(false);
    await flush();
    assert.equal(requests.length, 9);
});

test('another source loaded before the return: the restart due is dropped', async () => {
    const { adapter, media, requests } = playback({ src: SERVER_STREAM, deliver: false });
    await background(adapter, media, 600_000);
    adapter.setHidden(true);
    await adapter.advance(120_000);
    media.currentSrc = DIRECT_STREAM;
    adapter.setHidden(false);
    void media.play();
    assert.equal(media.paused, false); // at once: not held for a restart
    await flush();
    assert.equal(requests.length, 1);
    assert.equal(media.paused, false);
});

// --- Paused by the user before the background -----------------------------------------------------

test('a server stream paused by the user before a long background is restarted when played, not on the return', async () => {
    const { adapter, media, requests } = playback({ src: SERVER_STREAM });
    await background(adapter, media, 600_000, { pausedBeforeHideMs: 2_000 });
    await adapter.advance(60_000);
    assert.deepEqual(requests, []);
    assert.equal(media.plays, 1);

    media.setTime(0); // reloaded by Tizen: not a seek of the user
    void media.play();
    assert.equal(media.paused, true); // the old stream is dead
    await flush();
    assert.deepEqual(requests, [RESTART]);
    void media.play(); // the new source
    await flush();
    assert.equal(media.paused, false);
    assert.deepEqual(requests, [RESTART]);
});

test('paused by the user, then a short background, a direct play or the restart turned off: Play only plays', async () => {
    for (const [src, away, storage] of [[SERVER_STREAM, 59_999, {}], [DIRECT_STREAM, 600_000, {}], [SERVER_STREAM, 600_000, { 'tizen.restartAfterBackground': 'false' }]] as const) {
        const { adapter, media, requests } = playback({ src, page: { storage } });
        await background(adapter, media, away, { pausedBeforeHideMs: 2_000 });
        assert.equal(media.paused, true);
        void media.play();
        await flush();
        assert.equal(media.paused, false);
        assert.deepEqual(requests, []);
    }
});

test('a server stream ended before a long background is only played again', async () => {
    const { adapter, media, requests } = playback({ src: SERVER_STREAM });
    media.finish();
    adapter.setHidden(true);
    await adapter.advance(600_000);
    adapter.setHidden(false);
    void media.play();
    await flush();
    assert.deepEqual(requests, []);
    assert.equal(media.paused, false);
});

test('paused by the user, then sought after the return: restarted from there', async () => {
    const { adapter, media, requests } = playback({ src: SERVER_STREAM });
    await background(adapter, media, 600_000, { pausedBeforeHideMs: 2_000 });
    media.setTime(2_000);
    void media.play();
    await flush();
    assert.deepEqual(requests, [RESTART.replace('15380000000', '20000000000')]);
});

test('played by the user, then hidden before the restart: restarted on the return', async () => {
    const { adapter, media, requests } = playback({ src: SERVER_STREAM, sessions: [[]] });
    await background(adapter, media, 600_000, { pausedBeforeHideMs: 2_000 });
    void media.play();
    await flush();
    await background(adapter, media, 10_000);
    assert.deepEqual(requests, [RESTART]);
});

// --- Command received, new source slow to load ----------------------------------------------------

test('the player stopped by the command: a source that takes 59 s to load gets no second command', async () => {
    const { adapter, media, requests } = playback({ src: SERVER_STREAM, onCommand: ({ media: player }) => player.empty() });
    await background(adapter, media, 600_000);
    await adapter.advance(59_000);
    assert.deepEqual(requests, [RESTART]);
    media.currentSrc = NEW_STREAM;
    media.fire('loadstart');
    await flush();
    assert.ok(adapter.document.querySelector('.tizenToast'));
    await adapter.advance(60_000);
    assert.deepEqual(requests, [RESTART]);
});

test('the player stopped and nothing loaded in 60 s: given up, without command nor resume', async () => {
    // As Chromium: currentSrc stays the one of the source removed
    const { adapter, media, requests } = playback({ src: SERVER_STREAM, onCommand: ({ media: player }) => player.fire('emptied') });
    await background(adapter, media, 600_000);
    await adapter.advance(59_999);
    assert.deepEqual(logged(adapter, 'log').filter((message) => message.startsWith('Restart given up')), []);
    await adapter.advance(1);
    assert.equal(logged(adapter, 'log').filter((message) => message.startsWith('Restart given up')).length, 1);
    await adapter.advance(60_000);
    assert.deepEqual(requests, [RESTART]);
    assert.equal(media.plays, 1);
});

test('the same source reloaded by Tizen, or another media emptied, is not a command received: sent again after 8 s', async () => {
    for (const onCommand of [
        ({ media }: Playback): void => {
            media.fire('emptied');
            media.fire('loadstart');
        },
        ({ adapter }: Playback): void => adapter.addMedia('audio').fire('emptied')
    ]) {
        const { adapter, media, requests } = playback({ src: SERVER_STREAM, onCommand });
        await background(adapter, media, 600_000);
        await adapter.advance(7_999);
        assert.equal(requests.length, 1);
        await adapter.advance(1);
        assert.equal(requests.length, 2);
    }
});

test('the player removed during the retries (Back): no more commands, no resume', async () => {
    const { adapter, media, requests } = playback({ src: SERVER_STREAM, deliver: false });
    await background(adapter, media, 600_000);
    media.remove();
    await adapter.advance(120_000);
    assert.equal(requests.length, 1);
    assert.equal(media.plays, 1);
});

test('another source played by the user during the retries: no command, no resume', async () => {
    const { adapter, media, requests, queries } = playback({ src: SERVER_STREAM, sessions: [[], [], [], []] });
    await background(adapter, media, 600_000);
    assert.equal(queries.length, 1);
    media.currentSrc = DIRECT_STREAM;
    await adapter.advance(120_000);
    assert.equal(queries.length, 1);
    assert.deepEqual(requests, []);
    assert.equal(media.plays, 1);
});

test('the app hidden while the session is fetched: the command is not sent', async () => {
    const { adapter, media, requests } = playback({ src: SERVER_STREAM });
    const api = adapter.ApiClient!;
    const getSessions = api.getSessions!;
    api.getSessions = (query) => {
        adapter.setHidden(true);
        return getSessions(query);
    };
    await background(adapter, media, 600_000);
    await adapter.advance(60_000);
    assert.deepEqual(requests, []);
    assert.equal(media.plays, 1);
});

test('a theme song loaded meanwhile, or the same source reloaded, is not the new playback', async () => {
    for (const onCommand of [
        ({ adapter }: Playback): void => {
            const theme = adapter.addMedia('audio');
            theme.currentSrc = SERVER + '/Audio/theme/stream.mp3';
            theme.fire('loadstart');
        },
        ({ media }: Playback): void => media.fire('loadstart'),
        ({ adapter }: Playback): void => void adapter.document.body.dispatchEvent(new FakeEvent('loadstart'))
    ]) {
        const { adapter, media, requests } = playback({ src: SERVER_STREAM, onCommand });
        await background(adapter, media, 600_000);
        await adapter.advance(7_999);
        assert.equal(requests.length, 1);
        await adapter.advance(1);
        assert.deepEqual(logged(adapter, 'warn'), ['The restart command was not delivered']);
    }
});

test('a restart is shown 4 s in a message over the page, in the language of jellyfin-web', async () => {
    for (const [lang, position, expected] of [['fr', POSITION, 'Lecture relancée à 25:38'], ['en', 3725, 'Playback restarted at 1:02:05'], ['en', 65, 'Playback restarted at 1:05']] as const) {
        const { adapter, media } = playback({ src: SERVER_STREAM });
        adapter.document.querySelector('html')!.setAttribute('lang', lang);
        media.setTime(position);
        await background(adapter, media, 600_000);
        const toast = adapter.document.querySelector('.tizenToast')!;
        assert.equal(toast.textContent?.replace(/^[^]*}/, ''), expected);
        assert.equal(toast.getAttribute('popover'), 'manual');
        assert.equal(toast.getAttribute('role'), 'status');
        assert.equal(isPopoverOpen(toast), true);
        await adapter.advance(3999);
        assert.equal(isPopoverOpen(toast), true);
        await adapter.advance(1);
        assert.equal(isPopoverOpen(toast), false);
        assert.equal(toast.isConnected, true); // fading out
        await adapter.advance(300);
        assert.equal(adapter.document.querySelector('.tizenToast'), null);
    }
});

test('no message when the restart fails or is given up', async () => {
    const { adapter, media } = playback({ src: SERVER_STREAM, deliver: false });
    await background(adapter, media, 600_000);
    await adapter.advance(60_000);
    assert.equal(adapter.document.querySelector('.tizenToast'), null);
});

test('a new video element of the player is the new playback', async () => {
    const { adapter, media, requests } = playback({
        src: SERVER_STREAM,
        onCommand: ({ adapter: page }) => {
            const video = page.addMedia('video');
            video.currentSrc = NEW_STREAM;
            video.fire('loadstart');
        }
    });
    await background(adapter, media, 600_000);
    await adapter.advance(60_000);
    assert.deepEqual(requests, [RESTART]);
    assert.deepEqual(logged(adapter, 'warn'), []);
});


test('each playback without reports is warned once, a reported one is not', async () => {
    const adapter = loadAdapter(TIZEN_10, { medias: 1 });
    const [media] = adapter.medias;
    media!.currentSrc = DIRECT_STREAM;
    media!.play();
    await adapter.advance(30_000);
    assert.equal(reportWarnings(adapter).length, 1);

    // Stopped (emptied), then another playback without reports
    media!.pause();
    media!.fire('emptied');
    media!.play();
    await adapter.advance(30_000);
    assert.equal(reportWarnings(adapter).length, 2);

    // Ended, then a reported playback
    media!.finish();
    adapter.ApiClient = { reportPlaybackProgress: () => {} };
    media!.play();
    adapter.ApiClient.reportPlaybackProgress!({ ItemId: ITEM });
    await adapter.advance(60_000);
    assert.equal(reportWarnings(adapter).length, 2);

    // A new source in the same element, without events in between, and no reports
    media!.currentSrc = SERVER_STREAM;
    media!.pause();
    media!.play();
    await adapter.advance(30_000);
    assert.equal(reportWarnings(adapter).length, 3);
});

test('a playback paused before 30 s is checked again from its next playing', async () => {
    const adapter = loadAdapter(TIZEN_10, { medias: 1 });
    const [media] = adapter.medias;
    media!.play();
    await adapter.advance(10_000);
    media!.pause();
    await adapter.advance(30_000); // the check at 30 s finds it paused
    assert.deepEqual(reportWarnings(adapter), []);

    media!.play();
    await adapter.advance(29_999);
    assert.deepEqual(reportWarnings(adapter), []);
    await adapter.advance(1);
    assert.equal(reportWarnings(adapter).length, 1);
});

test('an ended playback cancels its check: the next one is warned 30 s after its own start', async () => {
    const adapter = loadAdapter(TIZEN_10, { medias: 1 });
    const [media] = adapter.medias;
    media!.play();
    await adapter.advance(20_000);
    media!.finish();
    media!.play(); // played again at once
    await adapter.advance(29_999);
    assert.deepEqual(reportWarnings(adapter), []);
    await adapter.advance(1);
    assert.equal(reportWarnings(adapter).length, 1);
});

test('a playback ended before 30 s is not warned', async () => {
    const adapter = loadAdapter(TIZEN_10, { medias: 1 });
    const [media] = adapter.medias;
    media!.play();
    await adapter.advance(20_000);
    media!.finish();
    await adapter.advance(60_000);
    assert.deepEqual(reportWarnings(adapter), []);
    assert.equal(adapter.clock.pending, 0);
});

test('the wait for the new source removes its listener, whether it came or not', async () => {
    for (const deliver of [true, false]) {
        const { adapter, media } = playback({ src: SERVER_STREAM, deliver });
        // The captions listen to every loadstart of the page (document, capture)
        const listeners = (): number => adapter.listenerCount(adapter.document, 'loadstart') + adapter.listenerCount(adapter.document, 'emptied');
        const initial = listeners();
        const waitListeners = (): number => listeners() - initial;
        await background(adapter, media, 600_000);
        if (!deliver) {
            assert.equal(waitListeners(), 2, 'waiting');
            await adapter.advance(8 * 8_000); // the 8 commands, not delivered
        }
        assert.equal(waitListeners(), 0, String(deliver));
    }
});

// --- Restart: failing server calls ----------------------------------------------------------------

test('a failing getSessions is retried 2.5 s later', async () => {
    const { adapter, media, requests } = playback({ src: SERVER_STREAM });
    const api = adapter.ApiClient!;
    const getSessions = api.getSessions!;
    let failures = 2;
    api.getSessions = (query) => (failures-- > 0 ? Promise.reject(new Error('network')) : getSessions(query));
    await background(adapter, media, 600_000);
    await adapter.advance(4_999);
    assert.deepEqual(requests, []);
    await adapter.advance(1);
    assert.deepEqual(requests, [RESTART]);
    assert.deepEqual(logged(adapter, 'warn'), ['Cannot restart the playback yet', 'Cannot restart the playback yet']);
    assert.equal(media.plays, 1); // the new playback plays, not the old one
});

test('a rejected command is sent again 2.5 s later', async () => {
    const { adapter, media, requests } = playback({ src: SERVER_STREAM });
    const api = adapter.ApiClient!;
    const ajax = api.ajax!;
    let failures = 1;
    api.ajax = (request) => {
        if (failures-- <= 0) return ajax(request);
        requests.push('rejected');
        return Promise.reject(new Error('502 Bad Gateway'));
    };
    await background(adapter, media, 600_000);
    assert.deepEqual(requests, ['rejected']);
    await adapter.advance(2_499);
    assert.deepEqual(requests, ['rejected']);
    await adapter.advance(1);
    assert.deepEqual(requests, ['rejected', RESTART]);
    assert.deepEqual(logged(adapter, 'warn'), ['Cannot restart the playback yet']);
    assert.equal(media.plays, 1);
});

test('the player removed while the server session is not back yet: no command, no resume', async () => {
    const { adapter, media, requests, queries } = playback({ src: SERVER_STREAM, sessions: [[], [], [], []] });
    await background(adapter, media, 600_000);
    assert.equal(queries.length, 1);
    media.remove();
    await adapter.advance(60_000);
    assert.equal(queries.length, 1);
    assert.deepEqual(requests, []);
    assert.equal(media.plays, 1);
    assert.deepEqual(logged(adapter, 'log').filter((message) => message.startsWith('Restart given up')).length, 1);
});

// --- Media events as tasks (the browsers queue them) ------------------------------------------------

test('media events as tasks: the hide comes before the pause of the adapter, the playback still resumes', async () => {
    const adapter = loadAdapter(TIZEN_10, { medias: 1, asyncEvents: true });
    const [media] = adapter.medias;
    const events: string[] = [];
    for (const type of ['visibilitychange', 'pause', 'playing']) adapter.document.addEventListener(type, () => events.push(type), true);

    void media!.play();
    assert.deepEqual(events, []); // queued
    await flush();
    adapter.setHidden(true);
    assert.equal(media!.paused, true); // at once, its event later
    await flush();
    adapter.setHidden(false);
    assert.equal(media!.paused, false);
    await flush();
    assert.deepEqual(events, ['playing', 'visibilitychange', 'pause', 'visibilitychange', 'playing']);
    assert.deepEqual(adapter.calls.screenSaver, [0, 1, 0]);
});

test('media events as tasks: a pause of Tizen whose event comes after the hide is still the one of Tizen', async () => {
    const adapter = loadAdapter(TIZEN_10, { medias: 1, asyncEvents: true });
    const [media] = adapter.medias;
    void media!.play();
    await flush();
    media!.pause(); // Tizen, just before the hide: its event is queued
    adapter.setHidden(true);
    await adapter.advance(10_000);
    adapter.setHidden(false);
    await flush();
    assert.equal(media!.paused, false);
});

test('media events as tasks: a pause of the user, its event delivered before the hide, is not resumed', async () => {
    const adapter = loadAdapter(TIZEN_10, { medias: 1, asyncEvents: true });
    const [media] = adapter.medias;
    void media!.play();
    await flush();
    media!.pause();
    await flush();
    await adapter.advance(2_000);
    adapter.setHidden(true);
    await adapter.advance(10_000);
    adapter.setHidden(false);
    await flush();
    assert.equal(media!.paused, true);
});

// --- The queue of the restart ------------------------------------------------------------------------

/** The itemIds and startIndex of the PlayNow command, after a long background with this queue */
async function restartedQueue(ids: (string | { Id: string; ServerId: string })[], PlaylistItemId?: string): Promise<{ ids: string[]; index: string | null }> {
    const { adapter, media, requests } = playback({ src: SERVER_STREAM });
    adapter.ApiClient!.reportPlaybackStart!({ ItemId: ITEM, MediaSourceId: 'abc', PlaylistItemId,
        NowPlayingQueue: ids.map((id, i) => ({ PlaylistItemId: 'p' + i, ...(typeof id === 'string' ? { Id: id } : id) })) });
    // The progress reports have no queue
    adapter.ApiClient!.reportPlaybackProgress!({ ItemId: ITEM, MediaSourceId: 'abc', PlaylistItemId });
    await background(adapter, media, 600_000);
    assert.equal(requests.length, 1);
    const query = new URLSearchParams(requests[0]!.split('?')[1]);
    return { ids: query.get('itemIds')!.split(','), index: query.get('startIndex') };
}

test('the restart keeps the queue, in its order, at the item played', async () => {
    assert.deepEqual(await restartedQueue(['A-1', 'b', ITEM, 'c']), { ids: ['a1', 'b', ITEM, 'c'], index: '2' });
    // Alone, or not in the queue: jellyfin-web adds the next episodes itself
    assert.deepEqual(await restartedQueue([ITEM]), { ids: [ITEM], index: null });
    assert.deepEqual(await restartedQueue(['a', 'b']), { ids: [ITEM], index: null });
});

test('the queue of the restart: each item once, the entry played, the items of the server only', async () => {
    assert.deepEqual(await restartedQueue([ITEM, 'a', 'a', ITEM, 'b', 'a'], 'p3'), { ids: ['a', ITEM, 'b'], index: '1' });
    assert.deepEqual(await restartedQueue([ITEM, 'a', 'b'], 'gone'), { ids: [ITEM, 'a', 'b'], index: '0' });
    assert.deepEqual(await restartedQueue([{ Id: 'x', ServerId: 'other' }, 'a', ITEM]), { ids: ['a', ITEM], index: '1' });
});

test('a long queue: 20 items before and 80 after at most, for the URL of the command', async () => {
    const before = Array.from({ length: 30 }, (_, i) => 'x' + i);
    const after = Array.from({ length: 100 }, (_, i) => 'y' + i);
    const { ids, index } = await restartedQueue([...before, ITEM, ...after]);
    assert.deepEqual(ids, [...before.slice(10), ITEM, ...after.slice(0, 80)]);
    assert.equal(index, '20');
});

// --- Another source, or no answer --------------------------------------------------------------------

test('the item changed while the app hides: resumed, not at the position of the previous one', async () => {
    for (const awayMs of [10_000, 600_000]) {
        const { adapter, media, requests } = playback({ src: SERVER_STREAM });
        adapter.setHidden(true);
        await adapter.advance(100);
        media.currentSrc = NEW_STREAM;
        media.setTime(0);
        media.resume(); // started once hidden: paused until the return
        assert.equal(media.paused, true);
        await adapter.advance(awayMs);
        adapter.setHidden(false);
        await flush();
        assert.equal(media.paused, false);
        assert.deepEqual(media.seeks, []);
        assert.deepEqual(requests, []);
    }
});

test('a source loaded while hidden, without playing: its own position is kept', async () => {
    const { adapter, media } = playback({ src: SERVER_STREAM });
    adapter.setHidden(true);
    media.currentSrc = NEW_STREAM;
    media.setTime(3);
    await adapter.advance(600_000);
    adapter.setHidden(false);
    await flush();
    assert.deepEqual(media.seeks, []);
    assert.equal(media.paused, false);
});

test('a server that never answers: each request fails after 10 s, then the playback stays paused', async () => {
    const { adapter, media } = playback({ src: SERVER_STREAM });
    let asked = 0;
    adapter.ApiClient!.getSessions = () => {
        asked++;
        return new Promise(() => {});
    };
    await background(adapter, media, 600_000);
    await adapter.advance(12_499);
    assert.equal(asked, 1);
    await adapter.advance(1);
    assert.equal(asked, 2);
    await adapter.advance(7 * 12_500);
    assert.equal(asked, 8);
    assert.equal(media.paused, true);
    // Its message gone
    await adapter.advance(5_000);
    assert.equal(adapter.clock.pending <= 1, true);
});

test('a command that is never answered is sent again', async () => {
    const { adapter, media } = playback({ src: SERVER_STREAM });
    const { ajax } = adapter.ApiClient!;
    let sent = 0;
    adapter.ApiClient!.ajax = (request) => (++sent === 1 ? new Promise(() => {}) : ajax!(request));
    await background(adapter, media, 600_000);
    await adapter.advance(12_500);
    assert.equal(sent, 2);
    assert.equal(media.currentSrc, NEW_STREAM);
});

// --- The queue checked with the server, and a slow answer ---------------------------------------------

/** The queue sent when the server has these items only, with their parts */
async function checkedQueue(queue: string[], items: FakeItem[], parts: Record<string, string[]> = {}, MediaSourceId = 'abc'): Promise<{ ids: string[]; index: string | null; asked: string[]; warnings: string[] }> {
    const { adapter, media, requests } = playback({ src: SERVER_STREAM });
    const api = adapter.ApiClient!;
    const asked: string[] = [];
    api.getItems = async () => ({ Items: items });
    api.getAdditionalVideoParts = async (_user, id) => {
        asked.push(id);
        return { Items: (parts[id] ?? []).map((Id) => ({ Id })) };
    };
    api.reportPlaybackStart!({ ItemId: ITEM, MediaSourceId, NowPlayingQueue: queue.map((Id, i) => ({ Id, PlaylistItemId: 'p' + i })) });
    await background(adapter, media, 600_000);
    assert.equal(requests.length, 1);
    const query = new URLSearchParams(requests[0]!.split('?')[1]);
    return { ids: query.get('itemIds')!.split(','), index: query.get('startIndex'), asked, warnings: logged(adapter, 'warn') };
}

test('an item of the queue gone from the server is left out: the index is the one of the item played', async () => {
    const queue = await checkedQueue(['a', 'b', ITEM, 'c'], [{ Id: 'c' }, { Id: 'B' }, { Id: ITEM }]);
    assert.deepEqual([queue.ids, queue.index], [['b', ITEM, 'c'], '1']);
    // The item played gone, or the only one left: alone
    const gone = await checkedQueue(['a', ITEM], [{ Id: 'a' }]);
    assert.deepEqual([gone.ids, gone.index], [[ITEM], null]);
    const last = await checkedQueue(['a', ITEM], [{ Id: ITEM }]);
    assert.deepEqual([last.ids, last.index], [[ITEM], null]);
});

test('the parts of a movie are left to jellyfin-web; a part played stays, without its movie', async () => {
    const first = await checkedQueue([ITEM, 'part2', 'next'], [{ Id: ITEM, Type: 'Movie', PartCount: 2 }, { Id: 'part2', Type: 'Movie' }, { Id: 'next', Type: 'Movie', PartCount: 1 }], { [ITEM]: ['part2'] });
    assert.deepEqual([first.ids, first.index, first.asked], [[ITEM, 'next'], '0', [ITEM]]);
    const second = await checkedQueue(['film', ITEM, 'part3', 'next'], [{ Id: 'film', Type: 'Movie', PartCount: 3 }, { Id: ITEM }, { Id: 'part3' }, { Id: 'next' }], { film: [ITEM, 'part3'] });
    assert.deepEqual([second.ids, second.index], [[ITEM, 'part3', 'next'], '0']);
    // Another type: jellyfin-web adds no part
    const other = await checkedQueue(['clip', ITEM], [{ Id: 'clip', Type: 'MusicVideo', PartCount: 2 }, { Id: ITEM }]);
    assert.deepEqual([other.ids, other.asked], [['clip', ITEM], []]);
    // The version played has its own parts
    const version = 'b'.repeat(32);
    const versions = await checkedQueue([ITEM, 'part2'], [{ Id: ITEM, Type: 'Movie', PartCount: 2 }, { Id: 'part2' }], { [version]: ['part2'] }, version);
    assert.deepEqual([versions.ids, versions.asked], [[ITEM], [version]]);
});

test('a server that does not tell the items of the queue: the item alone', async () => {
    for (const getItems of [undefined, (): Promise<never> => Promise.reject(new Error('500'))]) {
        const { adapter, media, requests } = playback({ src: SERVER_STREAM });
        adapter.ApiClient!.getItems = getItems;
        adapter.ApiClient!.reportPlaybackProgress!({ ItemId: ITEM, MediaSourceId: 'abc', AudioStreamIndex: 1, SubtitleStreamIndex: 5, NowPlayingQueue: [{ Id: 'a', PlaylistItemId: 'p0' }, { Id: ITEM, PlaylistItemId: 'p1' }] });
        await background(adapter, media, 600_000);
        assert.deepEqual(requests, [RESTART]);
        assert.deepEqual(logged(adapter, 'warn'), ['Cannot check the queue: the item is restarted alone']);
    }
});

/** The command answered (or failed) after ms */
function slowCommand(ms: number, onSent: (played: Playback) => void = () => {}, fail = false): Playback {
    const played = playback({ src: SERVER_STREAM });
    played.adapter.ApiClient!.ajax = (request) => {
        played.requests.push(request.url);
        onSent(played);
        return new Promise((resolve, reject) => {
            (played.adapter.window.setTimeout as typeof setTimeout)(() => (fail ? reject(new Error('502')) : resolve(undefined)), ms);
        });
    };
    return played;
}

test('a command answered after 9 s has 8 s more to be delivered: not sent twice', async () => {
    const { adapter, media, requests } = slowCommand(9_000);
    await background(adapter, media, 600_000);
    await adapter.advance(16_000);
    assert.equal(requests.length, 1);
    media.currentSrc = NEW_STREAM;
    media.fire('loadstart');
    await adapter.advance(20_000);
    assert.equal(requests.length, 1);
    assert.equal(adapter.document.querySelectorAll('.tizenToast').length + logged(adapter, 'warn').length, 0);
    // Not delivered: sent again
    const lost = slowCommand(9_000);
    await background(lost.adapter, lost.media, 600_000);
    await lost.adapter.advance(16_999);
    assert.equal(lost.requests.length, 1);
    await lost.adapter.advance(1);
    assert.equal(lost.requests.length, 2);
});

test('a command that fails once the player stopped for it is not sent again', async () => {
    const { adapter, media, requests } = slowCommand(3_000, (played) => played.media.fire('emptied'), true);
    await background(adapter, media, 600_000);
    await adapter.advance(20_000);
    assert.equal(requests.length, 1);
    media.currentSrc = NEW_STREAM;
    media.fire('loadstart');
    await adapter.advance(20_000);
    assert.equal(requests.length, 1);
    // The same source loaded again by Tizen: not the command
    const reloaded = slowCommand(3_000, (played) => { played.media.fire('emptied'); played.media.fire('loadstart'); }, true);
    await background(reloaded.adapter, reloaded.media, 600_000);
    await reloaded.adapter.advance(5_500);
    assert.equal(reloaded.requests.length, 2);
});

// --- What the user sees and does while a restart runs -------------------------------------------------

const toasts = (adapter: Playback['adapter']): string[] => [...adapter.document.querySelectorAll('.tizenToast')].map((toast) => toast.textContent?.replace(/^[^]*}/, '') ?? '');

test('a restart that takes 5 s says so, again when Play is pressed, and says when it failed', async () => {
    const { adapter, media } = playback({ src: SERVER_STREAM });
    adapter.ApiClient!.getSessions = () => Promise.reject(new Error('offline'));
    await background(adapter, media, 600_000);
    await adapter.advance(4_999);
    assert.deepEqual(toasts(adapter), []);
    await adapter.advance(1);
    assert.deepEqual(toasts(adapter), [WAITING]);
    await adapter.advance(5_000);
    assert.deepEqual(toasts(adapter), []);
    void media.play();
    assert.equal(media.paused, true);
    assert.deepEqual(toasts(adapter), [WAITING]);
    await adapter.advance(10_000);
    assert.deepEqual(toasts(adapter), [FAILED]);
    assert.equal(media.paused, true);
});

/** A channel converted by the server, whose restart waits for the session; Channel + then tunes the next one */
async function zapDuringRestart(refused = false): Promise<Playback> {
    const live = { Id: 'session1', NowPlayingItem: { Id: ITEM, Type: 'TvChannel' } };
    const played = playback({ src: SERVER_STREAM, duration: Infinity, deliver: false, sessions: [[], [live]] });
    const { adapter, media, requests } = played;
    const api = adapter.ApiClient!;
    api.getLiveTvChannels = async () => ({ Items: [{ Id: ITEM, ChannelNumber: '1' }, { Id: 'next', ChannelNumber: '2' }] });
    if (refused) {
        api.ajax = async (request) => {
            requests.push(request.url);
            throw new Error('refused');
        };
    }
    await background(adapter, media, 600_000);
    adapter.press(427);
    await adapter.advance(300);
    return played;
}

test('a restart done in less than 5 s does not say that it waits', async () => {
    const { adapter, media } = playback({ src: SERVER_STREAM });
    await background(adapter, media, 600_000);
    await adapter.advance(5_000);
    assert.deepEqual(toasts(adapter), []);
});

test('a player stopped, without a pause, before the hide is not resumed', async () => {
    const adapter = loadAdapter(TIZEN_10, { medias: 1 });
    const [media] = adapter.medias;
    void media!.play();
    await flush();
    media!.paused = true;
    media!.fire('emptied');
    adapter.setHidden(true);
    await adapter.advance(10_000);
    adapter.setHidden(false);
    await flush();
    assert.equal(media!.paused, true);
});

test('a channel tuned during a restart is the only command: the previous channel does not come back', async () => {
    const { adapter, media, requests } = await zapDuringRestart();
    assert.deepEqual(requests.map((url) => /itemIds=(\w+)/.exec(url)?.[1]), ['next']);
    await adapter.advance(3_000);
    media.currentSrc = NEW_STREAM;
    media.fire('loadstart');
    await adapter.advance(60_000);
    assert.equal(requests.length, 1);
    assert.deepEqual(toasts(adapter), []);
});

test('a channel the server refused during a restart: Play restarts the previous one', async () => {
    const { adapter, media, requests } = await zapDuringRestart(true);
    await adapter.advance(10_000);
    assert.equal(requests.length, 1);
    void media.play();
    await adapter.advance(100);
    assert.deepEqual(requests.map((url) => /itemIds=(\w+)/.exec(url)?.[1]), ['next', ITEM]);
});

test('Play while a restart ends after a refused channel: the restart runs again, once', async () => {
    const { adapter, media, requests } = await zapDuringRestart(true);
    void media.play();
    assert.equal(media.paused, true);
    await adapter.advance(10_000);
    // The fake server refuses this one too
    assert.deepEqual([...new Set(requests.slice(1).map((url) => /itemIds=(\w+)/.exec(url)?.[1]))], [ITEM]);
    assert.ok(requests.length > 1);
});

test('Play before the channel, or none since: the previous channel is not restarted', async () => {
    const { adapter, media, requests } = playback({ src: SERVER_STREAM, duration: Infinity, deliver: false, sessions: [[], [{ Id: 'session1', NowPlayingItem: { Id: ITEM, Type: 'TvChannel' } }]] });
    adapter.ApiClient!.getLiveTvChannels = async () => ({ Items: [{ Id: ITEM, ChannelNumber: '1' }, { Id: 'next', ChannelNumber: '2' }] });
    await background(adapter, media, 600_000);
    void media.play();
    adapter.press(427);
    await adapter.advance(30_000);
    // Never delivered: asked 3 times, without the previous one
    assert.deepEqual(requests.map((url) => /itemIds=(\w+)/.exec(url)?.[1]), ['next', 'next', 'next']);
});

test('a blob: source (hls.js) is warned once: no restart nor segments for it', () => {
    const { adapter, media } = playback({ src: 'blob:http://thor/1' });
    media.fire('playing');
    assert.equal(logged(adapter, 'warn').filter((message) => message.startsWith('The video has a blob: source')).length, 1);
    assert.equal(logged(playback({ src: SERVER_STREAM }).adapter, 'warn').filter((message) => message.includes('blob:')).length, 0);
});

test('a channel tuned while the command of the restart is on its way: its source is not a restart', async () => {
    const played = playback({ src: SERVER_STREAM, duration: Infinity, deliver: false, sessions: [[{ Id: 'session1' }], [{ Id: 'session1', NowPlayingItem: { Id: ITEM, Type: 'TvChannel' } }]] });
    const { adapter, media, requests } = played;
    adapter.ApiClient!.getLiveTvChannels = async () => ({ Items: [{ Id: ITEM, ChannelNumber: '1' }, { Id: 'next', ChannelNumber: '2' }] });
    await background(adapter, media, 600_000);
    assert.equal(requests.length, 1);
    adapter.press(427);
    await adapter.advance(300);
    // jellyfin-web would lose it if the restart is delivered: it waits for its outcome
    assert.equal(requests.length, 1);
    media.currentSrc = NEW_STREAM;
    media.fire('loadstart');
    await adapter.advance(200);
    assert.deepEqual(requests.map((url) => /itemIds=(\w+)/.exec(url)?.[1]), [ITEM, 'next']);
    assert.deepEqual(toasts(adapter), []);
});

test('Play while a channel waits to be delivered: the restart comes after its last try, not beside it', async () => {
    const { adapter, media, requests } = await zapDuringRestart();
    await adapter.advance(4_000);
    void media.play();
    await adapter.advance(19_000);
    assert.deepEqual(requests.map((url) => /itemIds=(\w+)/.exec(url)?.[1]), ['next', 'next', 'next']);
    await adapter.advance(2_000);
    assert.deepEqual(requests.map((url) => /itemIds=(\w+)/.exec(url)?.[1]), ['next', 'next', 'next', ITEM]);
});

test('another item played before the command of the restart comes: no message of a restart', async () => {
    const { adapter, media, requests } = playback({ src: SERVER_STREAM, deliver: false });
    await background(adapter, media, 600_000);
    media.currentSrc = SERVER + '/videos/00000000-b823-33bb-09cd-bb4867b36f86/master.m3u8?MediaSourceId=def';
    media.fire('loadstart');
    await flush();
    assert.deepEqual(toasts(adapter), []);
    await adapter.advance(60_000);
    assert.equal(requests.length, 1);
    assert.deepEqual(toasts(adapter), []);
});

test('the source reloaded by Tizen after the answer of the server, the command not delivered: it is sent again', async () => {
    const { adapter, media, requests } = playback({ src: SERVER_STREAM, deliver: false });
    await background(adapter, media, 600_000);
    await adapter.advance(3_000);
    media.empty();
    media.currentSrc = SERVER_STREAM;
    media.fire('loadstart');
    await adapter.advance(7_999);
    assert.equal(requests.length, 1);
    await adapter.advance(1);
    assert.equal(requests.length, 2);
});
