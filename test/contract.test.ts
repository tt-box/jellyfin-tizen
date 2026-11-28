/**
 * Checks that the jellyfin-web bundle in www/ still has what src/tizen.ts relies on.
 * Skipped locally until www/ is built from a jellyfin-web dist, but fails in CI.
 */
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { parseHTML } from 'linkedom';

const www = new URL('../www/', import.meta.url);
const bundleName = existsSync(www) ? readdirSync(www).find((name) => /^main\..*bundle\.js$/.test(name)) : undefined;
const bundle = bundleName ? readFileSync(new URL(bundleName, www), 'utf8') : '';
const adapter = readFileSync(new URL('../src/tizen.ts', import.meta.url), 'utf8');
const skip = !bundle && !process.env.CI && 'www/ not built';

test('www/ has a jellyfin-web main bundle', { skip }, () => {
    assert.ok(bundleName, 'no main*.bundle.js in www/: did jellyfin-web rename it?');
});

test('index.html loads the Tizen scripts before the bundle, and every local script exists', { skip }, () => {
    const { document } = parseHTML(readFileSync(new URL('index.html', www), 'utf8'));
    assert.ok(document.querySelector('meta[http-equiv="Content-Security-Policy"]'), 'no CSP');

    const sources = [...document.querySelectorAll('script[src]')].map((script) => script.getAttribute('src') ?? '');
    const main = sources.findIndex((src) => src.startsWith('main'));
    assert.ok(main > 0, 'main bundle script not found');
    assert.deepEqual(sources.slice(main - 2, main), ['$WEBAPIS/webapis/webapis.js', 'tizen.js']);

    for (const src of sources.filter((src) => !src.startsWith('$WEBAPIS'))) {
        assert.ok(existsSync(new URL(src.split('?')[0], www)), `${src} is missing from www/`);
    }
});

test('jellyfin-web still knows the features the adapter declares', { skip }, () => {
    const declared = /SupportedFeatures: AppFeature\[\] = \[([^\]]*)\]/.exec(adapter)?.[1];
    assert.ok(declared, 'SupportedFeatures not found in src/tizen.ts');

    for (const [, feature] of declared.matchAll(/'([a-z]+)'/g)) {
        assert.ok(bundle.includes(`="${feature}"`), `AppFeature "${feature}" is gone from jellyfin-web`);
    }
});

test('jellyfin-web still uses the NativeShell entry points', { skip }, () => {
    for (const name of ['NativeShell', 'AppHost', 'getDeviceProfile', 'getDefaultLayout', 'enableFullscreen', 'getPlugins', 'openUrl']) {
        assert.ok(bundle.includes(name), `"${name}" is gone from jellyfin-web`);
    }

    // Options passed to the profile builder
    for (const option of ['maxVideoWidth', 'enableSsaRender']) {
        assert.ok(bundle.includes(`.${option}`), `profile option "${option}" is gone from jellyfin-web`);
    }

    // Settings the adapter sets as defaults, reports it reads, player buttons the remote keys click
    for (const name of ['subtitlerenderpgs', 'preferFmp4HlsContainer', 'reportPlaybackProgress', 'reportPlaybackStart']) {
        assert.ok(bundle.includes(name), `"${name}" is gone from jellyfin-web`);
    }
});
