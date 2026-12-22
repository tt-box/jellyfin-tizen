/**
 * The texts of the adapter (src/i18n.ts): the language of jellyfin-web (its lang attribute), else
 * of the TV, picks the catalog of its primary subtag, English otherwise; every catalog has the
 * shape of the English one, and no text left in English. The wording is not checked here: the tests
 * of the parts check some of the texts, in the place they show.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';
import { type Adapter, type DomElement, FakeEvent, loadAdapter, TIZEN_10 } from '../helpers/adapter.ts';

// The Settings page of jellyfin-web, with one native entry: the Tizen entry is added after it
const MENU = '<div id="myPreferencesMenuPage"><div class="verticalSection"><a class="emby-button listItem-border" href="#/x">Profile</a></div></div>';

/**
 * Opens the Tizen settings of a TV whose jellyfin-web has a lang attribute (null: none) and whose
 * browser has a language (undefined: none)
 * @returns the title of the dialog and its lang attribute
 */
function openIn(lang: string | null, language?: string): [title: string, lang: string | null] {
    const adapter: Adapter = loadAdapter(TIZEN_10, { html: MENU });
    const root = (adapter.document as unknown as { documentElement: DomElement }).documentElement;
    if (lang !== null) root.setAttribute('lang', lang);
    if (language !== undefined) (adapter.navigator as { language?: string }).language = language;
    adapter.document.querySelector('#myPreferencesMenuPage')!.dispatchEvent(new FakeEvent('viewshow', { bubbles: true }));
    adapter.click(adapter.document.querySelector('.lnkTizenSettings')!);
    const dialog = adapter.document.querySelector('dialog.tizenSettingsDialog')!;
    return [dialog.querySelector('.formDialogHeaderTitle')!.textContent ?? '', dialog.getAttribute('lang')];
}

const ENGLISH: [string, string] = ['Tizen settings', 'en'];
const FRENCH: [string, string] = ['Paramètres Tizen', 'fr'];

test('the lang attribute of jellyfin-web picks the catalog of its primary subtag, in any case', () => {
    for (const lang of ['fr', 'fr-FR', 'FR-ca', 'fr_BE']) assert.deepEqual(openIn(lang, 'en-US'), FRENCH, lang);
    for (const lang of ['en', 'en-GB', 'EN-us']) assert.deepEqual(openIn(lang, 'fr-FR'), ENGLISH, lang);
});

test('without a lang attribute, or an empty one, the language of the TV', () => {
    assert.deepEqual(openIn(null, 'fr-FR'), FRENCH);
    assert.deepEqual(openIn('', 'fr_FR'), FRENCH);
    assert.deepEqual(openIn(null, 'en-US'), ENGLISH);
});

test('a language without a catalog, or none at all, is English', () => {
    // Not the language of the TV either: jellyfin-web is shown in German
    assert.deepEqual(openIn('de', 'fr-FR'), ENGLISH);
    assert.deepEqual(openIn('de-DE'), ENGLISH);
    // A prefix is not a language: "fra" and "frisian" are not French
    assert.deepEqual(openIn('fra'), ENGLISH);
    assert.deepEqual(openIn('fy-NL', 'fr'), ENGLISH);
    // Names of Object.prototype are not catalogs
    assert.deepEqual(openIn('constructor'), ENGLISH);
    assert.deepEqual(openIn(null), ENGLISH);
});

// --- The catalogs ---------------------------------------------------------------------------------

/** The catalogs of src/i18n.ts, from its output of tsc (npm run adapter): by language code */
function loadCatalogs(): Record<string, Record<string, unknown>> {
    const code = readFileSync(new URL('../../.adapter/i18n.js', import.meta.url), 'utf8');
    const context = vm.createContext({});
    // The top-level consts of a script are not properties of the global object
    vm.runInContext(code + '\nglobalThis.catalogs = TEXTS;', context);
    return context.catalogs as Record<string, Record<string, unknown>>;
}

/** The shape of a catalog: its keys (deep, sorted), the arity of its functions */
function shape(value: unknown): unknown {
    if (typeof value === 'function') return `function(${value.length})`;
    if (value && typeof value === 'object') {
        return Object.fromEntries(Object.keys(value).sort().map((key) => [key, shape((value as Record<string, unknown>)[key])]));
    }
    return typeof value;
}

/** Every text of a catalog, each function called with as many numbers as it takes (strings or counts) */
function texts(value: unknown, path = ''): [path: string, text: unknown][] {
    if (typeof value === 'function') return [[path, value(...Array.from({ length: value.length }, (_, index) => index + 2))]];
    if (value && typeof value === 'object') return Object.entries(value).flatMap(([key, item]) => texts(item, path + '.' + key));
    return [[path, value]];
}

test('every catalog has exactly the keys of the English one, and its functions take the same parameters', () => {
    const catalogs = loadCatalogs();
    assert.ok(catalogs.en, 'English is the reference');
    assert.ok(Object.keys(catalogs).length >= 2, 'English and French at least');
    for (const [lang, catalog] of Object.entries(catalogs)) {
        assert.match(lang, /^[a-z]{2,3}$/, 'a catalog is named after a primary subtag, in lower case');
        assert.deepEqual(shape(catalog), shape(catalogs.en), lang);
    }
});

test('every text of every catalog is a non-empty string, also from a function', () => {
    for (const [lang, catalog] of Object.entries(loadCatalogs())) {
        for (const [path, text] of texts(catalog)) {
            assert.equal(typeof text, 'string', lang + path);
            assert.ok((text as string).trim(), lang + path);
        }
    }
});

test('no sentence of another catalog is left in English', () => {
    const { en, ...others } = loadCatalogs();
    const english = new Map(texts(en));
    // Names, units and words written the same in both languages are short: a sentence is not
    const sentences = [...english].filter(([, text]) => (text as string).trim().split(/\s+/).length >= 4);
    assert.ok(sentences.length >= 20, 'the descriptions are sentences');
    for (const [lang, catalog] of Object.entries(others)) {
        const translated = new Map(texts(catalog));
        for (const [path, text] of sentences) assert.notEqual(translated.get(path), text, lang + path);
    }
});

test('the plurals of each language', () => {
    const { en, fr } = loadCatalogs() as Record<string, { about: { keys: (count: number) => string } }>;
    assert.deepEqual([0, 1, 2].map(en!.about.keys), ['0 keys', '1 key', '2 keys']);
    // French: singular for 0 and 1
    assert.deepEqual([0, 1, 2].map(fr!.about.keys), ['0 touche', '1 touche', '2 touches']);
});
