import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FakeEvent, type FakeMedia, flush, loadAdapter, logged, TIZEN_10 } from '../helpers/adapter.ts';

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

test('a theme video behind the page of an item leaves the screen saver to the TV; the video of the player does not', async () => {
    const adapter = loadAdapter(TIZEN_10, { hash: '#/details', medias: 1, html: '<div class="videoPlayerContainer"></div>' });
    const [media] = adapter.medias;
    const container = adapter.document.querySelector('.videoPlayerContainer')!;
    container.append(adapter.document.querySelector('video') as never);
    media!.play();
    await flush();
    assert.deepEqual(adapter.calls.screenSaver, []);
    // The player of a playback made for it: on top of the page, before the page of the player
    media!.pause();
    container.classList.add('videoPlayerContainer-onTop');
    media!.play();
    await flush();
    assert.deepEqual(adapter.calls.screenSaver, [OFF]);
    adapter.location.hash = '#/video';
    container.classList.remove('videoPlayerContainer-onTop');
    await adapter.advance(60_000);
    assert.deepEqual(adapter.calls.screenSaver, [OFF]);
});

test('a movie started over the theme video of its page, in the same player: the screen saver is off within 5 s', async () => {
    const adapter = loadAdapter(TIZEN_10, { hash: '#/details', medias: 1, html: '<div class="videoPlayerContainer"></div>' });
    const [media] = adapter.medias;
    adapter.document.querySelector('.videoPlayerContainer')!.append(adapter.document.querySelector('video') as never);
    media!.play();
    await adapter.advance(12_000);
    // jellyfin-web stops the theme, keeps its player as it is, and goes to the page of the player once it plays
    media!.empty();
    media!.play();
    await flush();
    adapter.location.hash = '#/video';
    await adapter.advance(5_000);
    assert.deepEqual(adapter.calls.screenSaver, [OFF]);

    // Turned off in the Tizen settings, or the theme alone: nothing to check once it ends
    const theme = loadAdapter(TIZEN_10, { hash: '#/details', medias: 1, html: '<div class="videoPlayerContainer"></div>' });
    theme.document.querySelector('.videoPlayerContainer')!.append(theme.document.querySelector('video') as never);
    theme.medias[0]!.play();
    await theme.advance(12_000);
    theme.medias[0]!.pause();
    await theme.advance(60_000);
    assert.deepEqual(theme.calls.screenSaver, []);
    assert.equal(theme.clock.pending, 0);
});

