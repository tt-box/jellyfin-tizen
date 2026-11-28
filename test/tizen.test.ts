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

interface Page {
    medias?: Json[];
    elements?: Record<string, Json>;
    storage?: Record<string, string>;
}

function loadAdapter(userAgent: string, page: Page = {}): Json {
    const store = new Map<string, string>(Object.entries(page.storage ?? {}));
    const windowListeners: Record<string, ((event: Json) => void)[]> = {};
    const calls: Json = { dispatched: [], appControls: [], screenSaver: [], exit: 0, hide: 0 };
    const noop = (): void => {};
    const listeners: Record<string, ((event: Json) => void)[]> = {};
    const clock = { offset: 0 };
    class Fake {}
    class FakeInput { type = 'text'; blurred = 0; blur(): void { this.blurred++; } }
    class FakeKeyboardEvent { constructor(type: string, init: Json) { Object.assign(this, init, { type }); } }
    class FakeAppControl { uri: string; constructor(_operation: string, uri: string) { this.uri = uri; } }
    class FakeMedia {
        paused = false;
        currentTime = 0;
        currentSrc = '';
        isConnected = true;
        ended = false;
        dataset: Record<string, string> = {};
        plays = 0;
        pause(): void { this.paused = true; listeners.pause?.forEach((listener) => listener({ target: this })); }
        play(): Promise<void> { this.plays++; this.paused = false; listeners.playing?.forEach((listener) => listener({ target: this })); return Promise.resolve(); }
    }

    const context: Json = {
        console: { log: noop, warn: noop, error: noop, debug: noop, info: noop },
        navigator: { userAgent, onLine: true },
        localStorage: { getItem: (key: string) => store.get(key) ?? null, setItem: (key: string, value: string) => store.set(key, String(value)) },
        location: { hash: '', href: 'file:///opt/usr/apps/www/index.html', origin: 'file://' },
        document: {
            hidden: false,
            addEventListener: (type: string, listener: (event: Json) => void) => (listeners[type] ??= []).push(listener),
            removeEventListener: (type: string, listener: (event: Json) => void) => {
                listeners[type] = (listeners[type] ?? []).filter((registered) => registered !== listener);
            },
            body: { dispatchEvent: (event: Json) => calls.dispatched.push(event) },
            activeElement: null,
            querySelector: (selector: string) => page.elements?.[selector] ?? null,
            querySelectorAll: (selector: string) => (selector === 'video, audio' ? page.medias ?? [] : []),
            createElement: () => ({ canPlayType: () => '' })
        },
        Date: Object.assign(class extends Date {}, { now: () => Date.now() + clock.offset }),
        // The screen saver check interval never runs: it would keep the test process alive
        crypto, TextEncoder, URL, btoa, setTimeout, clearTimeout, setInterval: () => 1, clearInterval: noop,
        HTMLMediaElement: FakeMedia, HTMLInputElement: FakeInput, HTMLTextAreaElement: Fake, HTMLAnchorElement: Fake, KeyboardEvent: FakeKeyboardEvent, Element: Fake,
        tizen: {
            ApplicationControl: FakeAppControl,
            application: {
                getCurrentApplication: () => ({ appInfo: { version: '12.4.3' }, exit: () => calls.exit++, hide: () => calls.hide++ }),
                launchAppControl: (control: Json) => calls.appControls.push(control.uri)
            },
            systeminfo: { getPropertyValue: (_: string, onSuccess: (info: Json) => void) => onSuccess({ resolutionWidth: 1920, resolutionHeight: 1080 }) },
            tvinputdevice: { registerKey: noop }
        },
        webapis: {
            productinfo: { isUdPanelSupported: () => true, getDuid: () => 'ZPCGVGAGGH73S', getRealModel: () => 'QE75QN90F' },
            appcommon: {
                AppCommonScreenSaverState: { SCREEN_SAVER_OFF: 0, SCREEN_SAVER_ON: 1 },
                setScreenSaver: (state: number, onSuccess: () => void) => { calls.screenSaver.push(state); onSuccess(); }
            }
        }
    };
    context.window = context;
    context.addEventListener = (type: string, listener: (event: Json) => void) => (windowListeners[type] ??= []).push(listener);

    vm.createContext(context);
    vm.runInContext(readFileSync(new URL('../www/tizen.js', import.meta.url), 'utf8'), context);
    page.medias = page.medias?.map(() => new FakeMedia());
    context.fire = (type: string, event: Json = {}) => listeners[type]?.forEach((listener) => listener(event));
    context.clock = clock;
    context.calls = calls;
    context.store = store;
    context.MediaClass = FakeMedia;
    // A key of the remote: returns the event to check what the adapter did with it
    context.press = (keyCode: number): Json => {
        const event: Json = { isTrusted: true, keyCode, code: '', repeat: false, preventDefault() { this.prevented = true; }, stopImmediatePropagation() { this.stopped = true; } };
        windowListeners.keydown?.forEach((listener) => listener(event));
        return event;
    };
    return context;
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
    const shell = loadAdapter(TIZEN_10).NativeShell;
    const info = plain(await shell.AppHost.init());

    assert.match(info.deviceId, /^[0-9a-f]{32}$/);
    assert.equal(info.deviceName, 'Samsung QE75QN90F');
    assert.equal(info.appVersion, '12.4.3');
    assert.equal(shell.AppHost.deviceId(), info.deviceId);
    assert.deepEqual(plain(shell.AppHost.screen()), { width: 3840, height: 2160 });
});

