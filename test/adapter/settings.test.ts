import assert from 'node:assert/strict';
import { test } from 'node:test';
import { type Adapter, background, type DomElement, FakeEvent, loadAdapter, logged, type Page, playback, POSITION, RESTART, receivedKeys, SERVER_STREAM, TIZEN_10 } from '../helpers/adapter.ts';

// The Settings page of jellyfin-web 12.4 (React, user/settings) as it renders on a TV
const entry = (name: string, icon: string, text: string): string =>
    `<a class="emby-button ${name} listItem-border show-focus" href="#/${name}" style="display:block;margin:0;padding:0">`
    + `<div class="listItem"><span class="material-icons listItemIcon listItemIcon-transparent ${icon}" aria-hidden="true"></span>`
    + `<div class="listItemBody"><div class="listItemBodyText">${text}</div></div></div></a>`;
const page = (id: string, sections = true): string => `<div id="${id}" data-role="page" class="page libraryPage userPreferencesPage noSecondaryNavPage mainAnimatedPage">`
    + '<div class="padded-left padded-right padded-bottom-page padded-top"><div class="readOnlyContent">'
    + (sections
        ? '<div class="verticalSection verticalSection-extrabottompadding"><h2 class="sectionTitle headerUsername">User</h2>'
            + entry('lnkUserProfile', 'person', 'Profile') + entry('lnkDisplayPreferences', 'tv', 'Display') + '</div>'
            + '<div class="userSection verticalSection verticalSection-extrabottompadding">' + entry('btnLogout', 'exit_to_app', 'Sign out') + '</div>'
        : '')
    + '</div></div></div>';
const MENU = page('myPreferencesMenuPage');

const KEY_UP = 38;
const KEY_DOWN = 40;
const KEY_LEFT = 37;
const KEY_RIGHT = 39;
const KEY_ENTER = 13;
const KEY_ESCAPE = 27;
const KEY_BACK = 10009;
const KEY_BLUE = 406;

/** jellyfin-web shows a page: its Page component dispatches viewshow on the page element */
function show(adapter: Adapter, id = 'myPreferencesMenuPage'): DomElement {
    const element = adapter.document.querySelector('#' + id)!;
    element.dispatchEvent(new FakeEvent('viewshow', { bubbles: true }));
    return element;
}

function entries(adapter: Adapter): DomElement[] {
    return Array.from(adapter.document.querySelectorAll('.lnkTizenSettings'));
}

/** The settings in localStorage (other parts write their own keys at load) */
const stored = (adapter: Adapter): string[] => ['tizenDebug', 'tizen.restartAfterBackground', 'tizen.backHidesApp'].filter((key) => adapter.store.has(key));
const dialog = (adapter: Adapter): DomElement | null => adapter.document.querySelector('.tizenSettingsDialog');
const inputs = (adapter: Adapter): (DomElement & { checked: boolean })[] =>
    Array.from(adapter.document.querySelectorAll('.tizenSettingsDialog input')) as (DomElement & { checked: boolean })[];
const focusedName = (adapter: Adapter): string => {
    const element = adapter.document.activeElement!;
    return element.getAttribute('data-setting') ?? element.getAttribute('class') ?? element.localName;
};

/** The menu page shown, its Tizen entry clicked */
function openDialog(options: Page = {}): Adapter {
    const adapter = loadAdapter(TIZEN_10, { html: MENU, hash: '#/mypreferencesmenu', ...options });
    show(adapter);
    assert.equal(adapter.click(entries(adapter)[0]!), false, 'the # link is not followed');
    assert.ok(dialog(adapter), 'dialog open');
    return adapter;
}

// --- The entry ------------------------------------------------------------------------------------

test('the Tizen entry is added once to the preferences of the Settings page, as the native ones', () => {
    const adapter = loadAdapter(TIZEN_10, { html: MENU });
    assert.equal(entries(adapter).length, 0); // a count: a failing diff of DOM nodes takes gigabytes // not before the page is shown
    const menu = show(adapter);
    show(adapter); // shown again
    const added = entries(adapter);
    assert.equal(added.length, 1);
    const [link] = added;
    // Last of the first section
    assert.equal(link!.closest('.verticalSection'), menu.querySelector('.verticalSection'));
    assert.equal((menu.querySelector('.verticalSection') as unknown as { lastElementChild: unknown }).lastElementChild, link);
    for (const name of ['emby-button', 'listItem-border', 'show-focus']) assert.ok(link!.classList.contains(name), name);
    assert.equal(link!.localName, 'a');
    assert.equal(link!.getAttribute('href'), '#');
    assert.ok(link!.querySelector('.listItem > .material-icons.listItemIcon.listItemIcon-transparent'));
    assert.equal(link!.querySelector('.listItemBody .listItemBodyText')!.innerHTML, 'Tizen');
});

