/**
 * Subtitles that follow the caption settings of the TV (src/captions.ts): written into the subtitle
 * appearance of each jellyfin-web user when the Tizen setting is on.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadAdapter, logged, TIZEN_10 } from '../helpers/adapter.ts';
import type { Page } from '../helpers/adapter.ts';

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
    assert.deepEqual(colours, ['#ffffff', '#000000', '#ff0000', '#00ff00', '#0000ff', '#ffff00', '#ff00ff', '#00ffff']);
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
