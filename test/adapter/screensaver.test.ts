import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FakeEvent, flush, loadAdapter, logged, TIZEN_10 } from '../helpers/adapter.ts';

const OFF = 0;
const ON = 1;

test('the screen saver is off during the playback only', async () => {
    const adapter = loadAdapter(TIZEN_10, { medias: 1 });
    const [media] = adapter.medias;

    media!.play();
    assert.deepEqual(adapter.calls.screenSaver, [OFF]);
    await flush();
    media!.play(); // already playing: no event, no call
    media!.pause();
    await flush();
    assert.deepEqual(adapter.calls.screenSaver, [OFF, ON]);
    assert.equal(adapter.calls.screenSaverAttempts, 2);
});

test('a change during a call waits for its answer', async () => {
    const adapter = loadAdapter(TIZEN_10, { medias: 1 });
    const [media] = adapter.medias;
    media!.play();
    media!.pause(); // the TV has not answered the OFF yet
    assert.deepEqual(adapter.calls.screenSaver, [OFF]);
    await flush();
    assert.deepEqual(adapter.calls.screenSaver, [OFF, ON]);
});

test('the screen saver stays off while one of several media plays, and comes back at the end', async () => {
    const adapter = loadAdapter(TIZEN_10, { medias: 2 });
    const [video, theme] = adapter.medias;

    video!.play();
    theme!.play();
    await flush();
    theme!.pause();
    await flush();
    assert.deepEqual(adapter.calls.screenSaver, [OFF]);

    video!.finish();
    await flush();
    assert.deepEqual(adapter.calls.screenSaver, [OFF, ON]);
});

test('an audio element counts as a playback too', async () => {
    const adapter = loadAdapter(TIZEN_10);
    const audio = adapter.addMedia('audio');
    audio.play();
    await flush();
    assert.deepEqual(adapter.calls.screenSaver, [OFF]);
});

test('a player removed while playing (Stop) is noticed by the check every 5 s, which then stops', async () => {
    const adapter = loadAdapter(TIZEN_10, { medias: 1 });
    const [media] = adapter.medias;
    media!.play();
    await flush();
    media!.remove(); // no media event

    await adapter.advance(4999);
    assert.deepEqual(adapter.calls.screenSaver, [OFF]);
    await adapter.advance(1);
    assert.deepEqual(adapter.calls.screenSaver, [OFF, ON]);
    await adapter.advance(60_000);
    assert.deepEqual(adapter.calls.screenSaver, [OFF, ON]);
    assert.equal(adapter.clock.pending, 0); // the check every 5 s is gone
});

test('events of other elements are ignored', async () => {
    const adapter = loadAdapter(TIZEN_10, { html: '<div id="other"></div>', medias: 1 });
    adapter.medias[0]!.play();
    await flush();
    // e.g. a 'pause' of a custom element: not a media
    adapter.document.querySelector('#other')!.dispatchEvent(new FakeEvent('pause'));
    await flush();
    assert.deepEqual(adapter.calls.screenSaver, [OFF]);
});

test('a failed call is retried after 5 s, then less and less often, and the delay starts again after a success', async () => {
    const adapter = loadAdapter(TIZEN_10, { medias: 1, screenSaverFailures: 2 });
    const [media] = adapter.medias;

    media!.play();
    assert.equal(adapter.calls.screenSaverAttempts, 1);
    await adapter.advance(4999);
    assert.equal(adapter.calls.screenSaverAttempts, 1);
    await adapter.advance(1);
    assert.equal(adapter.calls.screenSaverAttempts, 2); // failed again: next one in 10 s
    await adapter.advance(9999);
    assert.equal(adapter.calls.screenSaverAttempts, 2);
    await adapter.advance(1);
    assert.deepEqual(adapter.calls.screenSaver, [OFF]);
    assert.deepEqual(logged(adapter, 'warn'), ['setScreenSaver failed', 'setScreenSaver failed']);

    media!.pause();
    await flush();
    assert.deepEqual(adapter.calls.screenSaver, [OFF, ON]);
});

test('a call that throws is retried the same way', async () => {
    const adapter = loadAdapter(TIZEN_10, { medias: 1, screenSaverFailures: 1, screenSaverFailure: 'throw' });
    adapter.medias[0]!.play();
    assert.deepEqual(adapter.calls.screenSaver, []);
    await adapter.advance(5000);
    assert.deepEqual(adapter.calls.screenSaver, [OFF]);
    assert.equal(adapter.calls.screenSaverAttempts, 2);
});

test('the retry delay doubles up to 60 s at most', async () => {
    const adapter = loadAdapter(TIZEN_10, { medias: 1, screenSaverFailures: 100 });
    adapter.medias[0]!.play();

    await adapter.advance(5_000 + 10_000 + 20_000 + 40_000); // retries after 5, 10, 20 and 40 s
    assert.equal(adapter.calls.screenSaverAttempts, 5);
    await adapter.advance(59_999); // then 60 s, not 80 s
    assert.equal(adapter.calls.screenSaverAttempts, 5);
    await adapter.advance(1);
    assert.equal(adapter.calls.screenSaverAttempts, 6);
    await adapter.advance(60_000);
    assert.equal(adapter.calls.screenSaverAttempts, 7);
});

test('without the appcommon API, the playback goes on', async () => {
    const adapter = loadAdapter(TIZEN_10, { medias: 1, appcommon: false });
    await adapter.medias[0]!.play();
    await adapter.advance(10_000);
    assert.equal(adapter.medias[0]!.paused, false);
    assert.deepEqual(adapter.calls.errors, []);
    assert.equal(adapter.calls.screenSaverAttempts, 0);
});
