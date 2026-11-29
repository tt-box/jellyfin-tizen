/**
 * Checks that the jellyfin-web bundle in www/ still has what the adapter (src/) relies on.
 * Skipped locally until www/ is built from a jellyfin-web dist, but fails in CI.
 */
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { parseHTML } from 'linkedom';

const www = new URL('../www/', import.meta.url);
const bundleName = existsSync(www) ? readdirSync(www).find((name) => /^main\..*bundle\.js$/.test(name)) : undefined;
const bundle = bundleName ? readFileSync(new URL(bundleName, www), 'utf8') : '';
// Every jellyfin-web script: the player buttons, for instance, are in lazy-loaded chunks
const scriptNames = bundleName ? readdirSync(www).filter((name) => name.endsWith('.js') && name !== 'tizen.js') : [];
const scripts = scriptNames.map((name) => readFileSync(new URL(name, www), 'utf8')).join('\n');
const srcDir = new URL('../src/', import.meta.url);
const adapter = readdirSync(srcDir).filter((name) => name.endsWith('.ts') && !name.endsWith('.d.ts'))
    .map((name) => readFileSync(new URL(name, srcDir), 'utf8')).join('\n');
const skip = !bundle && !process.env.CI && 'www/ not built';

test('www/ has a jellyfin-web main bundle', { skip }, () => {
    assert.ok(bundleName, 'no main*.bundle.js in www/: did jellyfin-web rename it?');
});

test('index.html loads the Tizen scripts before the bundle, and every local script exists', { skip }, () => {
    const { document } = parseHTML(readFileSync(new URL('index.html', www), 'utf8'));
    assert.equal(document.querySelectorAll('meta[http-equiv="Content-Security-Policy"]').length, 1, 'one CSP');

    const sources = [...document.querySelectorAll('script[src]')].map((script) => script.getAttribute('src') ?? '');
    const main = sources.findIndex((src) => src.startsWith('main'));
    assert.ok(main > 0, 'main bundle script not found');
    assert.deepEqual(sources.slice(main - 2, main), ['$WEBAPIS/webapis/webapis.js', 'tizen.js']);
    for (const script of ['$WEBAPIS/webapis/webapis.js', 'tizen.js']) {
        assert.equal(sources.filter((src) => src === script).length, 1, `${script} is loaded once`);
    }

    for (const src of sources.filter((src) => !src.startsWith('$WEBAPIS'))) {
        assert.ok(existsSync(new URL(src.split('?')[0], www)), `${src} is missing from www/`);
    }
});

test('jellyfin-web still knows the features the adapter declares', { skip }, () => {
    const declared = /SupportedFeatures: AppFeature\[\] = \[([^\]]*)\]/.exec(adapter)?.[1];
    assert.ok(declared, 'SupportedFeatures not found in src/');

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

    // Settings the adapter sets as defaults, reports it reads
    for (const name of ['subtitlerenderpgs', 'preferFmp4HlsContainer', 'reportPlaybackProgress', 'reportPlaybackStart']) {
        assert.ok(bundle.includes(name), `"${name}" is gone from jellyfin-web`);
    }
});

test('jellyfin-web still has what the remote keys and the background restart rely on', { skip }, () => {
    // Player buttons the colour keys click
    const buttons = /const OsdButtons[^}]*}/.exec(adapter)?.[0] ?? '';
    const selectors = [...buttons.matchAll(/'\.([\w-]+)'/g)].map(([, name]) => name ?? '');
    assert.ok(selectors.length >= 3, 'OsdButtons not found in src/');
    for (const name of selectors) {
        assert.ok(scripts.includes(name), `player button .${name} is gone from jellyfin-web`);
    }

    // Dialog detection, key codes the adapter dispatches, device id key, sessions API
    for (const name of ['dialogContainer', '"Find"', 'MediaTrackNext', 'MediaTrackPrevious', '_deviceId2', 'getSessions']) {
        assert.ok(scripts.includes(name), `"${name}" is gone from jellyfin-web`);
    }
});

test('no jellyfin-web script has a bare core-js import (the PGS worker fix of scripts/build.ts)', { skip }, () => {
    for (const name of scriptNames) {
        assert.ok(!readFileSync(new URL(name, www), 'utf8').includes('import"core-js/'), name);
    }
});

// Known jellyfin-web limit: no audio track switch on Tizen 8+, so any audio but the first is remuxed
test('jellyfin-web still limits the secondary audio tracks (IsSecondaryAudio)', { skip }, () => {
    assert.ok(bundle.includes('IsSecondaryAudio'), 'IsSecondaryAudio is gone: check the secondary audio support on Tizen 8+');
});
