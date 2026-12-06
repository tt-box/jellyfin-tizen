import assert from 'node:assert/strict';
import { test } from 'node:test';
import { type Adapter, type DomElement, FakeEvent, flush, loadAdapter, logged, type Page, TIZEN_10 } from '../helpers/adapter.ts';

/**
 * A card of jellyfin-web as its lazy loader leaves it: the blurhash canvas before the image, the
 * image waiting (data-src) or loaded and faded in
 */
const card = (id: string, image: 'waiting' | 'shown' | 'fast' = 'shown', canvas = true): string => '<div class="cardPadder">'
    + (canvas ? `<canvas id="${id}-canvas" class="blurhash-canvas" aria-hidden="true"></canvas>` : '')
    + (image === 'waiting' ? `<div id="${id}" class="cardImageContainer lazy blurhashed lazy-hidden" data-src="/Items/${id}/Images/Primary"></div>`
        : `<div id="${id}" class="cardImageContainer lazy blurhashed ${image === 'shown' ? 'lazy-image-fadein' : 'lazy-image-fadein-fast'}"></div>`)
    + '</div>';

// The Settings page of jellyfin-web, with its list of preferences (see settings.test.ts)
const MENU = '<div id="myPreferencesMenuPage"><div class="verticalSection">'
    + '<a class="emby-button listItem-border" href="#/mypreferencesdisplay"><div class="listItem">Display</div></a></div></div>';

const load = (html: string, page: Page = {}): Adapter => loadAdapter(TIZEN_10, { html, ...page });
const byId = (adapter: Adapter, id: string): DomElement | null => adapter.document.querySelector('#' + id);

/** The end of the fade-in animation of an element: bubbles, as in the browsers */
const fadedIn = (adapter: Adapter, id: string): void => void byId(adapter, id)!.dispatchEvent(new FakeEvent('animationend', { bubbles: true }));

/** jellyfin-web inserts a blurhash canvas before an image (the answer of its worker) */
function insertCanvas(adapter: Adapter, id: string, className = 'blurhash-canvas'): DomElement {
    const canvas = adapter.document.createElement('canvas');
    canvas.setAttribute('class', className);
    const image = byId(adapter, id)!;
    (image as unknown as { before(node: DomElement): void }).before(canvas);
    return canvas;
}

/** Running animations of an element (Element.getAnimations of Chromium; linkedom has none) */
function animate(adapter: Adapter, id: string, playState: string): void {
    (byId(adapter, id) as unknown as { getAnimations: () => { playState: string }[] }).getAnimations = () => [{ playState }];
}

/** The Page row of About in the Tizen settings, counted when the dialog opens */
function aboutPage(adapter: Adapter): string {
    adapter.document.querySelector('#myPreferencesMenuPage')!.dispatchEvent(new FakeEvent('viewshow', { bubbles: true }));
    adapter.click(adapter.document.querySelector('.lnkTizenSettings')!);
    const row = Array.from(adapter.document.querySelectorAll('.tizenSettingsAboutRow'))
        .find((element) => element.querySelector('.tizenSettingsAboutLabel')?.textContent === 'Page');
    return row?.querySelector('.tizenSettingsAboutValue')?.textContent ?? '';
}

test('the blurhash canvas of an image is removed once the image has faded in', () => {
    const adapter = load(card('a') + card('b'));
    fadedIn(adapter, 'a');
    assert.equal(byId(adapter, 'a-canvas'), null);
    // The image stays, the other card keeps its canvas until its own fade-in
    assert.ok(byId(adapter, 'a'));
    assert.ok(byId(adapter, 'b-canvas'));
    fadedIn(adapter, 'b');
    assert.equal(adapter.document.querySelectorAll('canvas').length, 0);
});

test('the fast fade-in also removes the canvas', () => {
    const adapter = load(card('a', 'fast'));
    fadedIn(adapter, 'a');
    assert.equal(byId(adapter, 'a-canvas'), null);
});

test('an image not loaded yet keeps its canvas: the blurred preview shows while it loads', () => {
    const adapter = load(card('a', 'waiting'));
    fadedIn(adapter, 'a');
    assert.ok(byId(adapter, 'a-canvas'));
    // Loading, faded in but data-src still there: not shown yet
    byId(adapter, 'a')!.classList.add('lazy-image-fadein');
    fadedIn(adapter, 'a');
    assert.ok(byId(adapter, 'a-canvas'));
});

