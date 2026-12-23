import assert from 'node:assert/strict';
import { test } from 'node:test';
import { type Adapter, dispatchedCodes, type DomElement, FakeEvent, loadAdapter, logged, type Page, receivedKeys, TIZEN_10 } from '../helpers/adapter.ts';

// Media, channel, colour, Info, Caption, MTS, Search, Tools, digits
const KEYS = ['MediaPlay', 'MediaPause', 'MediaPlayPause', 'MediaStop', 'MediaTrackPrevious', 'MediaTrackNext', 'MediaRewind', 'MediaFastForward',
    'ChannelUp', 'ChannelDown', 'ColorF0Red', 'ColorF1Green', 'ColorF2Yellow', 'ColorF3Blue', 'Info', 'Caption', 'MTS', 'Search', 'Tools',
    '0', '1', '2', '3', '4', '5', '6', '7', '8', '9'];

const DIALOG = '<div class="dialogContainer"><div class="dialog opened"></div></div>';
const BUTTONS = '<button class="btnSubtitles"></button><button class="btnAudio hide"></button><button class="btnVideoOsdSettings"></button>';

const video = (page: Page = {}): Adapter => loadAdapter(TIZEN_10, { hash: '#/video', ...page });

/** Focuses a new element of the page (a text field of the search, for instance) */
function focus(adapter: Adapter, html: string): void {
    adapter.document.body.insertAdjacentHTML('beforeend', html);
    const element = adapter.document.querySelector('#focused');
    assert.ok(element, 'no #focused element');
    element.focus();
    assert.equal(adapter.document.activeElement, element);
}

test('the remote keys are registered at load, in one batch when the TV has it', async () => {
    const batch = loadAdapter(TIZEN_10, { keyBatch: 'ok' });
    await batch.advance(0);
    assert.equal(batch.calls.batches, 1);
    assert.deepEqual(batch.calls.keys, KEYS);

    const single = loadAdapter(TIZEN_10);
    assert.deepEqual(single.calls.keys, KEYS);
});

test('a failing batch (exception or error callback) or key does not stop the other keys', async () => {
    for (const keyBatch of ['throw', 'error'] as const) {
        const failedBatch = loadAdapter(TIZEN_10, { keyBatch });
        await failedBatch.advance(0);
        assert.equal(failedBatch.calls.batches, 1);
        assert.deepEqual(failedBatch.calls.keys, KEYS, keyBatch);
    }

    const failedKey = loadAdapter(TIZEN_10, { failingKey: 'Info' });
    assert.deepEqual(failedKey.calls.keys, KEYS.filter((key) => key !== 'Info'));
    assert.deepEqual(logged(failedKey, 'warn'), ['Cannot register key Info']);
});

test('only the keys the remote of the TV has are registered; a failing list registers them all', () => {
    const adapter = loadAdapter(TIZEN_10, { supportedKeys: ['VolumeUp', '0', 'Search', 'Info', 'MediaPlay'] });
    assert.deepEqual(adapter.calls.keys, ['MediaPlay', 'Info', 'Search', '0']);
    assert.deepEqual(logged(adapter, 'warn'), []);

    const failing = loadAdapter(TIZEN_10, { supportedKeys: 'throw' });
    assert.deepEqual(failing.calls.keys, KEYS);
    assert.deepEqual(logged(failing, 'warn'), ['getSupportedKeys failed']);
});

test('keys the TV cannot register yet at load are registered at the window load', () => {
    const late = loadAdapter(TIZEN_10, { tvinputdevice: 'late' });
    assert.deepEqual(late.calls.keys, []);
    assert.deepEqual(logged(late, 'warn'), ['Cannot register the keys yet, retrying at load']);
    late.load();
    assert.deepEqual(late.calls.keys, KEYS);
    // The remapping does not wait for it
    assert.ok(loadAdapter(TIZEN_10, { tvinputdevice: 'late' }).press(19).defaultPrevented);

    const never = loadAdapter(TIZEN_10, { tvinputdevice: false });
    never.load();
    assert.deepEqual(never.calls.keys, []);
    assert.deepEqual(logged(never, 'error'), ['Cannot register the keys']);
    assert.deepEqual(never.calls.errors, []);
});

test('Pause is remapped on every page, even in a text field', () => {
    const adapter = loadAdapter(TIZEN_10, { hash: '#/home' });
    assert.ok(adapter.press(19).defaultPrevented);
    focus(adapter, '<input id="focused" type="search">');
    assert.ok(adapter.press(19).defaultPrevented);
    assert.deepEqual(dispatchedCodes(adapter), ['Pause', 'Pause']);
    // Sent to the focused element, and the original key is stopped
    assert.deepEqual(adapter.calls.keydowns.map((key) => key.target), ['body', 'input']);
    assert.deepEqual(receivedKeys(adapter), []);
});