test('supported features', () => {
    const { AppHost } = loadAdapter(TIZEN_10).NativeShell;
    assert.equal(AppHost.supports('Exit'), true);
    assert.equal(AppHost.supports('externallinks'), true);
    assert.equal(AppHost.supports('remotecontrol'), false);
    assert.equal(AppHost.supports(), false);
});

test('Tizen 9+ profile drops Windows Media and Opus in HLS', async () => {
    const { AppHost } = loadAdapter(TIZEN_10).NativeShell;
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
    const { AppHost } = loadAdapter(TIZEN_8).NativeShell;
    const profile = plain(AppHost.getDeviceProfile(() => sampleProfile()));
    const containers = profile.DirectPlayProfiles.map((directPlay: Json) => directPlay.Container);

    assert.ok(containers.includes('wmv') && containers.includes('asf') && containers.includes('wma'));
    assert.equal(profile.DirectPlayProfiles[1].VideoCodec, 'h264,vc1');
});

// Tizen pauses the video itself just before hiding the app, and plays it again just before showing it
function background(awayMs: number, currentSrc = '', sessions: Json[][] = [[{ Id: 'session1' }]]): { context: Json; media: Json; requests: string[] } {
    const requests: string[] = [];
    const page: { medias: Json[] } = { medias: [{}] };
    const context = loadAdapter(TIZEN_10, page);
    const media = page.medias[0];
    context.ApiClient = {
        deviceId: () => 'dev',
        getSessions: async () => sessions.shift() ?? [{ Id: 'session1' }],
        getUrl: (name: string, params: Json) => name + '?' + new URLSearchParams(params).toString(),
        ajax: async (request: Json) => {
            requests.push(request.url);
            context.fire('loadstart', { target: media }); // the app plays the item again
        },
        reportPlaybackProgress: () => undefined
    };
    media.currentSrc = currentSrc;
    media.currentTime = 1538;
    media.duration = 6000;

    context.fire('playing', { target: media }); // jellyfin-web playback: the adapter hooks the reports
    context.ApiClient.reportPlaybackProgress({ ItemId: '2472f7a8b82333bb09cdbb4867b36f86', MediaSourceId: 'abc', AudioStreamIndex: 1, SubtitleStreamIndex: 5 });

    media.pause(); // by Tizen
    context.document.hidden = true;
    context.fire('visibilitychange');

    context.clock.offset = awayMs;
    if (!currentSrc) media.currentTime = 0; // Tizen reloaded the file
    context.document.hidden = false;
    context.fire('visibilitychange');
    context.clock.offset = 0;
    return { context, media, requests };
}

const SERVER_STREAM = 'http://thor/jellyfin/videos/2472f7a8-b823-33bb-09cd-bb4867b36f86/master.m3u8?MediaSourceId=abc&AudioStreamIndex=1';
const RESTART = 'Sessions/session1/Playing?playCommand=PlayNow&itemIds=2472f7a8b82333bb09cdbb4867b36f86&startPositionTicks=15380000000&mediaSourceId=abc&audioStreamIndex=1&subtitleStreamIndex=5';

test('the playback resumes after a short background', () => {
    const { media, requests } = background(10_000, SERVER_STREAM);
    assert.equal(media.paused, false);
    assert.deepEqual(requests, []);
});

test('a direct play resumes at its position after a long background', () => {
    const { media } = background(600_000);
    assert.equal(media.paused, false);
    assert.equal(media.currentTime, 1538);
});

test('a server stream is played again from its position, with its streams, after a long background', async () => {
    const { media, requests } = background(600_000, SERVER_STREAM);
    await new Promise((resolve) => setTimeout(resolve, 20));

    assert.equal(media.paused, true);
    assert.deepEqual(requests, [RESTART]);
});

test('the restart waits for the server session to come back', { timeout: 10_000 }, async () => {
    const { requests } = background(600_000, SERVER_STREAM, [[]]);
    await new Promise((resolve) => setTimeout(resolve, 3_000));

    assert.deepEqual(requests, [RESTART]);
});

// --- Remote keys ---------------------------------------------------------------------------------

const dispatchedCodes = (context: Json): string[] => context.calls.dispatched.map((event: Json) => event.code);

