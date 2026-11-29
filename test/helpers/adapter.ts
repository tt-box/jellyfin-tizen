/**
 * Runs the built adapter (www/tizen.js) in a VM context with fake Tizen and Samsung APIs.
 * npm test builds it first (npm run adapter).
 */
import { readFileSync } from 'node:fs';
import type { TestContext } from 'node:test';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

export const TIZEN_10 = 'Mozilla/5.0 (SMART-TV; LINUX; Tizen 10.0) AppleWebKit/537.36 (KHTML, like Gecko) 130.0.6723.58/10.0 TV Safari/537.36';
export const TIZEN_9 = 'Mozilla/5.0 (SMART-TV; LINUX; Tizen 9.0) AppleWebKit/537.36 (KHTML, like Gecko) 120.0.6099.5/9.0 TV Safari/537.36';
export const TIZEN_8 = 'Mozilla/5.0 (SMART-TV; LINUX; Tizen 8.0) AppleWebKit/537.36 (KHTML, like Gecko) 108.0.5359.1/8.0 TV Safari/537.36';

export const ADAPTER = new URL('../../www/tizen.js', import.meta.url);

export type Json = any;

export interface Page {
    medias?: Json[]; // replaced by fake media elements
    elements?: Record<string, Json>; // document.querySelector results
    storage?: Record<string, string>; // localStorage
    uhd?: boolean; // UHD panel (default true)
    is8K?: boolean; // 8K panel
    canPlay?: string; // canPlayType answer (default '')
    model?: string | null; // TV model (null: unknown)
    duid?: string | null; // TV DUID (null: unknown)
    subtle?: boolean; // crypto.subtle available (default true)
    display?: { resolutionWidth: number; resolutionHeight: number } | 'error' | 'throw' | 'never';
    keyBatch?: 'ok' | 'throw'; // registerKeyBatch (default: not available)
    failingKey?: string; // registerKey throws for this key
    appcommon?: boolean; // webapis.appcommon available (default true)
    screenSaverFailures?: number; // first setScreenSaver calls that fail
    hide?: boolean; // application hide() available (default true)
    launchThrows?: boolean; // launchAppControl throws
}