test('digits 0 to 9 and Channel +/- only drive the video player', () => {
    const adapter = loadAdapter(TIZEN_10, { hash: '#/home' });
    assert.ok(!adapter.press(53).defaultPrevented);
    assert.ok(!adapter.press(427).defaultPrevented);
    assert.deepEqual(dispatchedCodes(adapter), []);
    assert.deepEqual(receivedKeys(adapter), [53, 427]);

    adapter.location.hash = '#/video?id=1';
    for (const keyCode of [48, 57, 427, 428]) assert.ok(adapter.press(keyCode).defaultPrevented, String(keyCode));
    // Around the digits: not remote keys of the adapter
    assert.ok(!adapter.press(47).defaultPrevented);
    assert.ok(!adapter.press(58).defaultPrevented);
    assert.deepEqual(dispatchedCodes(adapter), ['Digit0', 'Digit9', 'MediaTrackNext', 'MediaTrackPrevious']);
    assert.deepEqual(receivedKeys(adapter), [53, 427, 47, 58]);
});

test('the video page is #/video only, with or without query', () => {
    for (const [hash, remapped] of [['#/video', true], ['#/video?id=1', true], ['#/videos', false], ['#/video/x', false], ['#/home?next=/video', false], ['', false]] as const) {
        assert.equal(loadAdapter(TIZEN_10, { hash }).press(53).defaultPrevented, remapped, hash);
    }
});

test('only trusted events are remapped, once, with their repeat flag', () => {
    const adapter = video();
    assert.ok(!adapter.press(53, { trusted: false }).defaultPrevented);
    assert.ok(!adapter.press(19, { code: 'Pause' }).defaultPrevented); // already the right code
    adapter.press(53, { repeat: true });
    assert.deepEqual(adapter.calls.keydowns.map((key) => [key.code, key.trusted, key.repeat]), [
        ['', false, false], // the untrusted one, as it was
        ['Pause', true, false],
        ['Digit5', false, true]
    ]);
});

test('keys keep their default behavior in an open dialog, not in a closed one', () => {
    const adapter = video({ html: DIALOG + BUTTONS });
    assert.ok(!adapter.press(53).defaultPrevented);
    assert.ok(!adapter.press(403).defaultPrevented);
    assert.ok(adapter.press(406).defaultPrevented); // Blue (search) everywhere
    assert.deepEqual(receivedKeys(adapter), [53, 403]);

    const closed = video({ html: '<div class="dialogContainer"><div class="dialog"></div></div>' });
    assert.ok(closed.press(53).defaultPrevented);
});

test('keys keep their default behavior in a text field, not on other inputs', () => {
    // input.type as the browsers give it: lowercase, 'text' for an unknown type
    for (const html of ['<input id="focused">', '<input id="focused" type="text">', '<input id="focused" type="SEARCH">', '<input id="focused" type="unknown">', '<textarea id="focused"></textarea>']) {
        const adapter = video({ html: BUTTONS });
        focus(adapter, html);
        assert.ok(!adapter.press(53).defaultPrevented, html);
        assert.ok(!adapter.press(406).defaultPrevented, html); // Blue does not leave a search field
        assert.ok(!adapter.press(403).defaultPrevented, html);
        assert.deepEqual(dispatchedCodes(adapter), [], html);
    }

    for (const type of ['button', 'checkbox', 'radio', 'range', 'submit', 'CHECKBOX', 'Submit']) {
        const adapter = video();
        focus(adapter, '<input id="focused" type="' + type + '">');
        assert.ok(adapter.press(53).defaultPrevented, type);
    }
});

test('the Samsung keyboard Done and Cancel leave the field, not outside of one', () => {
    const adapter = loadAdapter(TIZEN_10);
    let blurs = 0;
    for (const keyCode of [65376, 65385]) {
        focus(adapter, '<input id="focused">');
        adapter.document.querySelector('#focused')!.addEventListener('blur', () => blurs++);
        assert.ok(adapter.press(keyCode).defaultPrevented);
        assert.equal(adapter.document.activeElement, adapter.document.body);
        adapter.document.querySelector('#focused')!.remove();
    }
    assert.equal(blurs, 2);
    assert.deepEqual(adapter.calls.keydowns.filter((key) => !key.trusted).map((key) => [key.code, key.target]), [['ArrowDown', 'body'], ['ArrowDown', 'body']]);

    assert.ok(!adapter.press(65376).defaultPrevented);
    // Done and Cancel go on to jellyfin-web (no field focused there any more)
    assert.deepEqual(receivedKeys(adapter), [65376, 65385, 65376]);
});

