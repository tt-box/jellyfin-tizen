/**
 * The player page of the YouTube trailers (service/service.js), a Tizen web service of the
 * package: its declaration in config.xml and the WGT, its origin (the one of src/youtube.ts, allowed
 * by the CSP of the app), its HTTP handler (127.0.0.1 only, GET /player.html only), and the script of
 * its page (the init of the app from its parent only, the commands, the time limit of the API).
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import http from 'node:http';
import  { type AddressInfo } from 'node:net';
import { test } from 'node:test';
import vm from 'node:vm';
import { CSP } from '../scripts/build.ts';
import { STAGED_FILES } from '../scripts/stage.ts';
import { FakeEvent, type FakeMessagePort, flush, loadAdapter, TIZEN_10 } from './helpers/adapter.ts';

const root = new URL('../', import.meta.url);
const SERVICE_FILE = 'service/service.js';
const serviceCode = readFileSync(new URL(SERVICE_FILE, root), 'utf8');
const ORIGIN = 'http://127.0.0.1:8128';
const HOST = '127.0.0.1:8128';

interface FakeServer {
    port: number;
    host: string;
    handler: (request: unknown, response: unknown) => void;
    listening: boolean;
    errorListener?: (error: Error) => void;
}

interface Service {
    exports: { onStart(): void; onRequest(): void; onStop(): void; onExit(): void; handle(request: unknown, response: unknown): void };
    servers: FakeServer[];
    errors: unknown[];
}

/** service.js in a Node.js context of its own, its http module faked (or the one given) */
function loadService(httpModule?: unknown, { timers = { setTimeout: (): number => 0, clearTimeout: (): void => {} }, tizen }: { timers?: object; tizen?: unknown } = {}): Service {
    const servers: FakeServer[] = [];
    const errors: unknown[] = [];
    const fakeHttp = {
        createServer(handler: FakeServer['handler']) {
            const server: FakeServer & { on(type: string, listener: (error: Error) => void): void; listen(port: number, host: string): void; close(): void } = {
                port: 0,
                host: '',
                handler,
                listening: false,
                on: (type, listener) => {
                    if (type === 'error') server.errorListener = listener;
                },
                listen: (port, host) => {
                    Object.assign(server, { port, host, listening: true });
                },
                close: () => void (server.listening = false)
            };
            servers.push(server);
            return server;
        }
    };
    const module = { exports: {} as Service['exports'] };
    const require = (name: string): unknown => {
        if (name === 'http') return httpModule ?? fakeHttp;
        if (name === 'crypto') return { randomBytes: (size: number) => Buffer.from(globalThis.crypto.getRandomValues(new Uint8Array(size))) };
        throw new Error('service.js requires ' + name);
    };
    vm.runInNewContext(serviceCode, { module, require, console: { error: (...args: unknown[]) => void errors.push(args) }, ...timers, tizen }, { filename: SERVICE_FILE });
    return { exports: module.exports, servers, errors };
}

interface Answer { status: number; headers: Record<string, string>; body: string }

/** A request to the handler */
function request(service: Service, method: string, url: string, host: string | null = HOST): Answer {
    const answer: Answer = { status: 0, headers: {}, body: '' };
    service.exports.handle({ method, url, headers: host === null ? {} : { host } }, {
        writeHead(status: number, headers: Record<string, string>) {
            answer.status = status;
            answer.headers = headers;
        },
        end(body: string) {
            answer.body = body;
        }
    });
    return answer;
}

/** The nonce of the policy, of the inline script and style */
const nonces = (answer: Answer): string[] => [
    /'nonce-([^']+)'/.exec(answer.headers['Content-Security-Policy'] ?? '')?.[1] ?? '',
    /<script nonce="([^"]+)">/.exec(answer.body)?.[1] ?? '',
    /<style nonce="([^"]+)">/.exec(answer.body)?.[1] ?? ''
];

