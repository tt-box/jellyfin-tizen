/**
 * The supported TV: Tizen 10 runs Chromium 130. The harness gives the adapter its globals only, so
 * that a newer API (Error.isError, Float16Array, RegExp.escape) fails here.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chromiumVersion, dispatchedCodes, loadAdapter, logged, plain, TIZEN_10 } from '../helpers/adapter.ts';
import { LATER_APIS } from '../fixtures/chromium.ts';
import { profileFor, TIZEN_PROFILE } from '../helpers/profile.ts';

test('the user agent gives the Chromium of the TV', () => {
    assert.equal(chromiumVersion(TIZEN_10), 130);
    assert.throws(() => chromiumVersion('Mozilla/5.0'), /No Chromium version/);
});

test('the adapter realm has the builtins of the TV browser only', () => {
    const tv = loadAdapter(TIZEN_10);
    const typeOf = (expression: string): unknown => tv.evaluate('typeof ' + expression);

    // Node.js has them, Chromium 130 not yet
    for (const expression of ['Error.isError', 'Float16Array', 'Math.f16round', 'DataView.prototype.getFloat16', 'RegExp.escape']) {
        assert.equal(typeOf(expression), 'undefined', expression);
    }
    // Chromium 130 has these
    for (const expression of ['URL.parse', 'URL.canParse', 'structuredClone', '[].toSorted', 'Object.groupBy', 'Promise.withResolvers', 'Promise.try',
        'new Set().union', 'Iterator', '[].values().map', 'new ArrayBuffer(1).transfer', 'new URLSearchParams("a=1").size']) {
        assert.notEqual(typeOf(expression), 'undefined', expression);
    }
});

test('every API of the list is newer than Chromium 130, once', () => {
    for (const { since, name } of LATER_APIS) assert.ok(since > 130, name);
    assert.equal(new Set(LATER_APIS.map(({ name }) => name)).size, LATER_APIS.length);
});

test('what the harness gives the adapter comes from its realm, not from Node.js', () => {
    const tv = loadAdapter(TIZEN_10);
    // A NodeList, not an Array of Node.js
    assert.equal(tv.evaluate('Array.isArray(document.querySelectorAll("body"))'), false);
    assert.equal(tv.evaluate('document.querySelectorAll("body").item(0)'), tv.document.body);
    assert.equal(tv.evaluate('[...document.querySelectorAll("body, head")].length'), 2);
    // :has() selectors
    assert.equal(tv.evaluate('document.querySelector("html:has(body)")?.localName'), 'html');
});

test('smoke test: load, init, links, profile and keys', async () => {
    const { adapter, profile, options } = await profileFor(TIZEN_10, { storage: { tizenDebug: 'true' } });
    assert.deepEqual(adapter.calls.errors, []);
    assert.deepEqual(logged(adapter, 'error'), []);
    assert.deepEqual(profile, TIZEN_PROFILE);
    assert.deepEqual(options, { enableSsaRender: true, maxVideoWidth: 4096 });
    assert.deepEqual(plain(adapter.NativeShell.AppHost.screen()), { width: 3840, height: 2160 });

    adapter.NativeShell.openUrl('https://jellyfin.org/?api_key=secret');
    adapter.NativeShell.openUrl('ftp://jellyfin.org/');
    assert.doesNotThrow(() => adapter.NativeShell.openUrl('not a url'));
    assert.deepEqual(adapter.calls.appControls.map((control) => control.uri), ['https://jellyfin.org/?api_key=secret']);

    adapter.press(19);
    assert.deepEqual(dispatchedCodes(adapter), ['Pause']);
});
