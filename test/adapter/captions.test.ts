/**
 * Subtitles that follow the caption settings of the TV (src/captions.ts): written into the subtitle
 * appearance of each jellyfin-web user when the Tizen setting is on.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { type Adapter, loadAdapter, logged, type Page, TIZEN_10 } from '../helpers/adapter.ts';

const CREDENTIALS = JSON.stringify({ Servers: [{ UserId: 'u1' }, { UserId: 'u2' }, { UserId: 'u1' }, {}] });
const APPEARANCE = (user: string): string => user + '-localplayersubtitleappearance3';
// TvInfoMenuKey: font size, text colour, background colour, background opacity, edge
const [SIZE, FG, BG, OPACITY, EDGE] = [2, 4, 6, 7, 8];

const appearance = (page: Page, user = 'u1'): unknown => {
    const adapter = loadAdapter(TIZEN_10, { ...page, storage: { 'tizen.tvCaptions': 'true', jellyfin_credentials: CREDENTIALS, ...page.storage } });
    const stored = adapter.store.get(APPEARANCE(user));
    return stored === undefined ? undefined : JSON.parse(stored);
};

test('the caption settings of the TV become the subtitle appearance of each user, its other settings kept', () => {
    const adapter = loadAdapter(TIZEN_10, {
        captions: { [SIZE]: 4, [FG]: 6, [BG]: 5, [OPACITY]: 2, [EDGE]: 3 },
        storage: { 'tizen.tvCaptions': 'true', jellyfin_credentials: CREDENTIALS, [APPEARANCE('u1')]: JSON.stringify({ verticalPosition: -3, textSize: 'small', font: 'serif' }) }
    });
    const expected = { textSize: 'extralarge', textColor: '#ffff00', textBackground: 'rgba(0,0,255,0.5)', dropShadow: 'uniform' };
    assert.deepEqual(JSON.parse(adapter.store.get(APPEARANCE('u1'))!), { verticalPosition: -3, font: 'serif', ...expected });
    assert.deepEqual(JSON.parse(adapter.store.get(APPEARANCE('u2'))!), expected);
    assert.equal(adapter.store.get(APPEARANCE('undefined')), undefined);
});

test('off by default: nothing is written', () => {
    const adapter = loadAdapter(TIZEN_10, { captions: { [SIZE]: 4 }, storage: { jellyfin_credentials: CREDENTIALS } });
    assert.equal(adapter.store.get(APPEARANCE('u1')), undefined);
});

test('the defaults of the TV leave the ones of jellyfin-web', () => {
    assert.deepEqual(appearance({ captions: { [SIZE]: 0, [FG]: 0, [BG]: 0, [OPACITY]: 4, [EDGE]: 4 } }), { dropShadow: '' });
    assert.deepEqual(appearance({ captions: { [SIZE]: 2, [EDGE]: 0 } }), { textSize: '', textBackground: '#000000', dropShadow: 'none' });
});

test('each size, the opacities of the background and the edges', () => {
    const sizes = [1, 2, 3, 4, 5].map((size) => (appearance({ captions: { [SIZE]: size, [OPACITY]: 4, [EDGE]: 9 } }) as { textSize: string }).textSize);
    assert.deepEqual(sizes, ['small', '', 'large', 'extralarge', 'smaller']);
    const backgrounds = [0, 1, 2, 3, 5, 6].map((opacity) => (appearance({ captions: { [BG]: 1, [OPACITY]: opacity, [EDGE]: 9 } }) as { textBackground: string }).textBackground);
    assert.deepEqual(backgrounds, ['#ffffff', '#ffffff', 'rgba(255,255,255,0.5)', 'transparent', 'rgba(255,255,255,0.25)', 'rgba(255,255,255,0.75)']);
    const edges = [0, 1, 2, 3, 4].map((edge) => (appearance({ captions: { [OPACITY]: 4, [EDGE]: edge } }) as { dropShadow: string }).dropShadow);
    assert.deepEqual(edges, ['none', 'raised', 'depressed', 'uniform', '']);
    const colours = [1, 2, 3, 4, 5, 6, 7, 8].map((colour) => (appearance({ captions: { [FG]: colour, [OPACITY]: 4, [EDGE]: 9 } }) as { textColor: string }).textColor);
    assert.deepEqual(colours, ['#ffffff', '#000000', '#ff0000', '#008000', '#0000ff', '#ffff00', '#ff00ff', '#00ffff']);
});

test('applied again at each playback: a user logged in since, a change of the TV settings', () => {
    const captions: Record<number, number> = { [SIZE]: 3, [OPACITY]: 4, [EDGE]: 9 };
    const adapter = loadAdapter(TIZEN_10, { captions, storage: { 'tizen.tvCaptions': 'true' } });
    adapter.store.set('jellyfin_credentials', JSON.stringify({ Servers: [{ UserId: 'u3' }] }));
    captions[SIZE] = 1;
    const media = adapter.addMedia();
    media.fire('loadstart');
    assert.deepEqual(JSON.parse(adapter.store.get(APPEARANCE('u3'))!), { textSize: 'small' });
});

test('unreadable credentials or appearance, no tvinfo, or a tvinfo that throws: nothing breaks', () => {
    assert.equal(appearance({ captions: { [SIZE]: 3 }, storage: { jellyfin_credentials: '{' } }), undefined);
    assert.deepEqual(appearance({ captions: { [SIZE]: 3, [OPACITY]: 4, [EDGE]: 9 }, storage: { [APPEARANCE('u1')]: '{' } }), { textSize: 'large' });
    assert.equal(appearance({}), undefined);

    const failing = loadAdapter(TIZEN_10, { captions: 'throw', storage: { 'tizen.tvCaptions': 'true', jellyfin_credentials: CREDENTIALS } });
    assert.equal(failing.store.get(APPEARANCE('u1')), undefined);
    assert.deepEqual(logged(failing, 'warn'), ['Cannot read the caption settings of the TV']);
    assert.deepEqual(failing.calls.errors, []);
});

// --- The option turned off ------------------------------------------------------------------------

const BACKUP = 'tizen.tvCaptionsBackup';
const LOOK: Record<number, number> = { [SIZE]: 4, [FG]: 6, [OPACITY]: 3, [EDGE]: 3 };

/** A TV with the option on, u1 with its own appearance, u2 without any */
function styled(own: object, captions: Record<number, number> = { ...LOOK }): { adapter: Adapter; captions: Record<number, number>; read: (user: string) => unknown; play: (on: boolean) => void } {
    const adapter = loadAdapter(TIZEN_10, { captions, storage: { 'tizen.tvCaptions': 'true', jellyfin_credentials: CREDENTIALS, [APPEARANCE('u1')]: JSON.stringify(own) } });
    const media = adapter.addMedia();
    return {
        adapter,
        captions,
        read: (user) => JSON.parse(adapter.store.get(APPEARANCE(user))!),
        play: (on) => {
            adapter.store.set('tizen.tvCaptions', String(on));
            media.fire('loadstart');
        }
    };
}