test('Pause is remapped on every page', () => {
    const context = loadAdapter(TIZEN_10);
    context.location.hash = '#/home';
    const event = context.press(19);
    assert.ok(event.prevented);
    assert.deepEqual(dispatchedCodes(context), ['Pause']);
});

test('digits and Channel +/- only drive the video player', () => {
    const context = loadAdapter(TIZEN_10);
    context.location.hash = '#/home';
    assert.ok(!context.press(53).prevented);
    assert.ok(!context.press(427).prevented);
    assert.deepEqual(dispatchedCodes(context), []);

    context.location.hash = '#/video';
    context.press(53);
    context.press(427);
    context.press(428);
    assert.deepEqual(dispatchedCodes(context), ['Digit5', 'MediaTrackNext', 'MediaTrackPrevious']);
});

test('keys keep their default behavior in a dialog or a text field', () => {
    const context = loadAdapter(TIZEN_10, { elements: { '.dialogContainer .dialog.opened': {} } });
    context.location.hash = '#/video';
    assert.ok(!context.press(53).prevented);

    const withField = loadAdapter(TIZEN_10);
    withField.location.hash = '#/video';
    withField.document.activeElement = new withField.HTMLInputElement();
    assert.ok(!withField.press(53).prevented);
    assert.ok(!withField.press(406).prevented); // Blue does not leave a search field
    assert.deepEqual(dispatchedCodes(withField), []);
});

test('the Samsung keyboard Done leaves the field', () => {
    const context = loadAdapter(TIZEN_10);
    const field = new context.HTMLInputElement();
    context.document.activeElement = field;
    assert.ok(context.press(65376).prevented);
    assert.equal(field.blurred, 1);
    assert.deepEqual(dispatchedCodes(context), ['ArrowDown']);
});

test('colour keys open the subtitle and audio menus of the video player', () => {
    let subtitles = 0;
    let audio = 0;
    const context = loadAdapter(TIZEN_10, {
        elements: {
            '.btnSubtitles': { classList: { contains: () => false }, click: () => subtitles++ },
            '.btnAudio': { classList: { contains: (name: string) => name === 'hide' }, click: () => audio++ }
        }
    });

    context.location.hash = '#/home';
    context.press(403);
    assert.equal(subtitles, 0);

    context.location.hash = '#/video';
    assert.ok(context.press(403).prevented);
    context.press(10221); // Caption
    context.press(404); // hidden audio button: no audio track to choose
    assert.equal(subtitles, 2);
    assert.equal(audio, 0);
});

test('Info shows the video OSD and Blue opens the search', () => {
    const context = loadAdapter(TIZEN_10);
    context.location.hash = '#/home';
    context.press(457);
    context.press(406);
    context.location.hash = '#/video';
    context.press(457);
    assert.deepEqual(dispatchedCodes(context), ['Find', 'ArrowUp']);
});

test('Back on the home screen hides the app, the Exit menu quits it', () => {
    const context = loadAdapter(TIZEN_10);
    context.NativeShell.AppHost.exit();
    assert.deepEqual([context.calls.exit, context.calls.hide], [1, 0]);

    context.press(10009);
    context.NativeShell.AppHost.exit();
    assert.deepEqual([context.calls.exit, context.calls.hide], [1, 1]);
});

// --- Links, screen saver, device id ------------------------------------------------------------

test('only web links are opened in the browser', () => {
    const context = loadAdapter(TIZEN_10);
    for (const url of ['file:///etc/passwd', 'tizen://settings', 'data:text/html,x', 'javascript:alert(1)']) {
        context.NativeShell.openUrl(url);
    }
    context.NativeShell.openUrl('https://www.imdb.com/title/tt4154756/');
    assert.deepEqual(context.calls.appControls, ['https://www.imdb.com/title/tt4154756/']);
});

test('the screen saver is off during the playback only', () => {
    const page: Page = { medias: [{}] };
    const context = loadAdapter(TIZEN_10, page);
    const media = page.medias![0];

    media.play();
    assert.deepEqual(context.calls.screenSaver, [0]);
    media.pause();
    assert.deepEqual(context.calls.screenSaver, [0, 1]);
});

test('the base64 DUID id of an older version is replaced by the hashed one', async () => {
    const legacy = btoa('tizen|ZPCGVGAGGH73S').replace(/=/g, '1');
    const context = loadAdapter(TIZEN_10, { storage: { _deviceId2: legacy } });
    const info = plain(await context.NativeShell.AppHost.init());
    assert.match(info.deviceId, /^[0-9a-f]{32}$/);
    assert.equal(context.store.get('_deviceId2'), info.deviceId);

    const kept = loadAdapter(TIZEN_10, { storage: { _deviceId2: 'TW96aWxsYS81LjAgKFNN' } });
    assert.equal(plain(await kept.NativeShell.AppHost.init()).deviceId, 'TW96aWxsYS81LjAgKFNN');
});