test('config.xml declares the service in the package, its file is in the WGT', () => {
    const config = readFileSync(new URL('config.xml', root), 'utf8');
    const pkg = /<tizen:application\s[^>]*\bpackage="([^"]+)"/.exec(config)?.[1];
    const service = /<tizen:service\s+id="([^"]+)"\s+type="service">\s*<tizen:content src="([^"]+)"\/>/.exec(config);
    assert.ok(pkg && service, 'no <tizen:service> in config.xml');
    // The id launched by src/youtube.ts: <package id>.youtube
    assert.equal(service[1], pkg + '.youtube');
    assert.equal(service[2], SERVICE_FILE);
    assert.ok(STAGED_FILES.includes(SERVICE_FILE.split('/')[0]!), 'service/ is not staged');
    for (const privilege of ['application.launch', 'internet']) assert.ok(config.includes('http://tizen.org/privilege/' + privilege), privilege);
    const youtube = readFileSync(new URL('src/youtube.ts', root), 'utf8');
    assert.match(youtube, /const YOUTUBE_SERVICE = 'youtube';/);
});

test('the origin of the page is the one of the adapter, and the CSP of the app lets it in a frame', () => {
    assert.match(readFileSync(new URL('src/youtube.ts', root), 'utf8'), new RegExp("const YOUTUBE_ORIGIN = '" + ORIGIN + "';"));
    assert.match(serviceCode, /var HOST = '127\.0\.0\.1';\s+var PORT = 8128;\s+var PATH = '\/player\.html';/);
    // No frame-src or child-src: frames fall back to default-src, whose * allows any http origin
    const directives = new Map(CSP.split(';').map((directive) => directive.trim().split(/\s+/)).filter(([name]) => name).map(([name, ...sources]) => [name!, sources]));
    assert.equal(directives.has('frame-src'), false);
    assert.equal(directives.has('child-src'), false);
    assert.ok(directives.get('default-src')?.includes('*'));
});

test('it listens on 127.0.0.1 only, once; stopped and started again by Tizen', () => {
    const service = loadService();
    assert.equal(service.servers.length, 1);
    const [server] = service.servers;
    assert.deepEqual([server!.port, server!.host, server!.listening], [8128, '127.0.0.1', true]);
    service.exports.onStart();
    service.exports.onRequest();
    assert.equal(service.servers.length, 1);

    service.exports.onStop();
    assert.equal(server!.listening, false);
    service.exports.onExit();
    service.exports.onRequest();
    assert.equal(service.servers.length, 2);
    assert.equal(service.servers[1]!.listening, true);

    // The port taken: logged, started again by the next launch
    service.servers[1]!.errorListener!(new Error('listen EADDRINUSE'));
    assert.deepEqual(service.errors, [['YouTube player service: listen EADDRINUSE']]);
    service.exports.onRequest();
    assert.equal(service.servers.length, 3);
});

test('GET /player.html: the page, its inline script and style allowed by a nonce of the request only', () => {
    const service = loadService();
    const answer = request(service, 'GET', '/player.html');
    assert.equal(answer.status, 200);
    assert.equal(answer.headers['Content-Type'], 'text/html; charset=utf-8');
    assert.equal(answer.headers['Cache-Control'], 'no-store');
    assert.equal(answer.headers['Referrer-Policy'], 'strict-origin-when-cross-origin');
    assert.equal(answer.headers['X-Content-Type-Options'], 'nosniff');
    const [nonce, script, style] = nonces(answer);
    assert.match(nonce!, /^[A-Za-z0-9+/]{22}==$/);
    assert.deepEqual([script, style], [nonce, nonce]);
    assert.equal(answer.headers['Content-Security-Policy'], "default-src 'none'; script-src 'nonce-" + nonce + "' https://www.youtube.com https://s.ytimg.com; "
        + "style-src 'nonce-" + nonce + "'; frame-src https://www.youtube.com https://www.youtube-nocookie.com; base-uri 'none'; form-action 'none'");
    assert.match(answer.body, /^<!DOCTYPE html>/);
    assert.ok(answer.body.includes('<div id="player"></div>'));
    assert.notEqual(nonces(request(service, 'GET', '/player.html'))[0], nonce);
    // No access-control header: the app does not read the page, it shows it
    assert.equal(Object.keys(answer.headers).some((name) => name.toLowerCase().startsWith('access-control')), false);
});

