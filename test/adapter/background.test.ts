import assert from 'node:assert/strict';
import { test } from 'node:test';
import { background, DIRECT_STREAM, flush, ITEM, loadAdapter, logged, playback, POSITION, RESTART, SERVER, SERVER_STREAM, TIZEN_10 } from '../helpers/adapter.ts';

// --- Short background: Tizen pauses and resumes the media itself ---------------------------------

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
    await adapter.advance(2_499);
    assert.deepEqual(requests, []);
    await adapter.advance(1);
    assert.deepEqual(requests, [RESTART]);
});

test('an undelivered command is sent again, 8 times at most, then the playback resumes', async () => {
    const { adapter, media, requests } = playback({ src: SERVER_STREAM, deliver: false });
    await background(adapter, media, 600_000);
    await adapter.advance(7 * 8_000);
    assert.equal(requests.length, 8);
    assert.equal(media.paused, true);

    await adapter.advance(7_999);
    assert.equal(media.paused, true);
    await adapter.advance(1);
    assert.equal(requests.length, 8);
    assert.equal(media.paused, false);
    assert.equal(logged(adapter, 'warn').filter((message) => message === 'The restart command was not delivered').length, 8);
});

test('the playback resumes when the server never comes back', async () => {
    const { adapter, media, requests, queries } = playback({ src: SERVER_STREAM, sessions: Array.from({ length: 20 }, () => []) });
    await background(adapter, media, 600_000);
    await adapter.advance(19_999); // 8 attempts, 2.5 s apart, and the last wait
    assert.equal(media.paused, true);

    await adapter.advance(1);
    assert.deepEqual(requests, []);
    assert.equal(queries.length, 8);
    assert.equal(media.paused, false);
});

test('the playback resumes when jellyfin-web has no API client any more', async () => {
    const { adapter, media, requests } = playback({ src: SERVER_STREAM });
    adapter.ApiClient = undefined;
    await background(adapter, media, 600_000);
    await adapter.advance(20_000);
    assert.deepEqual(requests, []);
    assert.equal(media.paused, false);
});

test('the playback reports are hooked once per API client, and passed through', async () => {
    const adapter = loadAdapter(TIZEN_10, { medias: 1 });
    const [media] = adapter.medias;
    const reports: unknown[] = [];
    adapter.ApiClient = { reportPlaybackStart: (info) => { reports.push(info); return 'sent'; } };
    media!.fire('playing');
    media!.fire('playing');
    assert.equal(adapter.ApiClient.reportPlaybackStart!({ ItemId: 'a' }), 'sent');
    adapter.ApiClient.reportPlaybackStart!({});
    assert.deepEqual(reports, [{ ItemId: 'a' }, {}]);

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

const REPORT_WARNING = /^No playback report captured after 30 s of playback/;
const reportWarnings = (adapter: ReturnType<typeof loadAdapter>): string[] => logged(adapter, 'warn').filter((message) => REPORT_WARNING.test(message));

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
