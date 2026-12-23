/**
 * Checks that the jellyfin-web bundle in www/ still has what the adapter (src/) relies on
 * (test/fixtures/jellyfin-web-contract.ts), and that the built adapter runs on the oldest TVs.
 * The jellyfin-web checks are skipped locally until www/ is built from a jellyfin-web dist, but fail in CI.
 */
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { parseHTML } from 'linkedom';
import { LATER_APIS } from './fixtures/chromium.ts';
import { CONTRACT, NATIVE_SHELL, YOUTUBE_PLAYER_METHODS, YOUTUBE_PLAYER_OTHER_METHODS } from './fixtures/jellyfin-web-contract.ts';
import { typeErrors } from './helpers/compat.ts';
import { checkWebVersion } from '../scripts/build.ts';

const root = new URL('../', import.meta.url);
const www = new URL('www/', root);
const read = (name: string): string => readFileSync(new URL(name, www), 'utf8');
const bundleName = existsSync(www) ? readdirSync(www).find((name) => /^main\..*bundle\.js$/.test(name)) : undefined;
const bundle = bundleName ? read(bundleName) : '';
// Every jellyfin-web script: the player buttons, for instance, are in lazy-loaded chunks
const scriptNames = bundleName ? readdirSync(www).filter((name) => name.endsWith('.js') && name !== 'tizen.js') : [];
const scripts = new Map(scriptNames.map((name) => [name, read(name)]));
const srcDir = new URL('src/', root);
const adapterSource = readdirSync(srcDir).filter((name) => name.endsWith('.ts') && !name.endsWith('.d.ts'))
    .map((name) => readFileSync(new URL(name, srcDir), 'utf8')).join('\n');
const skip = !bundle && !process.env.CI && 'www/ not built';

/** A file name glob of the manifest (* for any characters) as a regular expression */
const globToRegExp = (glob: string): RegExp => new RegExp('^' + glob.split('*').map((part) => part.replaceAll(/[.+?^${}()|[\]\\]/g, String.raw`\$&`)).join('.*') + '$');

test('the file globs of the manifest', () => {
    assert.ok(globToRegExp('main.*.bundle.js').test('main.jellyfin.bundle.js'));
    assert.ok(!globToRegExp('main.*.bundle.js').test('xmain.jellyfin.bundle.js'));
    assert.ok(!globToRegExp('main.*.bundle.js').test('main.jellyfin.bundle.js.map'));
    assert.ok(globToRegExp('*.js').test('12.chunk.js'));
    assert.equal(new Set(CONTRACT.map((entry) => entry.what)).size, CONTRACT.length, 'each entry says what it checks');
});