test('a new Settings page (shown again by React) gets its own entry', () => {
    const adapter = loadAdapter(TIZEN_10, { html: MENU });
    show(adapter).remove();
    adapter.document.body.insertAdjacentHTML('beforeend', MENU);
    show(adapter);
    assert.equal(entries(adapter).length, 1);
    assert.ok(entries(adapter)[0]!.isConnected);
});

test('no entry on the other pages, nor on a Settings page without its list (logged with the debug logs)', () => {
    const other = loadAdapter(TIZEN_10, { html: page('homePage') });
    show(other, 'homePage');
    other.document.body.dispatchEvent(new FakeEvent('viewshow', { bubbles: true }));
    assert.equal(entries(other).length, 0); // a count: a failing diff of DOM nodes takes gigabytes

    const empty = loadAdapter(TIZEN_10, { html: page('myPreferencesMenuPage', false), storage: { tizenDebug: 'true' } });
    show(empty);
    assert.equal(entries(empty).length, 0); // a count: a failing diff of DOM nodes takes gigabytes
    assert.ok(logged(empty, 'log').includes('Tizen settings: no preferences list in the Settings page'));

    // A section without the native entries
    const changed = loadAdapter(TIZEN_10, { html: '<div id="myPreferencesMenuPage"><div class="verticalSection"><a class="other"></a></div></div>' });
    show(changed);
    assert.equal(entries(changed).length, 0); // a count: a failing diff of DOM nodes takes gigabytes
});

// --- The dialog -----------------------------------------------------------------------------------

test('the entry opens the dialog, focused on the first option, with the defaults', () => {
    const adapter = openDialog();
    assert.ok(adapter.document.querySelector('body > .dialogBackdrop.dialogBackdropOpened'));
    assert.ok(adapter.document.querySelector('body > .dialogContainer > .dialog.opened.focuscontainer'));
    assert.deepEqual(inputs(adapter).map((input) => [input.getAttribute('data-setting'), input.checked]),
        [['debug', false], ['restartAfterBackground', true], ['backHidesApp', true]]);
    for (const input of inputs(adapter)) {
        assert.ok(input.classList.contains('emby-checkbox'));
        assert.ok(input.closest('.emby-checkbox-label')!.querySelector('.checkboxLabel + .checkboxOutline .checkboxIcon-checked'));
    }
    assert.equal(focusedName(adapter), 'debug');
    // A second click while it is open: one dialog
    adapter.click(entries(adapter)[0]!);
    assert.equal(adapter.document.querySelectorAll('.tizenSettingsDialog').length, 1);
    assert.deepEqual(stored(adapter), []); // nothing written by opening it
});

test('the dialog shows the stored values, an unknown value is the default', () => {
    const adapter = openDialog({ storage: { tizenDebug: 'true', 'tizen.restartAfterBackground': 'false', 'tizen.backHidesApp': 'yes' } });
    assert.deepEqual(inputs(adapter).map((input) => input.checked), [true, false, true]);
});

test('Up and Down move the focus within the dialog, Left and Right do nothing, no key goes to jellyfin-web', () => {
    const adapter = openDialog();
    const path: string[] = [];
    for (const key of [KEY_UP, KEY_DOWN, KEY_DOWN, KEY_DOWN, KEY_DOWN, KEY_LEFT, KEY_RIGHT, KEY_UP]) {
        const event = adapter.press(key);
        assert.ok(event.defaultPrevented, String(key));
        path.push(focusedName(adapter));
    }
    const close = 'raised button-cancel block emby-button tizenSettingsClose';
    assert.deepEqual(path, ['debug', 'restartAfterBackground', 'backHidesApp', close, close, close, close, 'backHidesApp']);
    // Blue (search) is not turned into Find by src/keys.ts either
    adapter.press(KEY_BLUE);
    assert.deepEqual(adapter.calls.keydowns, []);
    assert.ok(dialog(adapter));
});