test('another animation, another canvas before the image, an image without canvas: nothing removed', () => {
    const adapter = load('<div class="cardPadder"><canvas id="other" class="chart"></canvas><div id="a" class="lazy-image-fadein"></div></div>'
        + '<div id="spinner" class="spinner"></div>' + card('b', 'shown', false));
    fadedIn(adapter, 'a');
    fadedIn(adapter, 'spinner');
    fadedIn(adapter, 'b');
    assert.ok(byId(adapter, 'other'));
    assert.equal(adapter.document.querySelectorAll('canvas').length, 1);
    // An event of the document itself (no element)
    adapter.document.dispatchEvent(new FakeEvent('animationend', { bubbles: true }));
});

test('the canvas is removed even when jellyfin-web stops the event on the image', () => {
    const adapter = load(card('a'));
    byId(adapter, 'a')!.addEventListener('animationend', (event) => event.stopPropagation());
    fadedIn(adapter, 'a');
    assert.equal(byId(adapter, 'a-canvas'), null);
});

test('a canvas inserted after its image was shown is removed; before, it waits for the fade-in', async () => {
    const adapter = load(card('shown', 'shown', false) + card('waiting', 'waiting', false) + card('fading', 'shown', false));
    const late = insertCanvas(adapter, 'shown');
    const early = insertCanvas(adapter, 'waiting');
    // The fade-in of this one still runs
    animate(adapter, 'fading', 'running');
    const running = insertCanvas(adapter, 'fading');
    // Another canvas before a shown image, a canvas at the end of its parent
    adapter.document.body.insertAdjacentHTML('beforeend', '<div><div id="chart" class="lazy-image-fadein"></div></div>');
    insertCanvas(adapter, 'chart', 'chart');
    adapter.document.body.append(adapter.document.createElement('canvas'));
    await flush();
    assert.equal(late.isConnected, false);
    assert.equal(early.isConnected, true);
    assert.equal(running.isConnected, true);
    assert.equal(adapter.document.querySelectorAll('canvas').length, 4);
    fadedIn(adapter, 'fading');
    assert.equal(running.isConnected, false);
});

test('a finished animation is no running fade-in', async () => {
    const adapter = load(card('a', 'shown', false));
    animate(adapter, 'a', 'finished');
    const canvas = insertCanvas(adapter, 'a');
    await flush();
    assert.equal(canvas.isConnected, false);
});

test('without MutationObserver the late canvases stay, the others are still removed', async () => {
    const adapter = load(card('a') + card('b', 'shown', false), { mutationObserver: false, storage: { tizenDebug: 'true' } });
    assert.ok(logged(adapter, 'log').includes('[tizen] no MutationObserver: late blurhash canvases are kept'));
    const late = insertCanvas(adapter, 'b');
    await flush();
    assert.equal(late.isConnected, true);
    fadedIn(adapter, 'a');
    assert.equal(byId(adapter, 'a-canvas'), null);
});

test('About: the elements of the page, the blurhash canvases left and the removed ones', () => {
    const adapter = load(MENU + card('a') + card('b') + card('c', 'waiting'));
    fadedIn(adapter, 'a');
    fadedIn(adapter, 'b');
    const elements = adapter.document.querySelectorAll('*').length;
    // The dialog is in the page when the row is read
    assert.match(aboutPage(adapter), /^\d+ elements, 1 blurhash canvases \(2 removed\)$/);
    assert.ok(Number(/^\d+/.exec(aboutPage(adapter))![0]) > elements);
});

test('About in French: the same counts', () => {
    const adapter = load(MENU + card('a'));
    adapter.document.querySelector('html')!.setAttribute('lang', 'fr');
    fadedIn(adapter, 'a');
    adapter.document.querySelector('#myPreferencesMenuPage')!.dispatchEvent(new FakeEvent('viewshow', { bubbles: true }));
    adapter.click(adapter.document.querySelector('.lnkTizenSettings')!);
    const values = Array.from(adapter.document.querySelectorAll('.tizenSettingsAboutValue')).map((element) => element.textContent);
    assert.ok(values.some((value) => /^\d+ éléments, 0 canevas blurhash \(1 retirés\)$/.test(value ?? '')), values.join(' | '));
});