test('turned off: the next playback has the subtitle settings of Jellyfin again, for each user', () => {
    const own = { textSize: 'small', textColor: '#ff0000', font: 'serif', verticalPosition: -3 };
    const { adapter, read, play } = styled(own);
    play(true); // applied again: what it replaced is still the one of the user
    assert.deepEqual(read('u1'), { font: 'serif', verticalPosition: -3, textSize: 'extralarge', textColor: '#ffff00', textBackground: 'transparent', dropShadow: 'uniform' });
    // Signed out since: theirs too
    adapter.store.set('jellyfin_credentials', '{}');
    play(false);
    assert.deepEqual(read('u1'), own);
    assert.deepEqual(read('u2'), {});
    assert.equal(adapter.store.get(BACKUP), undefined);
    // Once: a change made since is not touched
    adapter.store.set(APPEARANCE('u1'), JSON.stringify({ textSize: 'extralarge' }));
    play(false);
    assert.deepEqual(read('u1'), { textSize: 'extralarge' });
});

test('turned off: what the user changed in Jellyfin meanwhile is kept, changed before a playback or after', () => {
    const { adapter, read, play } = styled({ textSize: 'small', textColor: '#ff0000' });
    adapter.store.set(APPEARANCE('u1'), JSON.stringify({ ...read('u1') as object, textSize: 'large', font: 'casual' }));
    play(true);
    adapter.store.set(APPEARANCE('u1'), JSON.stringify({ ...read('u1') as object, textColor: '#0000ff' }));
    play(false);
    assert.deepEqual(read('u1'), { textSize: 'large', textColor: '#0000ff', font: 'casual' });
});