test('anything else is 404: other paths, a query, other methods, another host', () => {
    const service = loadService();
    const refused: [string, string, string | null][] = [
        ['GET', '/', HOST], ['GET', '/player.html?v=x', HOST], ['GET', '/player.html/', HOST], ['GET', '/log', HOST], ['GET', '/debug/logs', HOST],
        ['GET', '/trailer?tmdbId=1', HOST], ['POST', '/player.html', HOST], ['HEAD', '/player.html', HOST], ['OPTIONS', '/player.html', HOST],
        // DNS rebinding: a site resolved to 127.0.0.1
        ['GET', '/player.html', 'evil.example:8128'], ['GET', '/player.html', 'localhost:8128'], ['GET', '/player.html', null]
    ];
    for (const [method, url, host] of refused) {
        const answer = request(service, method, url, host);
        assert.equal(answer.status, 404, method + ' ' + url + ' ' + host);
        assert.equal(answer.body, 'Not found\n');
        assert.equal(answer.headers['Content-Type'], 'text/plain; charset=utf-8');
    }
});

test('a real HTTP server: the page for GET /player.html, 404 for a POST', async () => {
    const servers: http.Server[] = [];
    // The real http module, the server on a free port of 127.0.0.1
    const realHttp = {
        createServer(handler: http.RequestListener) {
            const server = http.createServer(handler);
            servers.push(server);
            const listen = server.listen.bind(server);
            return Object.assign(server, { listen: (_port: number, host: string) => listen(0, host) });
        }
    };
    loadService(realHttp);
    const server = servers[0]!;
    await new Promise((resolve) => (server.listening ? resolve(undefined) : server.once('listening', resolve)));
    const { address, port } = server.address() as AddressInfo;
    assert.equal(address, '127.0.0.1');
    const ask = (method: string): Promise<{ status: number; body: string }> => new Promise((resolve, reject) => {
        const req = http.request({ host: '127.0.0.1', port, method, path: '/player.html', headers: { host: HOST } }, (res) => {
            let body = '';
            res.setEncoding('utf8');
            res.on('data', (chunk: string) => (body += chunk));
            res.on('end', () => resolve({ status: res.statusCode ?? 0, body }));
        });
        req.on('error', reject);
        req.end();
    });
    try {
        const page = await ask('GET');
        assert.equal(page.status, 200);
        assert.ok(page.body.includes('https://www.youtube.com/iframe_api'));
        assert.equal((await ask('POST')).status, 404);
    } finally {
        await new Promise((resolve) => server.close(resolve));
    }
});

// --- The script of the page ----------------------------------------------------------------------

interface PagePort { sent: Record<string, unknown>[]; onmessage: ((event: { data: unknown }) => void) | null; postMessage(message: unknown): void }
interface YouTubeOptions { width: string; height: string; videoId: string; playerVars: Record<string, unknown>; events: Record<string, (event?: { data: number }) => void> }