test('the focus outside the dialog: Up and Down go to its first option, Enter does nothing', () => {
    const adapter = openDialog();
    adapter.document.body.focus();
    adapter.press(KEY_ENTER);
    assert.ok(dialog(adapter));
    assert.deepEqual(stored(adapter), []);
    adapter.press(KEY_DOWN);
    assert.equal(focusedName(adapter), 'debug');

    adapter.press(KEY_DOWN);
    adapter.document.body.focus();
    adapter.press(KEY_UP);
    assert.equal(focusedName(adapter), 'debug');
});

test('Enter toggles the focused option and stores it', () => {
    const adapter = openDialog();
    adapter.press(KEY_DOWN);
    adapter.press(KEY_ENTER);
    assert.equal(inputs(adapter)[1]!.checked, false);
    assert.equal(adapter.store.get('tizen.restartAfterBackground'), 'false');
    adapter.press(KEY_DOWN);
    adapter.press(KEY_ENTER);
    assert.equal(adapter.store.get('tizen.backHidesApp'), 'false');
    adapter.press(KEY_ENTER);
    assert.equal(adapter.store.get('tizen.backHidesApp'), 'true');
    assert.equal(inputs(adapter)[2]!.checked, true);
    assert.equal(adapter.store.get('tizenDebug'), undefined);
    assert.deepEqual(receivedKeys(adapter), []);
});

test('a pointer click on a checkbox stores it too', () => {
    const adapter = openDialog();
    const input = inputs(adapter)[0]!;
    input.checked = true;
    input.dispatchEvent(new FakeEvent('change', { bubbles: true }));
    assert.equal(adapter.store.get('tizenDebug'), 'true');
});

test('Back closes the dialog without leaving the page: jellyfin-web and the exit of src/keys.ts do not see it', async () => {
    const adapter = openDialog({ storage: { 'tizen.backHidesApp': 'true' } });
    adapter.location.hash = '#/mypreferencesmenu';
    const event = adapter.press(KEY_BACK);
    assert.ok(event.defaultPrevented);
    assert.equal(dialog(adapter), null);
    assert.equal(adapter.document.querySelector('.tizenSettingsBackdrop'), null);
    assert.deepEqual(receivedKeys(adapter), []);
    assert.equal(adapter.location.hash, '#/mypreferencesmenu');
    // The focus is back on the entry
    assert.equal(adapter.document.activeElement, entries(adapter)[0]);
    // Not a Back of src/keys.ts: an exit now quits
    await adapter.advance(500);
    adapter.NativeShell.AppHost.exit();
    assert.deepEqual([adapter.calls.exit, adapter.calls.hide], [1, 0]);

    // Closed: the keys go to jellyfin-web again
    adapter.press(KEY_BACK);
    assert.deepEqual(receivedKeys(adapter), [KEY_BACK]);
});

test('Escape and Enter on Close close the dialog too, it opens again', () => {
    const adapter = openDialog();
    adapter.press(KEY_ESCAPE);
    assert.equal(dialog(adapter), null);

    adapter.click(entries(adapter)[0]!);
    for (let i = 0; i < 3; i++) adapter.press(KEY_DOWN);
    adapter.press(KEY_ENTER);
    assert.equal(dialog(adapter), null);
    assert.deepEqual(stored(adapter), []);

    adapter.click(entries(adapter)[0]!);
    adapter.click(adapter.document.querySelector('.tizenSettingsClose')!);
    assert.equal(dialog(adapter), null);
});

test('labels in French with a French jellyfin-web or TV, in English otherwise', () => {
    const title = (adapter: Adapter): string => adapter.document.querySelector('.formDialogHeaderTitle')!.innerHTML;
    const lang = (adapter: Adapter, value: string): void => (adapter.document as unknown as { documentElement: DomElement }).documentElement.setAttribute('lang', value);

    const english = openDialog();
    assert.equal(title(english), 'Tizen settings');
    assert.equal(english.document.querySelector('.tizenSettingsClose')!.innerHTML, 'Close');
    assert.equal(english.document.querySelector('.checkboxLabel')!.innerHTML, 'Debug logs');

    const french = loadAdapter(TIZEN_10, { html: MENU });
    lang(french, 'fr');
    show(french);
    french.click(entries(french)[0]!);
    assert.equal(title(french), 'Paramètres Tizen');
    assert.equal(french.document.querySelector('.tizenSettingsClose')!.innerHTML, 'Fermer');
    assert.equal(french.document.querySelector('.checkboxLabel')!.innerHTML, 'Journaux de débogage');

    // No lang attribute: the language of the TV
    const tv = loadAdapter(TIZEN_10, { html: MENU });
    (tv.navigator as { language?: string }).language = 'FR-ca';
    show(tv);
    tv.click(entries(tv)[0]!);
    assert.equal(title(tv), 'Paramètres Tizen');

    const german = loadAdapter(TIZEN_10, { html: MENU });
    lang(german, 'de');
    (german.navigator as { language?: string }).language = 'fr';
    show(german);
    german.click(entries(german)[0]!);
    assert.equal(title(german), 'Tizen settings');
});

