import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';
import { ADAPTER, dispatchedCodes, loadAdapter, TIZEN_10 } from '../helpers/adapter.ts';

test('supported features, whatever their case', () => {
    const { AppHost } = loadAdapter(TIZEN_10).NativeShell;
    for (const feature of ['exit', 'Exit', 'EXITMENU', 'externallinks', 'multiserver', 'screensaver']) assert.equal(AppHost.supports(feature), true, feature);
    for (const feature of ['remotecontrol', 'chromecast', '', undefined]) assert.equal(AppHost.supports(feature), false, String(feature));
});

test('TV layout, app name and version', () => {
    const { AppHost } = loadAdapter(TIZEN_10).NativeShell;
    assert.equal(AppHost.getDefaultLayout(), 'tv');
    assert.equal(AppHost.appName(), 'Jellyfin for Tizen');
    assert.equal(AppHost.appVersion(), '12.4.3');
});

test('the adapter runs once when its script is loaded twice', () => {
    const context = loadAdapter(TIZEN_10);
    const shell = context.NativeShell;
    vm.runInContext(readFileSync(ADAPTER, 'utf8'), context);
    assert.equal(context.NativeShell, shell);
    context.press(19);
    assert.deepEqual(dispatchedCodes(context), ['Pause']);
});