/** The page in a browser: its script run with a fake window, YouTube and timers */
function playerPage() {
    const service = loadService();
    const html = request(service, 'GET', '/player.html').body;
    const script = /<script nonce="[^"]+">([^]*)<\/script>/.exec(html)![1]!;
    const listeners: ((event: unknown) => void)[] = [];
    const scripts: { src: string; onerror: (() => void) | null }[] = [];
    const timers: { id: number; delay: number; repeat: boolean; callback: () => void }[] = [];
    const parent = {};
    const calls: string[] = [];
    const players: YouTubeOptions[] = [];
    let nextTimer = 1;
    const window: Record<string, unknown> = {
        parent,
        location: { origin: ORIGIN },
        addEventListener: (type: string, listener: (event: unknown) => void) => {
            if (type === 'message') listeners.push(listener);
        },
        YT: {
            Player: class {
                constructor(element: string, options: YouTubeOptions) {
                    assert.equal(element, 'player');
                    players.push(options);
                }
                playVideo(): void { calls.push('playVideo'); }
                pauseVideo(): void { calls.push('pauseVideo'); }
                stopVideo(): void { calls.push('stopVideo'); }
                mute(): void { calls.push('mute'); }
                unMute(): void { calls.push('unMute'); }
                seekTo(seconds: number, allowSeekAhead: boolean): void { calls.push(`seekTo ${seconds} ${allowSeekAhead}`); }
                setVolume(volume: number): void { calls.push('setVolume ' + volume); }
                destroy(): void { calls.push('destroy'); }
                getCurrentTime(): number { return 3; }
                getDuration(): number { return 90; }
                getPlayerState(): number { return 1; }
                getVolume(): number { return 70; }
                isMuted(): boolean { return false; }
            }
        }
    };
    const document = {
        createElement: (name: string) => {
            assert.equal(name, 'script');
            return { src: '', onerror: null };
        },
        head: { appendChild: (element: { src: string; onerror: (() => void) | null }) => void scripts.push(element) }
    };
    const add = (repeat: boolean) => (callback: () => void, delay: number): number => {
        timers.push({ id: nextTimer, delay, repeat, callback });
        return nextTimer++;
    };
    const context = {
        window,
        document,
        setTimeout: add(false),
        setInterval: add(true),
        clearTimeout: (id: number) => {
            const index = timers.findIndex((timer) => timer.id === id);
            if (index !== -1) timers.splice(index, 1);
        }
    };
    vm.runInNewContext(script, context);
    const port = (): PagePort => {
        const created: PagePort = { sent: [], onmessage: null, postMessage: (message) => void created.sent.push(JSON.parse(JSON.stringify(message))) };
        return created;
    };
    return {
        window, scripts, timers, calls, players, parent, port,
        /** A message to the window of the page */
        post(data: unknown, source: unknown = parent, ports: PagePort[] = []): void {
            for (const listener of listeners) listener({ data, source, ports, origin: 'file://' });
        },
        /** The iframe API loaded: its callback */
        apiReady: (): void => (window.onYouTubeIframeAPIReady as () => void)()
    };
}

test('the page takes one init, from its parent, with one port and a video id; it answers hello, then loads the iframe API', () => {
    const page = playerPage();
    const port = page.port();
    page.post({ type: 'init', videoId: 'dQw4w9WgXcQ' }, {}, [port]);
    page.post({ type: 'init', videoId: 'dQw4w9WgXcQ' }, page.parent, []);
    page.post({ type: 'init', videoId: 'dQw4w9WgXcQ' }, page.parent, [port, page.port()]);
    page.post({ type: 'init', videoId: 'x"><script>' }, page.parent, [port]);
    page.post({ type: 'init', videoId: 12345678901 }, page.parent, [port]);
    page.post({ type: 'start', videoId: 'dQw4w9WgXcQ' }, page.parent, [port]);
    page.post(null, page.parent, [port]);
    assert.deepEqual(port.sent, []);
    assert.equal(page.scripts.length, 0);

    page.post({ type: 'init', videoId: 'dQw4w9WgXcQ' }, page.parent, [port]);
    assert.deepEqual(port.sent, [{ type: 'hello' }]);
    assert.deepEqual(page.scripts.map((script) => script.src), ['https://www.youtube.com/iframe_api']);
    // Only once
    const other = page.port();
    page.post({ type: 'init', videoId: 'aaaaaaaaaaa' }, page.parent, [other]);
    assert.deepEqual(other.sent, []);
    assert.equal(page.scripts.length, 1);

    page.apiReady();
    assert.equal(page.players.length, 1);
    const options = page.players[0]!;
    assert.equal(options.videoId, 'dQw4w9WgXcQ');
    assert.deepEqual([options.width, options.height], ['100%', '100%']);
    assert.deepEqual(JSON.parse(JSON.stringify(options.playerVars)), { controls: 0, enablejsapi: 1, modestbranding: 1, rel: 0, fs: 0, playsinline: 1, origin: ORIGIN });
});

