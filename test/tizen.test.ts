/**
 * Runs the compiled www/tizen.js with fake Tizen APIs (npm test builds it first).
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';

const TIZEN_10 = 'Mozilla/5.0 (SMART-TV; LINUX; Tizen 10.0) AppleWebKit/537.36 (KHTML, like Gecko) 130.0.6723.58/10.0 TV Safari/537.36';
const TIZEN_8 = 'Mozilla/5.0 (SMART-TV; LINUX; Tizen 8.0) AppleWebKit/537.36 (KHTML, like Gecko) 108.0.5359.1/8.0 TV Safari/537.36';

type Json = any;

function loadAdapter(userAgent: string): Json {
    const store = new Map<string, string>();
    const noop = (): void => {};
    class Fake {}

    const context: Json = {
        console: { log: noop, warn: noop, error: noop, debug: noop, info: noop },
        navigator: { userAgent, onLine: true },
        localStorage: { getItem: (key: string) => store.get(key) ?? null, setItem: (key: string, value: string) => store.set(key, String(value)) },
        location: { hash: '', href: 'file:///opt/usr/apps/www/index.html', origin: 'file://' },
        document: {
            hidden: false,
            addEventListener: noop,
            querySelector: () => null,
            querySelectorAll: () => [],
            createElement: () => ({ canPlayType: () => '' })
        },
        crypto, TextEncoder, URL, btoa, setTimeout, clearTimeout, setInterval, clearInterval,
        HTMLMediaElement: Fake, HTMLInputElement: Fake, HTMLTextAreaElement: Fake, HTMLAnchorElement: Fake, KeyboardEvent: Fake, Element: Fake,
        tizen: {
            application: { getCurrentApplication: () => ({ appInfo: { version: '12.4.3' }, exit: noop }) },
            systeminfo: { getPropertyValue: (_: string, onSuccess: (info: Json) => void) => onSuccess({ resolutionWidth: 1920, resolutionHeight: 1080 }) },
            tvinputdevice: { registerKey: noop }
        },
        webapis: { productinfo: { isUdPanelSupported: () => true, getDuid: () => 'ZPCGVGAGGH73S', getRealModel: () => 'QE75QN90F' } }
    };
    context.window = context;
    context.addEventListener = noop;

    vm.createContext(context);
    vm.runInContext(readFileSync(new URL('../www/tizen.js', import.meta.url), 'utf8'), context);
    return context.NativeShell;
}

// Plain objects: the adapter runs in another realm
const plain = (value: unknown): Json => JSON.parse(JSON.stringify(value));

function sampleProfile(): Json {
    return {
        DirectPlayProfiles: [
            { Container: 'mp4,m4v', Type: 'Video', VideoCodec: 'h264,hevc,vc1', AudioCodec: 'aac,ac3,opus' },
            { Container: 'mkv', Type: 'Video', VideoCodec: 'h264,vc1', AudioCodec: 'aac,wma' },
            { Container: 'm2ts', Type: 'Video', VideoCodec: 'vc1', AudioCodec: 'ac3' },
            { Container: 'wmv', Type: 'Video' },
            { Container: 'asf', Type: 'Video', VideoCodec: '' },
            { Container: 'wma', Type: 'Audio' },
            { Container: 'flac', Type: 'Audio' },
            { Container: 'hls', Type: 'Video', VideoCodec: 'h264,hevc', AudioCodec: 'aac,opus' },
            { Container: 'hls', Type: 'Video', VideoCodec: 'av1', AudioCodec: 'opus' }
        ],
        TranscodingProfiles: [
            { Container: 'mp4', Type: 'Video', Protocol: 'hls', VideoCodec: 'hevc,h264', AudioCodec: 'aac,ac3,opus' },
            { Container: 'opus', Type: 'Audio', Protocol: 'http', AudioCodec: 'opus' }
        ],
        CodecProfiles: []
    };
}

test('init gives a stable hashed device id', async () => {
    const shell = loadAdapter(TIZEN_10);
    const info = plain(await shell.AppHost.init());

    assert.match(info.deviceId, /^[0-9a-f]{32}$/);
    assert.equal(info.deviceName, 'Samsung QE75QN90F');
    assert.equal(info.appVersion, '12.4.3');
    assert.equal(shell.AppHost.deviceId(), info.deviceId);
    assert.deepEqual(plain(shell.AppHost.screen()), { width: 3840, height: 2160 });
});

test('supported features', () => {
    const { AppHost } = loadAdapter(TIZEN_10);
    assert.equal(AppHost.supports('Exit'), true);
    assert.equal(AppHost.supports('externallinks'), true);
    assert.equal(AppHost.supports('remotecontrol'), false);
    assert.equal(AppHost.supports(), false);
});

test('Tizen 9+ profile drops Windows Media and Opus in HLS', async () => {
    const { AppHost } = loadAdapter(TIZEN_10);
    await AppHost.init();

    let options: Json;
    const profile = plain(AppHost.getDeviceProfile((builderOptions: Json) => {
        options = plain(builderOptions);
        return sampleProfile();
    }));

    assert.deepEqual(options, { enableSsaRender: true, maxVideoWidth: 4096 });
    assert.deepEqual(profile.DirectPlayProfiles, [
        { Container: 'mp4,m4v', Type: 'Video', VideoCodec: 'h264,hevc', AudioCodec: 'aac,ac3,opus' },
        { Container: 'mkv', Type: 'Video', VideoCodec: 'h264', AudioCodec: 'aac' },
        { Container: 'flac', Type: 'Audio' },
        { Container: 'hls', Type: 'Video', VideoCodec: 'h264,hevc', AudioCodec: 'aac' }
    ]);
    assert.deepEqual(profile.TranscodingProfiles, [
        { Container: 'mp4', Type: 'Video', Protocol: 'hls', VideoCodec: 'hevc,h264', AudioCodec: 'aac,ac3' },
        { Container: 'opus', Type: 'Audio', Protocol: 'http', AudioCodec: 'opus' }
    ]);
});

test('older TVs keep Windows Media', () => {
    const { AppHost } = loadAdapter(TIZEN_8);
    const profile = plain(AppHost.getDeviceProfile(() => sampleProfile()));
    const containers = profile.DirectPlayProfiles.map((directPlay: Json) => directPlay.Container);

    assert.ok(containers.includes('wmv') && containers.includes('asf') && containers.includes('wma'));
    assert.equal(profile.DirectPlayProfiles[1].VideoCodec, 'h264,vc1');
});