test('colour keys click the visible player buttons of the video player only', () => {
    const adapter = loadAdapter(TIZEN_10, { html: BUTTONS, hash: '#/home' });
    const clicks: string[] = [];
    for (const name of ['btnSubtitles', 'btnAudio', 'btnVideoOsdSettings']) {
        adapter.document.querySelector('.' + name)!.addEventListener('click', () => clicks.push(name));
    }

    assert.ok(!adapter.press(403).defaultPrevented);

    adapter.location.hash = '#/video';
    assert.ok(adapter.press(403).defaultPrevented); // Red
    assert.ok(adapter.press(10221).defaultPrevented); // Caption
    assert.ok(!adapter.press(404).defaultPrevented); // Green: hidden audio button, no audio track to choose
    assert.ok(!adapter.press(10195).defaultPrevented); // MTS
    assert.ok(adapter.press(405).defaultPrevented); // Yellow
    assert.deepEqual(clicks, ['btnSubtitles', 'btnSubtitles', 'btnVideoOsdSettings']);
    assert.deepEqual(receivedKeys(adapter), [403, 404, 10195]);

    // The audio button shows up: an audio track to choose
    adapter.document.querySelector('.btnAudio')!.classList.remove('hide');
    adapter.press(404);
    assert.deepEqual(clicks.slice(3), ['btnAudio']);
});

test('the buttons are the ones of the player on the screen, not of a player left before, kept hidden', () => {
    const buttons = (id: string, hidden: string): string => `<div class="mainAnimatedPage ${hidden}" id="${id}"><button class="btnSubtitles hide"></button><button class="btnVideoOsdSettings"></button></div>`;
    const adapter = loadAdapter(TIZEN_10, { html: buttons('old', 'hide') + buttons('shown', ''), hash: '#/video' });
    const clicks: string[] = [];
    for (const id of ['old', 'shown']) {
        for (const button of adapter.document.querySelectorAll(`#${id} button`)) button.addEventListener('click', () => clicks.push(id));
    }
    adapter.press(405);
    assert.deepEqual(clicks, ['shown']);
    // No subtitles in this one, whatever the one before had
    adapter.document.querySelector('#old .btnSubtitles')!.classList.remove('hide');
    assert.ok(!adapter.press(403).defaultPrevented);
    assert.deepEqual(clicks, ['shown']);
});

test('a colour key without its button on the page does nothing', () => {
    const adapter = video();
    assert.ok(!adapter.press(405).defaultPrevented);
    assert.deepEqual(receivedKeys(adapter), [405]);
});

test('Blue opens the search; Info without a video in the player goes to jellyfin-web as it is (see stats.test.ts)', () => {
    const adapter = loadAdapter(TIZEN_10, { hash: '#/home' });
    assert.ok(!adapter.press(457).defaultPrevented);
    adapter.press(406);
    adapter.location.hash = '#/video';
    assert.ok(!adapter.press(457).defaultPrevented);
    assert.deepEqual(dispatchedCodes(adapter), ['Find']);
    assert.deepEqual(receivedKeys(adapter), [457, 457]);
});

/** The exit confirmation of jellyfin-web (action sheet), opened: its Yes and No buttons */
function openExitDialog(adapter: Adapter): { yes: DomElement; no: DomElement; close(): void } {
    adapter.document.body.insertAdjacentHTML('beforeend', '<div class="dialogContainer"><div class="dialog actionSheet opened">'
        + '<button class="actionSheetMenuItem" data-id="yes"><div class="listItemBody"></div></button>'
        + '<button class="actionSheetMenuItem" data-id="no"><div class="listItemBody"></div></button></div></div>');
    const find = (selector: string): DomElement => adapter.document.querySelector(selector)!;
    return { yes: find('[data-id="yes"] .listItemBody'), no: find('[data-id="no"] .listItemBody'), close: () => find('.dialogContainer').remove() };
}
const exits = (adapter: Adapter): number[] => [adapter.calls.exit, adapter.calls.hide];

test('Back on the home screen, then Yes whatever the time taken: the app is hidden, once', async () => {
    const adapter = loadAdapter(TIZEN_10);
    assert.ok(!adapter.press(10009).defaultPrevented); // jellyfin-web handles Back
    const dialog = openExitDialog(adapter);
    await adapter.advance(60_000);
    adapter.press(40); // Down, Up: No, Yes
    adapter.press(38);
    adapter.click(dialog.yes);
    dialog.close();
    await adapter.advance(500); // jellyfin-web goes back in the history before it exits
    adapter.NativeShell.AppHost.exit();
    assert.deepEqual(exits(adapter), [0, 1]);

    adapter.NativeShell.AppHost.exit();
    assert.deepEqual(exits(adapter), [1, 1]);
});