test('no needle pins a name of the minifier: the CI build has others than a local one', () => {
    // A name of one letter, out of the strings of the code (in a regular expression, \w has a backslash)
    const minified = (needle: string | RegExp): string | undefined =>
        /(?<![\\\w$])[a-zA-Z](?![\w$])/.exec((typeof needle === 'string' ? needle : needle.source).replaceAll(/"[^"]*"/g, '""').replaceAll(/'[^']*'/g, "''"))?.[0];
    assert.equal(minified('"TvChannel"===e.Type'), 'e');
    assert.equal(minified(/"TvChannel"===\w+\.Type/), undefined);
    for (const { what, needle } of CONTRACT) assert.equal(minified(needle), undefined, what);
});

test('www/ has a jellyfin-web main bundle', { skip }, () => {
    assert.ok(bundleName, 'no main*.bundle.js in www/: did jellyfin-web rename it?');
});

test('index.html loads the Tizen scripts before the bundle, and every local script exists', { skip }, () => {
    const { document } = parseHTML(read('index.html'));
    assert.equal(document.querySelectorAll('meta[http-equiv="Content-Security-Policy"]').length, 1, 'one CSP');

    const sources = [...document.querySelectorAll('script[src]')].map((script) => script.getAttribute('src') ?? '');
    const main = sources.findIndex((src) => src.startsWith('main'));
    assert.ok(main > 0, 'main bundle script not found');
    assert.deepEqual(sources.slice(main - 2, main), ['$WEBAPIS/webapis/webapis.js', 'tizen.js']);
    for (const script of ['$WEBAPIS/webapis/webapis.js', 'tizen.js']) {
        assert.equal(sources.filter((src) => src === script).length, 1, script + ' is loaded once');
    }
    const inline = [...document.querySelectorAll('script:not([src])')].map((script) => script.textContent ?? '');
    assert.ok(inline.some((code) => code.includes("window.appMode='cordova'")), 'appMode cordova is set');

    for (const src of sources.filter((src) => !src.startsWith('$WEBAPIS'))) {
        assert.ok(existsSync(new URL(src.split('?')[0]!, www)), src + ' is missing from www/');
    }
});

for (const entry of CONTRACT) {
    test('jellyfin-web: ' + entry.what, { skip }, () => {
        const pattern = globToRegExp(entry.files);
        const files = [...scripts.keys()].filter((name) => pattern.test(name));
        assert.ok(files.length, 'no www/ file matches ' + entry.files);
        const found = files.some((name) => {
            const code = scripts.get(name)!;
            return typeof entry.needle === 'string' ? code.includes(entry.needle) : entry.needle.test(code);
        });
        assert.ok(found, String(entry.needle) + ' is gone from ' + entry.files + ': ' + entry.what);
    });
}

test('the jellyfin-web of www/ is the version of .jellyfin-web-version', { skip }, () => {
    // The same check as the build
    checkWebVersion(bundle, readFileSync(new URL('.jellyfin-web-version', root), 'utf8'));
});

test('jellyfin-web still knows the features the adapter declares', { skip }, () => {
    const declared = /SupportedFeatures: AppFeature\[\] = \[([^\]]*)\]/.exec(adapterSource)?.[1];
    assert.ok(declared, 'SupportedFeatures not found in src/');

    for (const [, feature] of declared.matchAll(/'([a-z]+)'/g)) {
        assert.ok(bundle.includes('="' + feature + '"'), 'AppFeature "' + feature + '" is gone from jellyfin-web');
    }
});

test('jellyfin-web still has the player buttons the colour keys click', { skip }, () => {
    const buttons = /const OsdButtons[^}]*}/.exec(adapterSource)?.[0] ?? '';
    const selectors = [...buttons.matchAll(/'\.([\w-]+)'/g)].map(([, name]) => name ?? '');
    assert.ok(selectors.length >= 3, 'OsdButtons not found in src/');
    // In the video player itself: the page of the queue has some of the same names
    const code = [...scripts].filter(([name]) => name.startsWith('playback-video')).map(([, script]) => script).join('\n');
    for (const name of selectors) {
        assert.ok(code.includes(name), 'player button .' + name + ' is gone from jellyfin-web');
    }
});

test('jellyfin-web asks nothing new of NativeShell nor of the YouTube player', { skip }, () => {
    const asked = new Set([...scripts.values()].flatMap((code) => [...code.matchAll(/NativeShell\??\.((?:AppHost\??\.)?\w+)/g)].map(([, name]) => name!.replace('?', ''))));
    asked.delete('AppHost');
    // Through a variable too: const host=window.NativeShell?.AppHost;host?.screen
    for (const code of scripts.values()) {
        for (const alias of code.matchAll(/\b(\w+)=window\.NativeShell\??\.AppHost[;,]/g)) {
            const after = code.slice(alias.index + alias[0].length, alias.index + 1000);
            for (const [, name] of after.matchAll(new RegExp(`\\b${alias[1]}\\??\\.(\\w+)`, 'g'))) asked.add('AppHost.' + name);
        }
    }
    assert.deepEqual([...asked].filter((name) => !NATIVE_SHELL.includes(name)), [], 'new NativeShell members: add them to src/shell.ts when the TV needs them, then to NATIVE_SHELL');
    assert.equal(YOUTUBE_PLAYER_OTHER_METHODS.filter((name) => (YOUTUBE_PLAYER_METHODS as readonly string[]).includes(name)).length, 0);
    const plugin = [...scripts].filter(([name]) => name.startsWith('youtubePlayer-plugin')).map(([, code]) => code).join('\n');
    assert.deepEqual(YOUTUBE_PLAYER_OTHER_METHODS.filter((name) => plugin.includes('.' + name + '(')), [], 'new methods of YT.Player: add them to the bridge of src/youtube.ts');
});