/** Loads the adapter: enable mocked timers (t.mock.timers) before, as the adapter keeps setTimeout */
export function loadAdapter(userAgent: string, page: Page = {}): Json {
    const store = new Map<string, string>(Object.entries(page.storage ?? {}));
    const windowListeners: Record<string, ((event: Json) => void)[]> = {};
    const listeners: Record<string, ((event: Json) => void)[]> = {};
    const calls: Json = { dispatched: [], appControls: [], screenSaver: [], screenSaverAttempts: 0, exit: 0, hide: 0, keys: [], batches: 0, display: [] };
    const noop = (): void => {};
    // Date.now() only moves with the test (clock.offset): bounds are checked to the millisecond
    const clock = { base: Date.now(), offset: 0 };
    let screenSaverFailures = page.screenSaverFailures ?? 0;

    class Fake {}
    class FakeInput {
        type = 'text';
        blurred = 0;
        blur(): void { this.blurred++; }
        dispatchEvent(event: Json): void { calls.dispatched.push(event); }
    }
    class FakeAnchor { href: string; constructor(href: string) { this.href = href; } closest(): FakeAnchor { return this; } }
    class FakeKeyboardEvent { constructor(type: string, init: Json) { Object.assign(this, init, { type }); } }
    class FakeAppControl { uri: string; constructor(_operation: string, uri: string) { this.uri = uri; } }
    class FakeMedia {
        paused = true;
        currentTime = 0;
        currentSrc = '';
        duration = NaN;
        isConnected = true;
        ended = false;
        dataset: Record<string, string> = {};
        plays = 0;
        pause(): void { this.paused = true; listeners.pause?.forEach((listener) => listener({ target: this })); }
        play(): Promise<void> { this.plays++; this.paused = false; listeners.playing?.forEach((listener) => listener({ target: this })); return Promise.resolve(); }
    }

    const display = page.display ?? { resolutionWidth: 1920, resolutionHeight: 1080 };
    const model = page.model === undefined ? 'QE75QN90F' : page.model;
    const duid = page.duid === undefined ? 'ZPCGVGAGGH73S' : page.duid;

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
            createElement: () => ({ canPlayType: () => page.canPlay ?? '' })
        },
        Date: Object.assign(class extends Date {}, { now: () => clock.base + clock.offset }),
        crypto: { getRandomValues: (array: Uint8Array) => crypto.getRandomValues(array), subtle: page.subtle === false ? undefined : crypto.subtle },
        // The screen saver check interval never runs: it would keep the test process alive
        TextEncoder, URL, btoa, setTimeout, clearTimeout, setInterval: () => 1, clearInterval: noop,
        HTMLMediaElement: FakeMedia, HTMLInputElement: FakeInput, HTMLTextAreaElement: Fake, HTMLAnchorElement: FakeAnchor, KeyboardEvent: FakeKeyboardEvent, Element: Fake,
        tizen: {
            ApplicationControl: FakeAppControl,
            application: {
                getCurrentApplication: () => ({
                    appInfo: { version: '12.4.3' },
                    exit: () => calls.exit++,
                    hide: page.hide === false ? undefined : () => calls.hide++
                }),
                launchAppControl: (control: Json) => {
                    if (page.launchThrows) throw new Error('launch');
                    calls.appControls.push(control.uri);
                }
            },
            systeminfo: {
                getPropertyValue: (_: string, onSuccess: (info: Json) => void, onError: (error: Json) => void) => {
                    if (display === 'throw') throw new Error('systeminfo');
                    if (display === 'error') onError(new Error('DISPLAY'));
                    else if (display === 'never') calls.display.push(onSuccess);
                    else onSuccess(display);
                }
            },
            tvinputdevice: {
                registerKey: (key: string) => {
                    if (key === page.failingKey) throw new Error(key);
                    calls.keys.push(key);
                },
                registerKeyBatch: page.keyBatch ? (keys: string[]) => {
                    calls.batches++;
                    if (page.keyBatch === 'throw') throw new Error('batch');
                    calls.keys.push(...keys);
                } : undefined
            }
        },
        webapis: {
            productinfo: {
                is8KPanelSupported: () => page.is8K ?? false,
                isUdPanelSupported: () => page.uhd ?? true,
                getDuid: () => duid ?? undefined,
                getRealModel: () => model ?? undefined
            },
            appcommon: page.appcommon === false ? undefined : {
                AppCommonScreenSaverState: { SCREEN_SAVER_OFF: 0, SCREEN_SAVER_ON: 1 },
                setScreenSaver: (state: number, onSuccess: () => void, onError: (error: Json) => void) => {
                    calls.screenSaverAttempts++;
                    if (screenSaverFailures > 0) {
                        screenSaverFailures--;
                        onError(new Error('screen saver'));
                        return;
                    }
                    calls.screenSaver.push(state);
                    onSuccess();
                }
            }
        }
    };
    context.window = context;
    context.addEventListener = (type: string, listener: (event: Json) => void) => (windowListeners[type] ??= []).push(listener);

    vm.createContext(context);
    // The file name gives readable stack traces and lets the coverage count www/tizen.js
    vm.runInContext(readFileSync(ADAPTER, 'utf8'), context, { filename: fileURLToPath(ADAPTER) });
    page.medias = page.medias?.map(() => new FakeMedia());

    context.fire = (type: string, event: Json = {}) => listeners[type]?.forEach((listener) => listener(event));
    context.fireWindow = (type: string, event: Json = {}) => windowListeners[type]?.forEach((listener) => listener(event));
    context.clock = clock;
    context.calls = calls;
    context.store = store;
    context.Anchor = FakeAnchor;
    // A key of the remote: returns the event to check what the adapter did with it
    context.press = (keyCode: number, init: Json = {}): Json => {
        const event: Json = { isTrusted: true, keyCode, code: '', repeat: false, ...init, preventDefault() { this.prevented = true; }, stopImmediatePropagation() { this.stopped = true; } };
        windowListeners.keydown?.forEach((listener) => listener(event));
        return event;
    };
    return context;
}