// --- The options ----------------------------------------------------------------------------------

test('debug logs: on and off at once, no restart', () => {
    const adapter = openDialog();
    const appNameLogs = (): number => logged(adapter, 'log').filter((message) => message === 'AppHost.appName').length;
    adapter.NativeShell.AppHost.appName();
    assert.equal(appNameLogs(), 0);

    adapter.press(KEY_ENTER); // debug on
    assert.equal(adapter.store.get('tizenDebug'), 'true');
    adapter.NativeShell.AppHost.appName();
    assert.equal(appNameLogs(), 1);
    assert.ok(logged(adapter, 'log').includes('Tizen setting'));

    adapter.press(KEY_ENTER); // debug off
    assert.equal(adapter.store.get('tizenDebug'), 'false');
    adapter.NativeShell.AppHost.appName();
    assert.equal(appNameLogs(), 1);
});

test('the debug logs stored by the dialog are on at the next start', () => {
    const adapter = loadAdapter(TIZEN_10, { storage: { tizenDebug: 'true' } });
    adapter.NativeShell.AppHost.appName();
    assert.ok(logged(adapter, 'log').includes('AppHost.appName'));
});

test('restart off: a server stream after a long background only resumes, no PlayNow, no error', async () => {
    const { adapter, media, requests } = playback({ src: SERVER_STREAM });
    adapter.store.set('tizen.restartAfterBackground', 'false');
    await background(adapter, media, 600_000);
    assert.deepEqual(requests, []);
    assert.equal(media.paused, false);
    assert.equal(media.currentTime, POSITION);
    assert.deepEqual(logged(adapter, 'warn'), []);
    assert.deepEqual(logged(adapter, 'error'), []);

    // On again: the next long background restarts
    adapter.store.set('tizen.restartAfterBackground', 'true');
    await background(adapter, media, 600_000);
    assert.deepEqual(requests, [RESTART]);
});

test('Back on the home screen keeps the app in the background: off, the app quits, on both sides of 1 s', async () => {
    const off = loadAdapter(TIZEN_10, { storage: { 'tizen.backHidesApp': 'false' } });
    off.press(KEY_BACK);
    await off.advance(999);
    off.NativeShell.AppHost.exit();
    assert.deepEqual([off.calls.exit, off.calls.hide], [1, 0]);
    await off.advance(1);
    off.NativeShell.AppHost.exit();
    assert.deepEqual([off.calls.exit, off.calls.hide], [2, 0]);

    // Turned off in the dialog, then on again
    const adapter = openDialog();
    adapter.press(KEY_DOWN);
    adapter.press(KEY_DOWN);
    adapter.press(KEY_ENTER); // off
    adapter.press(KEY_BACK); // closes the dialog
    adapter.press(KEY_BACK); // Back of jellyfin-web
    await adapter.advance(999);
    adapter.NativeShell.AppHost.exit();
    assert.deepEqual([adapter.calls.exit, adapter.calls.hide], [1, 0]);

    adapter.store.set('tizen.backHidesApp', 'true');
    adapter.press(KEY_BACK);
    await adapter.advance(999);
    adapter.NativeShell.AppHost.exit();
    assert.deepEqual([adapter.calls.exit, adapter.calls.hide], [1, 1]);
    await adapter.advance(1);
    adapter.NativeShell.AppHost.exit();
    assert.deepEqual([adapter.calls.exit, adapter.calls.hide], [2, 1]);
});

test('a localStorage that throws: the defaults, a change applies until the restart', () => {
    const adapter = openDialog({ storageError: true });
    assert.deepEqual(inputs(adapter).map((input) => input.checked), [false, true, true]);
    adapter.press(KEY_ENTER);
    adapter.NativeShell.AppHost.appName();
    assert.ok(logged(adapter, 'log').includes('AppHost.appName'));
    assert.ok(logged(adapter, 'warn').includes('Cannot write tizenDebug'));
    assert.deepEqual(adapter.calls.errors, []);
});