test('a player removed while playing (Stop) is noticed at each playback, not only the first', async () => {
    const adapter = loadAdapter(TIZEN_10, { medias: 1 });
    adapter.medias[0]!.play();
    await flush();
    adapter.medias[0]!.remove();
    await adapter.advance(5_000);
    const second = adapter.addMedia('video');
    second.play();
    await flush();
    second.remove();
    await adapter.advance(5_000);
    assert.deepEqual(adapter.calls.screenSaver, [OFF, ON, OFF, ON]);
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

test('a source emptied (Stop) or a media error turns the screen saver back on at once, not at the 5 s check', async () => {
    const ends: [string, (media: FakeMedia) => void][] = [
        ['emptied', (media) => media.empty()],
        ['error', (media) => {
            media.paused = true; // the player stops on the error, without a 'pause' event
            media.fail();
        }]
    ];
    for (const [name, end] of ends) {
        const adapter = loadAdapter(TIZEN_10, { medias: 1 });
        const [media] = adapter.medias;
        media!.play();
        await flush();
        end(media!);
        await flush();
        assert.deepEqual(adapter.calls.screenSaver, [OFF, ON], name);
    }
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

test('pause and play while a retry is scheduled do not schedule another one', async () => {
    const adapter = loadAdapter(TIZEN_10, { medias: 1, screenSaverFailures: 100 });
    const [media] = adapter.medias;
    media!.play();
    await flush(); // failed: retried in 5 s
    const {pending} = adapter.clock;
    for (let i = 0; i < 3; i++) {
        media!.pause();
        await flush();
        media!.play(); // a new call, that fails too
        await flush();
    }
    assert.equal(adapter.calls.screenSaverAttempts, 4);
    assert.equal(adapter.clock.pending, pending);

    await adapter.advance(5_000); // one retry, and the next one in 10 s
    assert.equal(adapter.calls.screenSaverAttempts, 5);
    await adapter.advance(9_999);
    assert.equal(adapter.calls.screenSaverAttempts, 5);
    await adapter.advance(1);
    assert.equal(adapter.calls.screenSaverAttempts, 6);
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

/** setScreenSaver of the TV that fails or not, as the test says at each time */
function switchableScreenSaver(adapter: ReturnType<typeof loadAdapter>): { failing: boolean; attempts: number } {
    const {appcommon} = (adapter.window.webapis as { appcommon: { setScreenSaver: unknown } });
    const tv = { failing: true, attempts: 0 };
    appcommon.setScreenSaver = (_state: number, onSuccess: () => void, onError: (error: Error) => void): void => {
        tv.attempts++;
        const { failing } = tv;
        setImmediate(() => (failing ? onError(new Error('setScreenSaver')) : onSuccess()));
    };
    return tv;
}

test('after a success, the next failure is retried after 5 s again', async () => {
    const adapter = loadAdapter(TIZEN_10, { medias: 1 });
    const tv = switchableScreenSaver(adapter);
    const [media] = adapter.medias;
    media!.play();
    await adapter.advance(5_000); // failed twice: the next retry in 10 s, then 20 s
    tv.failing = false;
    await adapter.advance(10_000);
    media!.pause(); // off, then on: no check every 5 s anymore
    await flush();
    assert.equal(tv.attempts, 4);

    tv.failing = true;
    media!.play();
    await adapter.advance(4_999);
    assert.equal(tv.attempts, 5);
    await adapter.advance(1);
    assert.equal(tv.attempts, 6);
});

test('the block turned off with a retry scheduled, then on: a new failure is retried, after 5 s', async () => {
    const adapter = loadAdapter(TIZEN_10, { medias: 1 });
    const tv = switchableScreenSaver(adapter);
    const [media] = adapter.medias;
    media!.play();
    await adapter.advance(5_000); // failed twice: a retry is scheduled in 10 s
    assert.equal(tv.attempts, 2);
    adapter.store.set('tizen.blockScreenSaver', 'false');
    media!.pause(); // cancels it
    await adapter.advance(10_000);
    assert.equal(tv.attempts, 2);

    adapter.store.set('tizen.blockScreenSaver', 'true');
    media!.play();
    await adapter.advance(4_999);
    assert.equal(tv.attempts, 3);
    await adapter.advance(1);
    assert.equal(tv.attempts, 4);
});

test('without the appcommon API, the playback goes on', async () => {
    const adapter = loadAdapter(TIZEN_10, { medias: 1, appcommon: false });
    await adapter.medias[0]!.play();
    await adapter.advance(10_000);
    assert.equal(adapter.medias[0]!.paused, false);
    assert.deepEqual(adapter.calls.errors, []);
    assert.equal(adapter.calls.screenSaverAttempts, 0);
});


// --- A call the TV never answers ----------------------------------------------------------------

/** setScreenSaver of the TV that never answers: its callbacks are kept */
function silentScreenSaver(adapter: ReturnType<typeof loadAdapter>): { calls: number[]; answers: (() => void)[] } {
    const {appcommon} = (adapter.window.webapis as { appcommon: { setScreenSaver: unknown } });
    const silent = { calls: [] as number[], answers: [] as (() => void)[] };
    appcommon.setScreenSaver = (state: number, onSuccess: () => void): void => {
        silent.calls.push(state);
        silent.answers.push(onSuccess);
    };
    return silent;
}

test('a call without answer is given up after 10 s, not before, then retried', async () => {
    const adapter = loadAdapter(TIZEN_10, { medias: 1 });
    const silent = silentScreenSaver(adapter);
    const [media] = adapter.medias;
    media!.play();
    assert.deepEqual(silent.calls, [OFF]);

    await adapter.advance(9_999);
    media!.pause();
    media!.play(); // still waiting for the answer: no new call
    assert.deepEqual(silent.calls, [OFF]);
    assert.deepEqual(logged(adapter, 'warn'), []);

    await adapter.advance(1);
    assert.deepEqual(logged(adapter, 'warn'), ['setScreenSaver did not answer']);
    await adapter.advance(4_999);
    assert.deepEqual(silent.calls, [OFF]);
    await adapter.advance(1);
    assert.deepEqual(silent.calls, [OFF, OFF]);
});

test('a late answer, after the 10 s, does not end the wait of the next call', async () => {
    const adapter = loadAdapter(TIZEN_10, { medias: 1 });
    const silent = silentScreenSaver(adapter);
    const [media] = adapter.medias;
    media!.play();
    await adapter.advance(15_000); // given up, then retried: the second call waits
    assert.deepEqual(silent.calls, [OFF, OFF]);

    silent.answers[0]!(); // the first call answers now
    media!.pause();
    await flush();
    assert.deepEqual(silent.calls, [OFF, OFF]); // the second call still waits
    assert.deepEqual(adapter.calls.errors, []);

    silent.answers[1]!(); // OFF confirmed, the media is paused: ON
    assert.deepEqual(silent.calls, [OFF, OFF, ON]);
    silent.answers[2]!();
    await adapter.advance(60_000); // the guards of the answered calls are gone
    assert.deepEqual(logged(adapter, 'warn'), ['setScreenSaver did not answer']);
    assert.equal(adapter.clock.pending, 0);
});

test('a late OFF, the playback ended meanwhile: the screen saver is turned on again', async () => {
    const adapter = loadAdapter(TIZEN_10, { medias: 1 });
    const silent = silentScreenSaver(adapter);
    const [media] = adapter.medias;
    media!.play();
    await adapter.advance(10_000); // given up
    media!.pause();
    assert.deepEqual(silent.calls, [OFF]);
    silent.answers[0]!(); // the TV did turn it off
    assert.deepEqual(silent.calls, [OFF, ON]);
    silent.answers[1]!();
    await adapter.advance(60_000);
    assert.deepEqual(silent.calls, [OFF, ON]);
    assert.equal(adapter.clock.pending, 0);
});