/** Plain objects: the adapter runs in another realm */
export const plain = (value: unknown): Json => JSON.parse(JSON.stringify(value));

/** KeyboardEvent codes the adapter dispatched */
export const dispatchedCodes = (context: Json): string[] => context.calls.dispatched.map((event: Json) => event.code);

/** Runs the mocked timers by steps, and the promises in between */
export async function advance(t: TestContext, ms: number, step = 500): Promise<void> {
    const settle = async (): Promise<void> => {
        for (let i = 0; i < 5; i++) await new Promise((resolve) => setImmediate(resolve));
    };
    // The promises started before (e.g. by an event) schedule their timers at the current time
    await settle();
    for (let elapsed = 0; elapsed < ms; elapsed += step) {
        t.mock.timers.tick(Math.min(step, ms - elapsed));
        await settle();
    }
}

/** Lets the pending promises run */
export const flush = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 20));

export function sampleProfile(): Json {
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

// --- Playback in the background ----------------------------------------------------------------

export const ITEM = '2472f7a8b82333bb09cdbb4867b36f86';
export const SERVER = 'http://thor/jellyfin';
export const SERVER_STREAM = `${SERVER}/videos/2472f7a8-b823-33bb-09cd-bb4867b36f86/master.m3u8?MediaSourceId=abc&AudioStreamIndex=1`;
export const DIRECT_STREAM = `${SERVER}/Videos/${ITEM}/stream.mkv?Static=true`;
export const POSITION = 1538;
export const RESTART = `Sessions/session1/Playing?playCommand=PlayNow&itemIds=${ITEM}&startPositionTicks=15380000000&mediaSourceId=abc&audioStreamIndex=1&subtitleStreamIndex=5`;

export interface PlaybackOptions {
    src?: string;
    duration?: number;
    sessions?: Json[][]; // getSessions answers, then one session
    deliver?: boolean; // the app plays the item again on the PlayNow command (default true)
    report?: 'reportPlaybackStart' | 'reportPlaybackProgress';
    reportedItem?: string;
}

/** A jellyfin-web playback at POSITION, with its streams reported to the server */
export function playback(options: PlaybackOptions = {}): { context: Json; media: Json; requests: string[] } {
    const requests: string[] = [];
    const page: Page = { medias: [{}] };
    const context = loadAdapter(TIZEN_10, page);
    const media = page.medias![0];
    const sessions = options.sessions ?? [];

    context.ApiClient = {
        deviceId: () => 'dev',
        serverAddress: () => SERVER,
        getSessions: async () => sessions.shift() ?? [{ Id: 'session1' }],
        getUrl: (name: string, params: Json) => name + '?' + new URLSearchParams(params).toString(),
        ajax: async (request: Json) => {
            requests.push(request.url);
            if (options.deliver !== false) context.fire('loadstart', { target: media });
        },
        reportPlaybackStart: () => undefined,
        reportPlaybackProgress: () => undefined
    };

    media.currentSrc = options.src ?? DIRECT_STREAM;
    media.duration = options.duration ?? 6000;
    media.play(); // jellyfin-web playback: the adapter hooks the reports
    media.currentTime = POSITION;
    context.ApiClient[options.report ?? 'reportPlaybackProgress']({ ItemId: options.reportedItem ?? ITEM, MediaSourceId: 'abc', AudioStreamIndex: 1, SubtitleStreamIndex: 5 });
    return { context, media, requests };
}

/**
 * Home and back after awayMs: Tizen pauses the media just before hiding the app (pausedBeforeHideMs
 * before), and reloads it at reloadedAt (a server stream keeps its clock, a direct play restarts at 0)
 */
export function background(context: Json, media: Json, awayMs: number, { pausedBeforeHideMs = 0, reloadedAt }: { pausedBeforeHideMs?: number; reloadedAt?: number } = {}): void {
    media.pause();
    context.clock.offset += pausedBeforeHideMs;
    context.document.hidden = true;
    context.fire('visibilitychange');

    context.clock.offset += awayMs;
    media.currentTime = reloadedAt ?? (media.currentSrc.includes('master.m3u8') ? media.currentTime : 0);
    context.document.hidden = false;
    context.fire('visibilitychange');
}
