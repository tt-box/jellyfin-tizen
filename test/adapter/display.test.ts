import assert from 'node:assert/strict';
import { test } from 'node:test';
import { advance, loadAdapter, plain, TIZEN_10 } from '../helpers/adapter.ts';

const screenOf = async (page: object): Promise<unknown> => {
    const { AppHost } = loadAdapter(TIZEN_10, page).NativeShell;
    await AppHost.init();
    return plain(AppHost.screen());
};

test('the UI resolution is scaled to the panel: Full HD, UHD, 8K', async () => {
    assert.deepEqual(await screenOf({ uhd: false }), { width: 1920, height: 1080 });
    assert.deepEqual(await screenOf({}), { width: 3840, height: 2160 });
    assert.deepEqual(await screenOf({ is8K: true }), { width: 7680, height: 4320 });
});

test('a UI already in UHD (3840 wide) is not scaled again, 3839 is', async () => {
    assert.deepEqual(await screenOf({ display: { resolutionWidth: 3840, resolutionHeight: 2160 } }), { width: 3840, height: 2160 });
    assert.deepEqual(await screenOf({ display: { resolutionWidth: 3839, resolutionHeight: 2160 } }), { width: 7678, height: 4320 });
});

test('a failing display info leaves no screen size, init still resolves', async () => {
    assert.equal(await screenOf({ display: 'error' }), null);
    assert.equal(await screenOf({ display: 'throw' }), null);
});

test('init waits at most 2 s for the display info, a late answer is still applied', async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const context = loadAdapter(TIZEN_10, { display: 'never' });
    let done = false;
    context.NativeShell.AppHost.init().then(() => { done = true; });

    await advance(t, 1999, 1999);
    assert.equal(done, false);
    await advance(t, 1, 1);
    assert.equal(done, true);
    assert.equal(context.NativeShell.AppHost.screen(), null);

    context.calls.display[0]({ resolutionWidth: 1920, resolutionHeight: 1080 });
    assert.deepEqual(plain(context.NativeShell.AppHost.screen()), { width: 3840, height: 2160 });
});