test('the Exit menu quits, also just after a Back or a confirmation answered No or Back', () => {
    const answers: ((adapter: Adapter) => void)[] = [
        () => {}, // no Back at all
        (adapter) => void adapter.press(10009),
        (adapter) => {
            adapter.press(10009);
            const dialog = openExitDialog(adapter);
            adapter.click(dialog.no);
            dialog.close();
        },
        (adapter) => {
            adapter.press(10009);
            const dialog = openExitDialog(adapter);
            adapter.press(10009);
            dialog.close();
        }
    ];
    for (const answer of answers) {
        const adapter = loadAdapter(TIZEN_10, { html: '<button class="exit"></button>' });
        answer(adapter);
        adapter.click(adapter.document.querySelector('.exit')!);
        const dialog = openExitDialog(adapter);
        adapter.click(dialog.yes);
        dialog.close();
        adapter.NativeShell.AppHost.exit();
        assert.deepEqual(exits(adapter), [1, 0]);
    }
});

test('the exit asked by Back is forgotten at once: No, Back in the confirmation, another page', () => {
    const forgets: ((adapter: Adapter) => void)[] = [
        (adapter) => void adapter.click(openExitDialog(adapter).no),
        (adapter) => {
            openExitDialog(adapter);
            adapter.press(10009);
        },
        (adapter) => void (adapter.window.dispatchEvent as (event: FakeEvent) => boolean)(new FakeEvent('hashchange'))
    ];
    for (const forget of forgets) {
        const adapter = loadAdapter(TIZEN_10);
        adapter.press(10009);
        forget(adapter);
        adapter.NativeShell.AppHost.exit();
        assert.deepEqual(exits(adapter), [1, 0]);
    }
});

test('without hide(), Back on the home screen quits', () => {
    const adapter = loadAdapter(TIZEN_10, { hide: false });
    adapter.press(10009);
    adapter.NativeShell.AppHost.exit();
    assert.deepEqual([adapter.calls.exit, adapter.calls.hide], [1, 0]);
});

// --- Colour keys of the Tizen settings ------------------------------------------------------------

const CHAPTERS = '<button class="btnPreviousChapter"></button><button class="btnNextChapter"></button><button class="btnSubtitles"></button><button class="btnAudio"></button><button class="btnVideoOsdSettings"></button>';

/** The player buttons clicked, by class */
function recordClicks(adapter: Adapter): string[] {
    const clicks: string[] = [];
    for (const name of ['btnPreviousChapter', 'btnNextChapter', 'btnSubtitles', 'btnAudio', 'btnVideoOsdSettings']) {
        adapter.document.querySelector('.' + name)?.addEventListener('click', () => clicks.push(name));
    }
    return clicks;
}

test('each colour key clicks the player button of its action', () => {
    const adapter = video({ html: CHAPTERS, storage: { 'tizen.keyRed': 'previousChapter', 'tizen.keyGreen': 'nextChapter', 'tizen.keyYellow': 'subtitles', 'tizen.keyBlue': 'audio' } });
    const clicks = recordClicks(adapter);
    for (const keyCode of [403, 404, 405, 406]) assert.ok(adapter.press(keyCode).defaultPrevented, String(keyCode));
    assert.deepEqual(clicks, ['btnPreviousChapter', 'btnNextChapter', 'btnSubtitles', 'btnAudio']);
    adapter.store.set('tizen.keyRed', 'settings');
    adapter.press(403);
    assert.deepEqual(clicks.slice(4), ['btnVideoOsdSettings']);
    assert.deepEqual(receivedKeys(adapter), []);
    assert.deepEqual(dispatchedCodes(adapter), []);
});

test('a held key acts once: its repeats are kept from jellyfin-web, without action', () => {
    const adapter = video({ html: CHAPTERS, storage: { 'tizen.keyRed': 'osd' } });
    const clicks = recordClicks(adapter);
    const hold = (keyCode: number): void => {
        for (const repeat of [false, true, true]) assert.ok(adapter.press(keyCode, { repeat }).defaultPrevented, String(keyCode));
    };
    for (const keyCode of [404, 10221, 10195, 10135]) hold(keyCode); // Green, CC, MTS, Tools
    assert.deepEqual(clicks, ['btnAudio', 'btnSubtitles', 'btnAudio', 'btnVideoOsdSettings']);
    for (const keyCode of [403, 406, 10225]) hold(keyCode); // Red: the player controls, Blue and Search: the search
    assert.deepEqual(dispatchedCodes(adapter), ['ArrowUp', 'Find', 'Find']);
    // Channel +: one item, not one per repeat; the digits still repeat
    hold(427);
    hold(53);
    assert.deepEqual(dispatchedCodes(adapter).slice(3), ['MediaTrackNext', 'Digit5', 'Digit5', 'Digit5']);
    assert.deepEqual(receivedKeys(adapter), []);
});