test('no jellyfin-web script has a bare core-js import (the PGS worker fix of scripts/build.ts)', { skip }, () => {
    for (const [name, code] of scripts) {
        assert.ok(!code.includes('import"core-js/'), name);
    }
});

// --- The adapter on Chromium 130 (Tizen 10) -----------------------------------------------------

const sources = readdirSync(srcDir).filter((name) => name.endsWith('.ts')).map((name) => fileURLToPath(new URL(name, srcDir)));

test('the adapter compiles with the DOM of Chromium 130 (MDN data): no later API, by its type', () => {
    assert.deepEqual(typeErrors(sources, 130), []);
});

test('the check by type finds the later members and globals, by their version', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'tizen-later-'));
    try {
        const file = path.join(dir, 'later.ts');
        writeFileSync(file, [
            'function later(dialog: HTMLDialogElement): void {',
            '    dialog.requestClose();',
            "    dialog.closedBy = 'any';",
            '    document.body.moveBefore(dialog, null);',
            "    new CommandEvent('command');",
            // Chromium 130 has these
            '    dialog.showPopover();',
            '    dialog.getAnimations();',
            '}'
        ].join('\n'));
        const found = (chromium: number): string[] => typeErrors([file], chromium).map((error) => /'(\w+)'/.exec(error)?.[1] ?? error);
        assert.deepEqual(found(130), ['requestClose', 'closedBy', 'moveBefore', 'CommandEvent']);
        assert.deepEqual(found(134), ['CommandEvent']);
        assert.deepEqual(found(135), []);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

/** The code without its comments, which may name the APIs to avoid (a // after a : is a URL) */
const withoutComments = (code: string): string => code.replaceAll(/(^|[^:\\])\/\/.*$/gm, '$1').replaceAll(/\/\*[\s\S]*?\*\//g, '');
/** APIs newer than Chromium 130 (test/fixtures/chromium.ts) the code uses: tsc does not check the runtime APIs */
const laterApis = (code: string): string[] => LATER_APIS.filter(({ pattern }) => pattern.test(withoutComments(code))).map(({ name, since }) => `${name} (Chromium ${since})`);

test('the adapter uses no API newer than Chromium 130 (Tizen 10)', () => {
    assert.deepEqual(laterApis(readFileSync(new URL('tizen.js', www), 'utf8')), []);
});

test('the API check finds the APIs, not their names in comments', () => {
    assert.deepEqual(laterApis('if (Error.isError(e)) RegExp.escape(s);'), ['Error.isError (Chromium 134)', 'RegExp.escape (Chromium 136)']);
    assert.deepEqual(laterApis('// RegExp.escape is Chromium 136\n/* Error.isError */ const a = "http://x"; // new Float16Array(1)'), []);
    assert.deepEqual(laterApis('Math.f16round(1); view.getFloat16(0);'), ['Float16Array (Chromium 135)']);
    assert.deepEqual(laterApis('d.requestClose(); (e as any).moveBefore(a, b); html = "<dialog closedby=any>";'),
        ['moveBefore (Chromium 133)', 'dialog closedBy (Chromium 134)', 'dialog requestClose (Chromium 134)']);
    // Chromium 130 has these
    assert.deepEqual(laterApis('URL.parse(u); URL.canParse(u); [].toSorted(); Object.groupBy(a, f); document.querySelector("a:has(b)"); new Set().union(s); Promise.try(f);'), []);
});

test('tsc compiles the adapter to ES2024 at most, which Chromium 130 runs', () => {
    const { compilerOptions } = JSON.parse(readFileSync(new URL('tsconfig.json', root), 'utf8')) as { compilerOptions: { target: string; lib: string[] } };
    const year = (name: string): number => Number(/^es(\d{4})$/i.exec(name)?.[1] ?? Infinity);
    assert.ok(year(compilerOptions.target) <= 2024, 'target ' + compilerOptions.target);
    for (const lib of compilerOptions.lib.filter((name) => /^es/i.test(name))) assert.ok(year(lib) <= 2024, 'lib ' + lib);
});
