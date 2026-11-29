/**
 * The oldest supported TVs: Tizen 7 runs Chromium 94, Tizen 8 Chromium 108. The harness gives the
 * adapter their globals only, so that a newer API (URL.canParse, structuredClone, ...) fails here.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chromiumVersion, dispatchedCodes, LATER_BUILTINS, loadAdapter, logged, plain, TIZEN_10, TIZEN_7, TIZEN_8, TIZEN_9 } from '../helpers/adapter.ts';
import { profileFor, TIZEN_8_PROFILE } from '../helpers/profile.ts';

const TVS = [TIZEN_7, TIZEN_8, TIZEN_9, TIZEN_10];

test('the user agents give the Chromium of each Tizen', () => {
    assert.deepEqual(TVS.map(chromiumVersion), [94, 108, 120, 130]);
    assert.throws(() => chromiumVersion('Mozilla/5.0'), /No Chromium version/);
});

test('the adapter realm has the builtins of the TV browser only', () => {
    const typeOf = (userAgent: string, expression: string): unknown => loadAdapter(userAgent).evaluate('typeof ' + expression);

    for (const expression of ['URL.canParse', 'structuredClone', '[].findLast', '[].toSorted', 'Object.groupBy', 'Promise.withResolvers', 'Array.fromAsync', '"".isWellFormed', 'new Uint8Array().findLast', 'new Set().union', 'Iterator']) {
        assert.equal(typeOf(TIZEN_7, expression), 'undefined', expression);
    }
    // Chromium 94 has these
    for (const expression of ['[].at', 'Object.hasOwn', 'Promise.any', 'String.prototype.replaceAll', 'queueMicrotask', 'crypto.subtle']) {
        assert.notEqual(typeOf(TIZEN_7, expression), 'undefined', expression);
    }

    // Tizen 8 (Chromium 108): findLast and structuredClone, not toSorted nor URL.canParse
    assert.equal(typeOf(TIZEN_8, '[].findLast'), 'function');
    assert.equal(typeOf(TIZEN_8, 'structuredClone'), 'function');
    assert.equal(typeOf(TIZEN_8, '[].toSorted'), 'undefined');
    assert.equal(typeOf(TIZEN_8, 'URL.canParse'), 'undefined');
    // Tizen 9 (Chromium 120): URL.canParse, not URL.parse
    assert.equal(typeOf(TIZEN_9, 'URL.canParse'), 'function');
    assert.equal(typeOf(TIZEN_9, 'URL.parse'), 'undefined');
    assert.equal(typeOf(TIZEN_10, 'URL.parse'), 'function');
});

test('every removed builtin is newer than Chromium 94', () => {
    for (const [since, path] of LATER_BUILTINS) assert.ok(since > 94, path);
});

test('Tizen 7 smoke test: load, init, links, profile and keys', async () => {
    const { adapter, profile, options } = await profileFor(TIZEN_7);
    assert.deepEqual(adapter.calls.errors, []);
    assert.deepEqual(logged(adapter, 'error'), []);
    assert.deepEqual(profile, TIZEN_8_PROFILE);
    assert.deepEqual(options, { enableSsaRender: true, maxVideoWidth: 4096 });
    assert.deepEqual(plain(adapter.NativeShell.AppHost.screen()), { width: 3840, height: 2160 });

    adapter.NativeShell.openUrl('https://jellyfin.org/');
    adapter.NativeShell.openUrl('ftp://jellyfin.org/');
    assert.deepEqual(adapter.calls.appControls.map((control) => control.uri), ['https://jellyfin.org/']);

    adapter.press(19);
    assert.deepEqual(dispatchedCodes(adapter), ['Pause']);
});

test('links open on every TV, with the debug logs on', () => {
    for (const userAgent of TVS) {
        const adapter = loadAdapter(userAgent, { storage: { tizenDebug: 'true' } });
        assert.doesNotThrow(() => adapter.NativeShell.openUrl('https://jellyfin.org/?api_key=secret'), userAgent);
        assert.doesNotThrow(() => adapter.NativeShell.openUrl('not a url'), userAgent);
        assert.deepEqual(adapter.calls.appControls.map((control) => control.uri), ['https://jellyfin.org/?api_key=secret'], userAgent);
    }
});