test('a caption setting of the TV back to its default gives back the one of Jellyfin', () => {
    const { captions, read, play } = styled({ textSize: 'small' });
    captions[SIZE] = 0;
    captions[FG] = 0;
    play(true);
    assert.deepEqual(read('u1'), { textSize: 'small', textBackground: 'transparent', dropShadow: 'uniform' });
    play(false);
    assert.deepEqual(read('u1'), { textSize: 'small' });
});

test('turned off with an unreadable backup or appearance: nothing breaks', () => {
    const { adapter, read, play } = styled({ textSize: 'small' });
    adapter.store.set(APPEARANCE('u1'), 'null');
    play(false);
    assert.deepEqual(read('u1'), {});
    for (const backup of ['{', 'null', '{"u1":{}}']) {
        adapter.store.set(APPEARANCE('u1'), '{"textSize":"large"}');
        adapter.store.set(BACKUP, backup);
        play(false);
        assert.deepEqual(read('u1'), { textSize: 'large' });
        assert.equal(adapter.store.get(BACKUP), undefined);
    }
    assert.deepEqual(adapter.calls.errors, []);
});

/** localStorage refuses to write these keys (full) */
function refuseWrites(adapter: Adapter, refused: (key: string) => boolean): () => void {
    const storage = adapter.window.localStorage as { setItem(key: string, value: string): void };
    const { setItem } = storage;
    storage.setItem = (key, value) => {
        if (refused(key)) throw new Error('QuotaExceededError');
        setItem.call(storage, key, value);
    };
    return () => { storage.setItem = setItem; };
}

test('a full localStorage: no look without the backup of what it replaces, no backup dropped before all is given back', () => {
    const own = { textSize: 'small' };
    const { adapter, read, play } = styled(own);
    play(false);
    assert.deepEqual(read('u1'), own);
    let accept = refuseWrites(adapter, (key) => key === BACKUP);
    play(true);
    assert.deepEqual(read('u1'), own);
    accept();
    play(true);
    const look = read('u1');
    assert.notDeepEqual(look, own);

    accept = refuseWrites(adapter, (key) => key === APPEARANCE('u1'));
    play(false);
    assert.deepEqual(read('u1'), look);
    assert.ok(adapter.store.get(BACKUP));
    accept();
    play(false);
    assert.deepEqual(read('u1'), own);
    assert.equal(adapter.store.get(BACKUP), undefined);
});

test('the numbers of the caption settings are the ones of the TV when it gives them', () => {
    const { adapter, captions, read, play } = styled({});
    for (const key of Object.keys(captions)) delete captions[Number(key)];
    Object.assign(captions, { 102: 3, 104: 3, 106: 5, 107: 2, 108: 1 });
    (adapter.window.webapis as { tvinfo: object }).tvinfo = { ...(adapter.window.webapis as { tvinfo: object }).tvinfo,
        TvInfoMenuKey: { CAPTION_FONT_SIZE_KEY: 102, CAPTION_FG_COLOR_KEY: 104, CAPTION_BG_COLOR_KEY: 106, CAPTION_BG_OPACITY_KEY: 107, CAPTION_EDGE_TYPE_KEY: 108 } };
    play(true);
    assert.deepEqual(read('u1'), { textSize: 'large', textColor: '#ff0000', textBackground: 'rgba(0,0,255,0.5)', dropShadow: 'raised' });
});