test('the page sends the events and the status of its player, takes the commands once ready', () => {
    const page = playerPage();
    const port = page.port();
    page.post({ type: 'init', videoId: 'dQw4w9WgXcQ' }, page.parent, [port]);
    page.apiReady();
    const { events } = page.players[0]!;
    const status = { time: 3, duration: 90, state: 1, volume: 70, muted: false };
    // Before ready: no command
    port.onmessage!({ data: { command: 'playVideo' } });
    assert.deepEqual(page.calls, []);

    events.onReady!();
    // The time limit of the API is cancelled, a status every 500 ms
    assert.deepEqual(page.timers.map(({ delay, repeat }) => [delay, repeat]), [[500, true]]);
    page.timers[0]!.callback();
    events.onStateChange!({ data: 2 });
    events.onError!({ data: 153 });
    assert.deepEqual(port.sent.slice(1), [{ type: 'ready', ...status }, { type: 'status', ...status }, { type: 'state', data: 2, ...status }, { type: 'error', data: 153 }]);

    for (const command of ['playVideo', 'pauseVideo', 'stopVideo', 'mute', 'unMute']) port.onmessage!({ data: { command } });
    port.onmessage!({ data: { command: 'seekTo', value: 42.5 } });
    port.onmessage!({ data: { command: 'setVolume', value: 40 } });
    // Not commands: other methods, missing or wrong values
    for (const data of [{ command: 'destroy' }, { command: 'constructor' }, { command: '__proto__' }, { command: 'toString' }, { command: 'seekTo' },
        { command: 'seekTo', value: '12' }, { command: 'setVolume', value: Infinity }, { command: 'seekTo', value: NaN }, null, 'playVideo']) {
        port.onmessage!({ data });
    }
    assert.deepEqual(page.calls, ['playVideo', 'pauseVideo', 'stopVideo', 'mute', 'unMute', 'seekTo 42.5 true', 'setVolume 40']);
});

test('the page says unavailable when the iframe API does not load: an error, or 10 s', () => {
    {
        const page = playerPage();
        const port = page.port();
        page.post({ type: 'init', videoId: 'dQw4w9WgXcQ' }, page.parent, [port]);
        assert.deepEqual(page.timers.map(({ delay, repeat }) => [delay, repeat]), [[10000, false]]);
        page.timers[0]!.callback();
        assert.deepEqual(port.sent, [{ type: 'hello' }, { type: 'unavailable' }]);
    }
    {
        const page = playerPage();
        const port = page.port();
        page.post({ type: 'init', videoId: 'dQw4w9WgXcQ' }, page.parent, [port]);
        page.scripts[0]!.onerror!();
        assert.deepEqual(port.sent, [{ type: 'hello' }, { type: 'unavailable' }]);
        assert.deepEqual(page.timers, []);
    }
    // Loaded in time: the time limit is cancelled
    const page = playerPage();
    const port = page.port();
    page.post({ type: 'init', videoId: 'dQw4w9WgXcQ' }, page.parent, [port]);
    page.apiReady();
    assert.deepEqual(page.timers, []);
    page.players[0]!.events.onReady!();
    page.scripts[0]!.onerror!();
    assert.deepEqual(port.sent.map((message) => message.type), ['hello', 'ready']);
});

test('without a request for 5 min, the service ends; a launch or a page asked puts it off', () => {
    const timers = new Map<number, { callback: () => void; delay: number }>();
    let next = 1;
    let exits = 0;
    const fakeTimers = {
        setTimeout: (callback: () => void, delay: number): number => {
            timers.set(next, { callback, delay });
            return next++;
        },
        clearTimeout: (id: number) => void timers.delete(id)
    };
    const service = loadService(undefined, { timers: fakeTimers, tizen: { application: { getCurrentApplication: () => ({ exit: () => void exits++ }) } } });
    const ids = (): number[] => [...timers.keys()];
    assert.deepEqual([...timers.values()].map((timer) => timer.delay), [300000]);
    const [first] = ids();
    service.exports.onRequest();
    request(service, 'GET', '/player.html');
    assert.equal(timers.size, 1);
    assert.notEqual(ids()[0], first);
    [...timers.values()][0]!.callback();
    assert.equal(service.servers[0]!.listening, false);
    assert.equal(exits, 1);
    // The process still there: a launch opens the server again
    service.exports.onRequest();
    assert.equal(service.servers[1]!.listening, true);
    assert.equal(timers.size, 1);
    service.exports.onStop();
    assert.equal(timers.size, 0);
});

