/**
 * Checks that the jellyfin-web bundle in www/ still has what src/tizen.ts relies on.
 * Skipped until www/ is built from a jellyfin-web dist.
 */
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';

const www = new URL('../www/', import.meta.url);
const bundleName = existsSync(www) ? readdirSync(www).find((name) => /^main\..*bundle\.js$/.test(name)) : undefined;
const bundle = bundleName ? readFileSync(new URL(bundleName, www), 'utf8') : '';
const adapter = readFileSync(new URL('../src/tizen.ts', import.meta.url), 'utf8');

test('jellyfin-web still knows the features the adapter declares', { skip: !bundle && 'www/ not built' }, () => {
    const declared = /SupportedFeatures: AppFeature\[\] = \[([^\]]*)\]/.exec(adapter)?.[1];
    assert.ok(declared, 'SupportedFeatures not found in src/tizen.ts');

    for (const [, feature] of declared.matchAll(/'([a-z]+)'/g)) {
        assert.ok(bundle.includes(`="${feature}"`), `AppFeature "${feature}" is gone from jellyfin-web`);
    }
});

test('jellyfin-web still uses the NativeShell entry points', { skip: !bundle && 'www/ not built' }, () => {
    for (const name of ['NativeShell', 'AppHost', 'getDeviceProfile', 'getDefaultLayout', 'enableFullscreen', 'getPlugins', 'openUrl']) {
        assert.ok(bundle.includes(name), `"${name}" is gone from jellyfin-web`);
    }

    // Options passed to the profile builder
    for (const option of ['maxVideoWidth', 'enableSsaRender']) {
        assert.ok(bundle.includes(`.${option}`), `profile option "${option}" is gone from jellyfin-web`);
    }

    // Settings the adapter sets as defaults
    for (const setting of ['subtitlerenderpgs', 'preferFmp4HlsContainer']) {
        assert.ok(bundle.includes(setting), `setting "${setting}" is gone from jellyfin-web`);
    }
});
