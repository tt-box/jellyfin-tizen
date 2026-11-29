import assert from 'node:assert/strict';
import { test } from 'node:test';
import { dispatchedCodes, loadAdapter, TIZEN_10 } from '../helpers/adapter.ts';

const KEY_COUNT = 27; // media, channel, colour, Info, Caption, MTS, digits

test('the remote keys are registered at load, in one batch when the TV has it', () => {
    const batch = loadAdapter(TIZEN_10, { keyBatch: 'ok' });
    batch.fireWindow('load');
    assert.equal(batch.calls.batches, 1);
    assert.equal(batch.calls.keys.length, KEY_COUNT);

    const single = loadAdapter(TIZEN_10);
    single.fireWindow('load');
    assert.equal(single.calls.keys.length, KEY_COUNT);
});

test('a failing batch or key does not stop the other keys', () => {
    const failedBatch = loadAdapter(TIZEN_10, { keyBatch: 'throw' });
    failedBatch.fireWindow('load');
    assert.equal(failedBatch.calls.keys.length, KEY_COUNT);

    const failedKey = loadAdapter(TIZEN_10, { failingKey: 'Info' });
    failedKey.fireWindow('load');
    assert.equal(failedKey.calls.keys.length, KEY_COUNT - 1);
    assert.ok(!failedKey.calls.keys.includes('Info'));
});

test('Pause is remapped on every page, even in a text field', () => {
    const context = loadAdapter(TIZEN_10);
    context.location.hash = '#/home';
    assert.ok(context.press(19).prevented);
    context.document.activeElement = new context.HTMLInputElement();
    assert.ok(context.press(19).prevented);
    assert.deepEqual(dispatchedCodes(context), ['Pause', 'Pause']);
});

test('digits 0 to 9 and Channel +/- only drive the video player', () => {
    const context = loadAdapter(TIZEN_10);
    context.location.hash = '#/home';
    assert.ok(!context.press(53).prevented);
    assert.ok(!context.press(427).prevented);
    assert.deepEqual(dispatchedCodes(context), []);

    context.location.hash = '#/video?id=1';
    for (const keyCode of [48, 57, 427, 428]) context.press(keyCode);
    context.press(47); // around the digits: not remote keys of the adapter
    context.press(58);
    assert.deepEqual(dispatchedCodes(context), ['Digit0', 'Digit9', 'MediaTrackNext', 'MediaTrackPrevious']);
});

test('only trusted events are remapped, once, with their repeat flag', () => {
    const context = loadAdapter(TIZEN_10);
    context.location.hash = '#/video';
    assert.ok(!context.press(53, { isTrusted: false }).prevented);
    assert.ok(!context.press(19, { code: 'Pause' }).prevented); // already the right code
    context.press(427, { repeat: true });
    assert.deepEqual(context.calls.dispatched.map((event: { code: string; repeat: boolean }) => [event.code, event.repeat]), [['MediaTrackNext', true]]);
});

test('keys keep their default behavior in a dialog or a text field', () => {
    const context = loadAdapter(TIZEN_10, { elements: { '.dialogContainer .dialog.opened': {} } });
    context.location.hash = '#/video';
    assert.ok(!context.press(53).prevented);
    assert.ok(!context.press(403).prevented);

    const withField = loadAdapter(TIZEN_10);
    withField.location.hash = '#/video';
    withField.document.activeElement = new withField.HTMLInputElement();
    assert.ok(!withField.press(53).prevented);
    assert.ok(!withField.press(406).prevented); // Blue does not leave a search field
    assert.deepEqual(dispatchedCodes(withField), []);
});

test('the Samsung keyboard Done and Cancel leave the field, not outside of one', () => {
    const context = loadAdapter(TIZEN_10);
    const field = new context.HTMLInputElement();
    context.document.activeElement = field;
    assert.ok(context.press(65376).prevented);
    assert.ok(context.press(65385).prevented);
    assert.equal(field.blurred, 2);
    assert.deepEqual(dispatchedCodes(context), ['ArrowDown', 'ArrowDown']);

    context.document.activeElement = null;
    assert.ok(!context.press(65376).prevented);
});

test('colour keys click the visible player buttons of the video player only', () => {
    let subtitles = 0;
    let audio = 0;
    let settings = 0;
    const context = loadAdapter(TIZEN_10, {
        elements: {
            '.btnSubtitles': { classList: { contains: () => false }, click: () => subtitles++ },
            '.btnAudio': { classList: { contains: (name: string) => name === 'hide' }, click: () => audio++ },
            '.btnVideoOsdSettings': { classList: { contains: () => false }, click: () => settings++ }
        }
    });

    context.location.hash = '#/home';
    assert.ok(!context.press(403).prevented);

    context.location.hash = '#/video';
    assert.ok(context.press(403).prevented); // Red
    context.press(10221); // Caption
    assert.ok(!context.press(404).prevented); // Green: hidden audio button, no audio track to choose
    context.press(10195); // MTS
    context.press(405); // Yellow
    assert.deepEqual([subtitles, audio, settings], [2, 0, 1]);
});

test('a colour key without its button on the page does nothing', () => {
    const context = loadAdapter(TIZEN_10);
    context.location.hash = '#/video';
    assert.ok(!context.press(405).prevented);
});

test('Info shows the video OSD and Blue opens the search', () => {
    const context = loadAdapter(TIZEN_10);
    context.location.hash = '#/home';
    context.press(457);
    context.press(406);
    context.location.hash = '#/video';
    context.press(457);
    assert.deepEqual(dispatchedCodes(context), ['Find', 'ArrowUp']);
});

test('Back hides the app when jellyfin-web exits less than 1 s after it, the Exit menu quits', () => {
    const context = loadAdapter(TIZEN_10);
    context.NativeShell.AppHost.exit();
    assert.deepEqual([context.calls.exit, context.calls.hide], [1, 0]);

    context.press(10009);
    context.clock.offset = 999;
    context.NativeShell.AppHost.exit();
    assert.deepEqual([context.calls.exit, context.calls.hide], [1, 1]);

    context.clock.offset = 1000;
    context.NativeShell.AppHost.exit();
    assert.deepEqual([context.calls.exit, context.calls.hide], [2, 1]);
});

test('without hide(), Back on the home screen quits', () => {
    const context = loadAdapter(TIZEN_10, { hide: false });
    context.press(10009);
    context.NativeShell.AppHost.exit();
    assert.equal(context.calls.exit, 1);
});