test('a service that cannot exit logs it, without its server', () => {
    let end = (): void => {};
    const service = loadService(undefined, { timers: { setTimeout: (callback: () => void) => { end = callback; return 1; }, clearTimeout: () => {} } });
    end();
    assert.equal(service.servers[0]!.listening, false);
    assert.equal(service.errors.length, 1);
});

// --- Both ends together ---------------------------------------------------------------------------

test('the adapter and the page speak the same protocol: a trailer from its launch to its error', async () => {
    const adapter = loadAdapter(TIZEN_10, { html: '<div id="player"></div>' });
    const events: unknown[] = [];
    interface Player { playVideo(): void; seekTo(seconds: number): void; setVolume(volume: number): void; mute(): void; getCurrentTime(): number; getDuration(): number; getVolume(): number; getPlayerState(): number }
    const YT = adapter.window.YT as { Player: new (element: string, options: object) => Player };
    const player = new YT.Player('player', { videoId: 'dQw4w9WgXcQ', events: {
        onReady: () => events.push('ready'),
        onStateChange: ({ data }: { data: number }) => events.push(data),
        onError: ({ data }: { data: number }) => events.push('error ' + data)
    } });
    await flush();
    const page = playerPage();
    const frame = adapter.document.querySelector('iframe')!;
    assert.equal(frame.getAttribute('src'), ORIGIN + '/player.html');
    Object.defineProperty(frame, 'contentWindow', { value: {
        postMessage: (message: unknown, origin: string, ports: FakeMessagePort[]) => {
            assert.equal(origin, ORIGIN);
            page.post(message, page.parent, ports as unknown as PagePort[]);
        }
    } });
    frame.dispatchEvent(new FakeEvent('load'));
    await flush();
    page.apiReady();
    const { events: youtube, videoId } = page.players[0]!;
    assert.equal(videoId, 'dQw4w9WgXcQ');
    youtube.onReady!();
    await flush();
    assert.deepEqual([player.getCurrentTime(), player.getDuration(), player.getVolume(), player.getPlayerState()], [3, 90, 70, 1]);

    player.playVideo();
    player.seekTo(42);
    player.setVolume(40);
    player.mute();
    await flush();
    assert.deepEqual(page.calls, ['playVideo', 'seekTo 42 true', 'setVolume 40', 'mute']);

    youtube.onStateChange!({ data: 1 });
    youtube.onError!({ data: 153 });
    await flush();
    assert.deepEqual(events, ['ready', 1, 'error 150']);
});

test('the adapter hears that the page cannot load the iframe API', async () => {
    const adapter = loadAdapter(TIZEN_10, { html: '<div id="player"></div>' });
    const errors: number[] = [];
    const YT = adapter.window.YT as { Player: new (element: string, options: object) => unknown };
    void new YT.Player('player', { videoId: 'dQw4w9WgXcQ', events: { onError: ({ data }: { data: number }) => errors.push(data) } });
    await flush();
    const page = playerPage();
    const frame = adapter.document.querySelector('iframe')!;
    Object.defineProperty(frame, 'contentWindow', { value: { postMessage: (message: unknown, _: string, ports: FakeMessagePort[]) => page.post(message, page.parent, ports as unknown as PagePort[]) } });
    frame.dispatchEvent(new FakeEvent('load'));
    await flush();
    page.scripts[0]!.onerror!();
    await flush();
    assert.deepEqual(errors, [5]);
});