test('CC and MTS stay the subtitles and the audio track whatever the colour keys', () => {
    const adapter = video({ html: CHAPTERS, storage: { 'tizen.keyRed': 'none', 'tizen.keyGreen': 'nextChapter' } });
    const clicks = recordClicks(adapter);
    adapter.press(10221);
    adapter.press(10195);
    assert.deepEqual(clicks, ['btnSubtitles', 'btnAudio']);
});

test('Search opens the search on every page, Tools the playback settings of the video player', () => {
    const adapter = video({ html: CHAPTERS });
    const clicks = recordClicks(adapter);
    assert.ok(adapter.press(10135).defaultPrevented);
    assert.deepEqual(clicks, ['btnVideoOsdSettings']);
    adapter.location.hash = '#/home';
    assert.ok(adapter.press(10225).defaultPrevented);
    assert.deepEqual(dispatchedCodes(adapter), ['Find']);
    assert.deepEqual(receivedKeys(adapter), []);
});

test('a chapter button hidden (one chapter or none) or out of the video player: the key goes on to jellyfin-web', () => {
    const adapter = video({ html: '<button class="btnNextChapter hide"></button>', storage: { 'tizen.keyRed': 'nextChapter' } });
    const clicks = recordClicks(adapter);
    assert.ok(!adapter.press(403).defaultPrevented);
    adapter.location.hash = '#/home';
    adapter.document.querySelector('.btnNextChapter')!.classList.remove('hide');
    assert.ok(!adapter.press(403).defaultPrevented);
    assert.deepEqual(clicks, []);
    assert.deepEqual(receivedKeys(adapter), [403, 403]);
});

test('a colour key set to None goes to jellyfin-web as it is, on every page', () => {
    const adapter = video({ html: BUTTONS, storage: { 'tizen.keyRed': 'none', 'tizen.keyBlue': 'none' } });
    const clicks = recordClicks(adapter);
    assert.ok(!adapter.press(403).defaultPrevented);
    assert.ok(!adapter.press(406).defaultPrevented);
    adapter.location.hash = '#/home';
    assert.ok(!adapter.press(406).defaultPrevented);
    assert.deepEqual(clicks, []);
    assert.deepEqual(dispatchedCodes(adapter), []);
    assert.deepEqual(receivedKeys(adapter), [403, 406, 406]);
});

test('the search on another colour key works on every page and in a dialog, not in a text field', () => {
    const adapter = loadAdapter(TIZEN_10, { hash: '#/home', storage: { 'tizen.keyYellow': 'search' } });
    assert.ok(adapter.press(405).defaultPrevented);
    adapter.document.body.insertAdjacentHTML('beforeend', DIALOG);
    assert.ok(adapter.press(405).defaultPrevented);
    focus(adapter, '<input id="focused" type="search">');
    assert.ok(!adapter.press(405).defaultPrevented);
    assert.deepEqual(dispatchedCodes(adapter), ['Find', 'Find']);
});

test('the player controls on a colour key: in the video player only, as Up', () => {
    const adapter = loadAdapter(TIZEN_10, { hash: '#/home', storage: { 'tizen.keyBlue': 'osd' } });
    assert.ok(!adapter.press(406).defaultPrevented); // no search any more
    adapter.location.hash = '#/video';
    assert.ok(adapter.press(406).defaultPrevented);
    adapter.document.body.insertAdjacentHTML('beforeend', DIALOG);
    assert.ok(!adapter.press(406).defaultPrevented);
    assert.deepEqual(dispatchedCodes(adapter), ['ArrowUp']);
    assert.deepEqual(receivedKeys(adapter), [406, 406]);
});

test('a colour key action changed in the settings applies at the next key, an unknown one is the default', () => {
    const adapter = video({ html: CHAPTERS, storage: { 'tizen.keyRed': 'unknown' } });
    const clicks = recordClicks(adapter);
    adapter.press(403);
    adapter.store.set('tizen.keyRed', 'nextChapter');
    adapter.press(403);
    assert.deepEqual(clicks, ['btnSubtitles', 'btnNextChapter']);
});
