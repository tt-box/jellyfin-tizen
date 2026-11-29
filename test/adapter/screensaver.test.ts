import assert from 'node:assert/strict';
import { test } from 'node:test';
import { advance, loadAdapter, type Page, TIZEN_10 } from '../helpers/adapter.ts';

const OFF = 0;
const ON = 1;

test('the screen saver is off during the playback only', () => {
    const page: Page = { medias: [{}] };
    const context = loadAdapter(TIZEN_10, page);
    const media = page.medias![0];

    media.play();
    assert.deepEqual(context.calls.screenSaver, [OFF]);
    media.play(); // no change: no call
    media.pause();
    assert.deepEqual(context.calls.screenSaver, [OFF, ON]);
});

test('the screen saver stays off while one of several media plays, and comes back at the end', () => {
    const page: Page = { medias: [{}, {}] };
    const context = loadAdapter(TIZEN_10, page);
    const [video, theme] = page.medias!;

    video.play();
    theme.play();
    theme.pause();
    assert.deepEqual(context.calls.screenSaver, [OFF]);

    video.ended = true;
    context.fire('ended', { target: video });
    assert.deepEqual(context.calls.screenSaver, [OFF, ON]);
});

test('a failed call is retried after 5 s, then less and less often, and the delay starts again after a success', async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const page: Page = { medias: [{}], screenSaverFailures: 2 };
    const context = loadAdapter(TIZEN_10, page);
    const media = page.medias![0];

    media.play();
    assert.equal(context.calls.screenSaverAttempts, 1);
    await advance(t, 4999, 4999);
    assert.equal(context.calls.screenSaverAttempts, 1);
    await advance(t, 1, 1);
    assert.equal(context.calls.screenSaverAttempts, 2); // failed again: next one in 10 s
    await advance(t, 9999, 9999);
    assert.equal(context.calls.screenSaverAttempts, 2);
    await advance(t, 1, 1);
    assert.deepEqual(context.calls.screenSaver, [OFF]);

    media.pause();
    assert.deepEqual(context.calls.screenSaver, [OFF, ON]);
});

test('the retry delay doubles up to 60 s at most', async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const page: Page = { medias: [{}], screenSaverFailures: 100 };
    const context = loadAdapter(TIZEN_10, page);
    page.medias![0].play();

    await advance(t, 5_000 + 10_000 + 20_000 + 40_000, 1_000); // retries after 5, 10, 20 and 40 s
    assert.equal(context.calls.screenSaverAttempts, 5);
    await advance(t, 59_000, 1_000); // then 60 s, not 80 s
    assert.equal(context.calls.screenSaverAttempts, 5);
    await advance(t, 1_000, 1_000);
    assert.equal(context.calls.screenSaverAttempts, 6);
    await advance(t, 60_000, 1_000);
    assert.equal(context.calls.screenSaverAttempts, 7);
});

test('without the appcommon API, the playback goes on', () => {
    const page: Page = { medias: [{}], appcommon: false };
    loadAdapter(TIZEN_10, page);
    assert.doesNotThrow(() => page.medias![0].play());
});
