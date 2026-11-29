import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadAdapter, plain, TIZEN_10 } from '../helpers/adapter.ts';

const HEX_ID = /^[0-9a-f]{32}$/;

test('init gives a hashed device id from the DUID, the TV model and the app version', async () => {
    const info = plain(await loadAdapter(TIZEN_10).NativeShell.AppHost.init());
    assert.match(info.deviceId, HEX_ID);
    assert.equal(info.deviceName, 'Samsung QE75QN90F');
    assert.equal(info.appName, 'Jellyfin for Tizen');
    assert.equal(info.appVersion, '12.4.3');
});

test('the same TV gets the same id after a reinstall (empty storage), another TV another one', async () => {
    const first = plain(await loadAdapter(TIZEN_10).NativeShell.AppHost.init()).deviceId;
    const reinstalled = plain(await loadAdapter(TIZEN_10).NativeShell.AppHost.init()).deviceId;
    const other = plain(await loadAdapter(TIZEN_10, { duid: 'OTHERDUID0001' }).NativeShell.AppHost.init()).deviceId;
    assert.equal(reinstalled, first);
    assert.notEqual(other, first);
});

test('the id is stored once generated, and a stored id is kept', async () => {
    const context = loadAdapter(TIZEN_10);
    const { deviceId } = plain(await context.NativeShell.AppHost.init());
    assert.equal(context.store.get('_deviceId2'), deviceId);
    assert.equal(context.NativeShell.AppHost.deviceId(), deviceId);

    const kept = loadAdapter(TIZEN_10, { storage: { _deviceId2: 'TW96aWxsYS81LjAgKFNN' } });
    assert.equal(plain(await kept.NativeShell.AppHost.init()).deviceId, 'TW96aWxsYS81LjAgKFNN');
});

test('the base64 DUID id of an older version is replaced by the hashed one', async () => {
    const legacy = btoa('tizen|ZPCGVGAGGH73S').replace(/=/g, '1');
    const context = loadAdapter(TIZEN_10, { storage: { _deviceId2: legacy } });
    const { deviceId } = plain(await context.NativeShell.AppHost.init());
    assert.match(deviceId, HEX_ID);
    assert.equal(context.store.get('_deviceId2'), deviceId);
});

test('without DUID or without crypto.subtle, a random id is generated and then kept', async () => {
    for (const page of [{ duid: null }, { subtle: false }]) {
        const context = loadAdapter(TIZEN_10, page);
        const { deviceId } = plain(await context.NativeShell.AppHost.init());
        assert.match(deviceId, HEX_ID);
        assert.equal(plain(await context.NativeShell.AppHost.init()).deviceId, deviceId);
    }
    const a = plain(await loadAdapter(TIZEN_10, { duid: null }).NativeShell.AppHost.init()).deviceId;
    const b = plain(await loadAdapter(TIZEN_10, { duid: null }).NativeShell.AppHost.init()).deviceId;
    assert.notEqual(a, b);
});

test('an unknown model gives a generic device name', () => {
    assert.equal(loadAdapter(TIZEN_10, { model: null }).NativeShell.AppHost.deviceName(), 'Samsung Smart TV');
});
