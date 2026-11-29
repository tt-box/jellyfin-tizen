import assert from 'node:assert/strict';
import { test } from 'node:test';
import { advance, background, DIRECT_STREAM, flush, ITEM, loadAdapter, type Page, playback, POSITION, RESTART, SERVER, SERVER_STREAM, TIZEN_10 } from '../helpers/adapter.ts';

// --- Short background: Tizen pauses and resumes the media itself ---------------------------------

test('the playback resumes after a short background, at its position', () => {
    const { context, media, requests } = playback({ src: SERVER_STREAM });
    background(context, media, 10_000);
    assert.equal(media.paused, false);
    assert.equal(media.currentTime, POSITION);
    assert.deepEqual(requests, []);
});

test('a pause less than 1.5 s before the hide is the one of Tizen (resumed), not from 1.5 s (the user\'s, kept)', () => {
    const tizen = playback();
    background(tizen.context, tizen.media, 10_000, { pausedBeforeHideMs: 1499 });
    assert.equal(tizen.media.paused, false);

    const user = playback();
    background(user.context, user.media, 10_000, { pausedBeforeHideMs: 1500 });
    assert.equal(user.media.paused, true);
});

test('a media playing at the hide is paused by the adapter and resumed', () => {
    const page: Page = { medias: [{}] };
    const context = loadAdapter(TIZEN_10, page);
    const media = page.medias![0];
    media.play();

    context.document.hidden = true;
    context.fire('visibilitychange');
    assert.equal(media.paused, true);
    context.document.hidden = false;
    context.fire('visibilitychange');
    assert.equal(media.paused, false);
});

test('the position is restored when the media moved more than 5 s away, not at 5 s', () => {
    const moved = playback();
    background(moved.context, moved.media, 10_000, { reloadedAt: POSITION - 5.5 });
    assert.equal(moved.media.currentTime, POSITION);

    const close = playback();
    background(close.context, close.media, 10_000, { reloadedAt: POSITION - 5 });
    assert.equal(close.media.currentTime, POSITION - 5);
});

// --- Long background: the server stopped its stream ----------------------------------------------

test('a direct play resumes at its position after a long background', () => {
    const { context, media, requests } = playback({ src: DIRECT_STREAM });
    background(context, media, 600_000);
    assert.equal(media.paused, false);
    assert.equal(media.currentTime, POSITION);
    assert.deepEqual(requests, []);
});

test('a server stream is played again from its position, with its streams, from 60 s of background, not before', async () => {
    const before = playback({ src: SERVER_STREAM });
    background(before.context, before.media, 59_999);
    await flush();
    assert.deepEqual(before.requests, []);
    assert.equal(before.media.paused, false);

    const after = playback({ src: SERVER_STREAM });
    background(after.context, after.media, 60_000);
    await flush();
    assert.deepEqual(after.requests, [RESTART]);
    assert.equal(after.media.paused, true); // until the new playback starts
});

test('the streams of the last report are used: reportPlaybackStart too', async () => {
    const { context, media, requests } = playback({ src: SERVER_STREAM, report: 'reportPlaybackStart' });
    background(context, media, 600_000);
    await flush();
    assert.deepEqual(requests, [RESTART]);
});

test('without a report of this item, the streams come from the URL, subtitles off', async () => {
    const { context, media, requests } = playback({ src: SERVER_STREAM, reportedItem: 'another-item' });
    background(context, media, 600_000);
    await flush();
    assert.deepEqual(requests, [`Sessions/session1/Playing?playCommand=PlayNow&itemIds=${ITEM}&startPositionTicks=15380000000&mediaSourceId=abc&audioStreamIndex=1&subtitleStreamIndex=-1`]);
});

test('a live TV stream is tuned again, without position nor media source', async () => {
    const { context, media, requests } = playback({ src: SERVER_STREAM + '&LiveStreamId=live1' });
    background(context, media, 600_000);
    await flush();
    assert.deepEqual(requests, [`Sessions/session1/Playing?playCommand=PlayNow&itemIds=${ITEM}&audioStreamIndex=1&subtitleStreamIndex=5`]);
});

test('a stream with an infinite duration is live TV too', async () => {
    const { context, media, requests } = playback({ src: SERVER_STREAM, duration: Infinity });
    background(context, media, 600_000);
    await flush();
    assert.ok(requests[0] && !requests[0].includes('startPositionTicks'));
});

test('a stream at position 0 is only resumed', async () => {
    const { context, media, requests } = playback({ src: SERVER_STREAM });
    media.currentTime = 0;
    background(context, media, 600_000);
    await flush();
    assert.deepEqual(requests, []);
    assert.equal(media.paused, false);
});

test('a stream of another server is not restarted through the current one', async () => {
    const { context, media, requests } = playback({ src: SERVER_STREAM.replace(SERVER, 'http://other/jellyfin') });
    background(context, media, 600_000);
    await flush();
    assert.deepEqual(requests, []);
    assert.equal(media.paused, false);
});

test('the restart waits for the server session to come back', async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const { context, media, requests } = playback({ src: SERVER_STREAM, sessions: [[], []] });
    background(context, media, 600_000);
    await advance(t, 2_500);
    assert.deepEqual(requests, []);
    await advance(t, 2_500);
    assert.deepEqual(requests, [RESTART]);
});

test('the restart waits for the network', async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const { context, media, requests } = playback({ src: SERVER_STREAM });
    context.navigator.onLine = false;
    background(context, media, 600_000);
    await advance(t, 5_000);
    assert.deepEqual(requests, []);

    context.navigator.onLine = true;
    await advance(t, 2_500);
    assert.deepEqual(requests, [RESTART]);
});

test('an undelivered command is sent again, 8 times at most, then the playback resumes', async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const { context, media, requests } = playback({ src: SERVER_STREAM, deliver: false });
    background(context, media, 600_000);
    await advance(t, 7 * 8_000);
    assert.equal(requests.length, 8);
    assert.equal(media.paused, true);

    await advance(t, 8_000 + 1_000);
    assert.equal(requests.length, 8);
    assert.equal(media.paused, false);
});

test('the playback resumes when the server never comes back', async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const { context, media, requests } = playback({ src: SERVER_STREAM, sessions: Array.from({ length: 20 }, () => []) });
    background(context, media, 600_000);
    await advance(t, 15_000);
    assert.equal(media.paused, true); // still trying

    await advance(t, 10_000);
    assert.deepEqual(requests, []);
    assert.equal(media.paused, false);
});

test('the playback reports are hooked once per API client', () => {
    let reports = 0;
    const context = loadAdapter(TIZEN_10);
    context.ApiClient = { reportPlaybackStart: () => reports++ };
    context.fire('playing', {});
    context.fire('playing', {});
    context.ApiClient.reportPlaybackStart({ ItemId: 'a' });
    context.ApiClient.reportPlaybackStart({});
    assert.equal(reports, 2);
});
