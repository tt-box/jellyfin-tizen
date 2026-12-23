/**
 * YouTube trailers (src/youtube.ts): the youtubePlayer plugin of jellyfin-web gets a bridge as
 * YT.Player, which shows the player page of the web service (service/service.js) in an iframe and
 * drives it through a MessagePort; a playback error when the service or its page fails in time; the
 * error codes the plugin does not know said in a message of the adapter.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { YOUTUBE_PLAYER_METHODS } from '../fixtures/jellyfin-web-contract.ts';
import { type Adapter, type DomElement, FakeEvent, type FakeMessagePort, flush, loadAdapter, logged, type Page, plain, TIZEN_10 } from '../helpers/adapter.ts';

const ORIGIN = 'http://127.0.0.1:8128';
const PAGE = ORIGIN + '/player.html';
const SERVICE = 'AprZAARz4r.youtube';
const VIDEO = 'dQw4w9WgXcQ';
// The container of the plugin, with the element it gives to YT.Player
const CONTAINER = '<div class="youtubePlayerContainer"><div id="player"></div></div>';

interface PlayerEvent { target: Bridge; data?: number }
interface PlayerOptions {
    width?: number;
    height?: number;
    videoId?: string;
    events?: { onReady?(event: PlayerEvent): void; onStateChange?(event: PlayerEvent): void; onError?(event: PlayerEvent): void };
    playerVars?: Record<string, unknown>;
}

/** The YT.Player methods the plugin calls */
interface Bridge {
    playVideo(): void;
    pauseVideo(): void;
    stopVideo(): void;
    seekTo(seconds: number, allowSeekAhead?: boolean): void;
    getCurrentTime(): number;
    getDuration(): number;
    getPlayerState(): number;
    setVolume(volume: number): void;
    getVolume(): number;
    mute(): void;
    unMute(): void;
    isMuted(): boolean;
    setSize(width: number, height: number): void;
    destroy(): void;
}

interface Trailer {
    adapter: Adapter;
    player: Bridge;
    /** The events the plugin got */
    ready: number;
    states: number[];
    errors: number[];
}

/** A trailer as the plugin plays it, the iframe API already loaded: its callback, then new YT.Player */
function trailer(page: Page = {}, { videoId = VIDEO, html = CONTAINER } = {}): Trailer {
    const adapter = loadAdapter(TIZEN_10, { html, ...page });
    const result = { adapter, ready: 0, states: [] as number[], errors: [] as number[] } as Trailer;
    adapter.window.onYouTubeIframeAPIReady = (): void => {
        const YT = adapter.window.YT as { Player: new (element: string, options: PlayerOptions) => Bridge };
        result.player = new YT.Player('player', {
            height: 720,
            width: 1280,
            videoId,
            events: {
                onReady: (event) => {
                    result.ready++;
                    event.target.playVideo();
                },
                onStateChange: (event) => void result.states.push(event.data!),
                onError: (event) => void result.errors.push(event.data!)
            },
            playerVars: { controls: 0, enablejsapi: 1 }
        });
    };
    (adapter.window.onYouTubeIframeAPIReady as () => void)();
    return result;
}

/** The player page of the service in the iframe, played by the test */
interface ServicePage {
    frame: DomElement;
    inits: { message: unknown; origin: string }[];
    port: FakeMessagePort | null;
    commands: unknown[];
    /** The page loaded: the init of the app comes */
    load(): void;
    send(message: unknown): void;
}

/** The iframe of the page, once the service started; answering: it gets the init (to its origin only) */
function servicePage(adapter: Adapter, answering = true): ServicePage {
    const frame = adapter.document.querySelector('iframe')!;
    assert.ok(frame, 'no iframe');
    const page: ServicePage = {
        frame,
        inits: [],
        port: null,
        commands: [],
        load: () => void frame.dispatchEvent(new FakeEvent('load')),
        send: (message) => page.port!.postMessage(message)
    };
    Object.defineProperty(frame, 'contentWindow', {
        configurable: true,
        value: {
            postMessage(message: unknown, origin: string, transfer: FakeMessagePort[]): void {
                page.inits.push({ message: plain(message), origin });
                if (!answering || origin !== ORIGIN) return;
                page.port = transfer[0]!;
                page.port.onmessage = (event) => void page.commands.push(event.data);
            }
        }
    });
    return page;
}

/** A trailer in the page of the service: launched, loaded, answered hello, its player ready */
async function inPage(page: Page = {}): Promise<Trailer & { page: ServicePage }> {
    const played = trailer(page);
    await flush();
    const service = servicePage(played.adapter);
    service.load();
    service.send({ type: 'hello' });
    await flush();
    service.send({ type: 'ready', time: 0, duration: 120, state: -1, volume: 100, muted: false });
    await flush();
    return { ...played, page: service };
}

/** The messages of the adapter on the page */
const toasts = (adapter: Adapter): string[] => [...adapter.document.querySelectorAll('.tizenToast')].map((toast) => toast.textContent?.replace(/^[^]*}/, '') ?? '');

test('the bridge has every method of YT.Player the plugin calls (test/fixtures/jellyfin-web-contract.ts)', () => {
    const { player } = trailer();
    for (const name of YOUTUBE_PLAYER_METHODS) assert.equal(typeof player[name], 'function', name);
});

test('the plugin gets the bridge: the service launched once, its page in place of the element, the init to its origin only', async () => {
    const { adapter } = trailer();
    await flush();
    assert.deepEqual(adapter.calls.launches, [SERVICE]);
    assert.equal(adapter.document.querySelector('div#player'), null);
    const frame = adapter.document.querySelector('.youtubePlayerContainer > iframe#player')!;
    assert.equal(frame.getAttribute('src'), PAGE);
    assert.equal(frame.getAttribute('width'), '1280');
    assert.equal(frame.getAttribute('height'), '720');
    assert.equal(frame.getAttribute('allow'), 'autoplay; encrypted-media');

    const page = servicePage(adapter);
    page.load();
    assert.deepEqual(page.inits, [{ message: { type: 'init', videoId: VIDEO }, origin: ORIGIN }]);
    page.send({ type: 'hello' });
    await flush();
    assert.equal(logged(adapter, 'warn').length, 0);
});

test('the events of the page are the ones of YT.Player, its status the getters, the calls its commands', async () => {
    const played = trailer();
    await flush();
    const page = servicePage(played.adapter);
    page.load();
    page.send({ type: 'hello' });
    await flush();
    const { player } = played;
    // Before any status: the values of a player not started
    assert.deepEqual([player.getCurrentTime(), player.getDuration(), player.getPlayerState(), player.getVolume(), player.isMuted()], [0, 0, -1, 100, false]);

    page.send({ type: 'ready', time: 0, duration: 120, state: -1, volume: 80, muted: false });
    await flush();
    assert.equal(played.ready, 1);
    assert.deepEqual(page.commands, [{ command: 'playVideo' }]);
    page.send({ type: 'state', data: 1, time: 0.5, duration: 120, state: 1, volume: 80, muted: false });
    page.send({ type: 'status', time: 12.5, duration: 121, state: 2, volume: 60, muted: true });
    // Not a status: ignored
    page.send({ type: 'status', time: '13', duration: null, state: 'x', volume: undefined, muted: 1 });
    page.send(null);
    page.send('ready');
    await flush();
    assert.deepEqual(played.states, [1]);
    assert.equal(played.ready, 1);
    assert.deepEqual([player.getCurrentTime(), player.getDuration(), player.getPlayerState(), player.getVolume(), player.isMuted()], [12.5, 121, 2, 60, true]);

    page.commands.length = 0;
    player.pauseVideo();
    player.stopVideo();
    player.seekTo(42.5, true);
    player.setVolume(40);
    player.unMute();
    assert.deepEqual([player.getVolume(), player.isMuted()], [40, false]);
    player.mute();
    assert.equal(player.isMuted(), true);
    player.setSize(640, 360);
    await flush();
    assert.deepEqual(page.commands, [{ command: 'pauseVideo' }, { command: 'stopVideo' }, { command: 'seekTo', value: 42.5 }, { command: 'setVolume', value: 40 },
        { command: 'unMute' }, { command: 'mute' }]);
    assert.equal(page.frame.getAttribute('width'), '640');
    assert.equal(page.frame.getAttribute('height'), '360');
    // A state that is not a number, a second ready: nothing
    page.send({ type: 'state', data: 'playing' });
    page.send({ type: 'ready' });
    await flush();
    assert.deepEqual(played.states, [1]);
    assert.equal(played.ready, 1);
});

test('destroy closes the port and gives the element back to the plugin, once', async () => {
    const { adapter, player, page } = await inPage();
    player.destroy();
    player.destroy();
    assert.equal(adapter.document.querySelector('iframe'), null);
    assert.ok(adapter.document.querySelector('.youtubePlayerContainer > div#player'));
    page.commands.length = 0;
    player.playVideo();
    page.send({ type: 'state', data: 0 });
    await flush();
    assert.deepEqual(page.commands, []);
    // The ready time limit is cancelled
    await adapter.advance(20000);
    assert.equal(adapter.document.querySelector('iframe'), null);
});

test('a load without an answer (an error page) is followed by another one, with a new port', async () => {
    const played = trailer();
    const { adapter } = played;
    await flush();
    const page = servicePage(adapter);
    page.load();
    const first = page.port!;
    await adapter.advance(1500);
    page.load();
    assert.notEqual(page.port, first);
    // The port of the first load is closed: its late hello is not an answer
    first.postMessage({ type: 'hello' });
    await flush();
    first.postMessage({ type: 'ready' });
    await flush();
    assert.equal(played.ready, 0);
    page.send({ type: 'hello' });
    await flush();
    page.send({ type: 'ready' });
    await flush();
    assert.equal(played.ready, 1);
    assert.deepEqual(page.commands, [{ command: 'playVideo' }]);
});

test('errors: 152 and 153 said by the adapter (the plugin gets 150), another unknown code too (5), the known ones as they are', async () => {
    const { adapter, page, errors } = await inState(PLAYING);
    for (const code of [2, 5, 100, 101, 150]) page.send({ type: 'error', data: code });
    await flush();
    assert.deepEqual(errors, [2, 5, 100, 101, 150]);
    // It played: the plugin says nothing more
    assert.deepEqual(toasts(adapter).at(-1), 'YouTube cannot play this trailer (error 150).');
    await adapter.advance(10_000);
    assert.deepEqual(toasts(adapter), []);
    // Before: the plugin says the ones it knows
    const loading = await inPage();
    loading.page.send({ type: 'error', data: 150 });
    await flush();
    assert.deepEqual(loading.errors, [150]);
    assert.deepEqual(toasts(loading.adapter), []);

    page.send({ type: 'error', data: 153 });
    page.send({ type: 'error', data: 152 });
    page.send({ type: 'error', data: 999 });
    await flush();
    assert.deepEqual(errors.slice(5), [150, 150, 5]);
    assert.deepEqual(toasts(adapter), [
        'YouTube does not let the app play this trailer (error 153).',
        'YouTube does not let the app play this trailer (error 152).',
        'YouTube cannot play this trailer (error 999).'
    ]);
    assert.deepEqual(logged(adapter, 'warn').slice(5), ['[tizen] YouTube error 153', '[tizen] YouTube error 152', '[tizen] YouTube error 999']);
});

test('an error of the page before it is ready cancels its time limit', async () => {
    const played = trailer();
    await flush();
    const page = servicePage(played.adapter);
    page.load();
    page.send({ type: 'hello' });
    await flush();
    page.send({ type: 'error', data: 101 });
    await played.adapter.advance(20000);
    assert.deepEqual(played.errors, [101]);
});

test('destroyed while the service starts or the page loads: nothing more', async () => {
    {
        const { adapter, player } = trailer({ service: 'never' });
        player.destroy();
        await adapter.advance(10000);
        assert.equal(adapter.document.querySelector('iframe'), null);
    }
    {
        const { adapter, player } = trailer();
        player.destroy();
        await flush();
        assert.equal(adapter.document.querySelector('iframe'), null);
    }
    {
        const { adapter, player } = trailer();
        await flush();
        const page = servicePage(adapter, false);
        page.load();
        player.destroy();
        await adapter.advance(10000);
        assert.equal(adapter.document.querySelector('iframe'), null);
        assert.ok(adapter.document.querySelector('div#player'));
    }
    // Destroyed while the page answers: its port is closed
    const { adapter, player } = trailer();
    await flush();
    const page = servicePage(adapter);
    page.load();
    page.send({ type: 'hello' });
    player.destroy();
    await flush();
    page.send({ type: 'ready' });
    await adapter.advance(20000);
    assert.deepEqual(page.commands, []);
});

// --- Seeks, background, screen saver, Back and voice ---------------------------------------------

const PLAYING = { type: 'state', data: 1, time: 10, duration: 120, state: 1 };
const PAUSED = { type: 'state', data: 2, time: 10, duration: 120, state: 2 };
const commands = (page: ServicePage): unknown[] => page.commands.splice(0).map((command) => (command as { command: string }).command);

async function inState(state: object, page: Page = {}): Promise<Trailer & { page: ServicePage }> {
    const played = await inPage(page);
    played.page.send(state);
    await flush();
    played.page.commands.length = 0;
    return played;
}

test('a seek gives its position at once, a status from before it does not take it back', async () => {
    const { adapter, player, page } = await inState(PAUSED);
    for (let i = 0; i < 4; i++) player.seekTo(player.getCurrentTime() + 10, true);
    assert.equal(player.getCurrentTime(), 50);
    page.send({ type: 'status', time: 10, state: 2 });
    await flush();
    assert.equal(player.getCurrentTime(), 50);
    page.send({ type: 'status', time: 52, state: 2 });
    await flush();
    assert.equal(player.getCurrentTime(), 52);
    // Settled: the page is right (a seek it did not do)
    await adapter.advance(1500);
    page.send({ type: 'status', time: 10, state: 2 });
    await flush();
    assert.equal(player.getCurrentTime(), 10);
});

test('the app hidden: the trailer is paused, and played again at the return only when it played', async () => {
    const { adapter, page } = await inState(PLAYING);
    adapter.setHidden(true);
    await flush();
    assert.deepEqual(commands(page), ['pauseVideo']);
    adapter.setHidden(false);
    await flush();
    assert.deepEqual(commands(page), ['playVideo']);
    adapter.setHidden(true);
    page.send(PAUSED);
    await flush();
    adapter.setHidden(false);
    page.send(PAUSED);
    await flush();
    commands(page);
    // Paused by the user: Tizen plays it before the return
    adapter.setHidden(true);
    page.send(PLAYING);
    await flush();
    assert.deepEqual(commands(page), ['pauseVideo']);
    adapter.setHidden(false);
    await flush();
    assert.deepEqual(commands(page), []);
});

test('a trailer that ends its loading while the app is hidden waits for the return', async () => {
    const { adapter, page } = await inPage();
    adapter.setHidden(true);
    await flush();
    commands(page);
    page.send(PLAYING);
    await flush();
    assert.deepEqual(commands(page), ['pauseVideo']);
    adapter.setHidden(false);
    await flush();
    assert.deepEqual(commands(page), ['playVideo']);
});

test('the screen saver is off while the trailer plays or buffers, on when it is paused or closed', async () => {
    const { adapter, page, player } = await inState(PLAYING);
    assert.deepEqual(adapter.calls.screenSaver, [0]);
    page.send({ type: 'state', data: 3, state: 3 });
    await flush();
    assert.deepEqual(adapter.calls.screenSaver, [0]);
    page.send(PAUSED);
    await flush();
    assert.deepEqual(adapter.calls.screenSaver, [0, 1]);
    page.send(PLAYING);
    await flush();
    player.destroy();
    await flush();
    assert.deepEqual(adapter.calls.screenSaver, [0, 1, 0, 1]);
});

test('Back while the trailer loads gives it up: the plugin gets an error, the page does not get the key', async () => {
    const played = await inPage();
    const { adapter, page } = played;
    assert.ok(adapter.press(10009).defaultPrevented);
    assert.deepEqual(played.errors, [5]);
    assert.equal(adapter.document.querySelector('iframe'), null);
    page.send(PLAYING);
    await flush();
    assert.deepEqual(played.states, []);
    // The next Back, and the one of a trailer that plays: for jellyfin-web, which can stop it
    assert.ok(!adapter.press(10009).defaultPrevented);
    const playing = await inState(PLAYING);
    assert.ok(!playing.adapter.press(10009).defaultPrevented);
    assert.ok(playing.adapter.document.querySelector('iframe'));
});

test('the other keys while the trailer loads do not reach the page below, nor the player of the TV once it plays', async () => {
    const { adapter, page } = await inPage({ html: CONTAINER + '<button class="card" id="play"></button>' });
    for (const key of [13, 37, 415, 427, 403]) assert.ok(adapter.press(key).defaultPrevented, String(key));
    assert.deepEqual(adapter.calls.keydowns, []);
    page.send(PLAYING);
    await flush();
    assert.ok(!adapter.press(13).defaultPrevented);
    // Played with the app on the screen: not paused
    assert.deepEqual(commands(page), ['playVideo']);
});

test('another video that plays while the trailer loads: the trailer is dropped, without an error for the video', async () => {
    const played = await inPage({ medias: 1, hash: '#/details' });
    const { adapter } = played;
    const [media] = adapter.medias;
    // The theme video of the page
    media!.fire('timeupdate');
    assert.ok(adapter.document.querySelector('iframe'));
    adapter.location.hash = '#/video';
    media!.fire('timeupdate');
    assert.equal(adapter.document.querySelector('.youtubePlayerContainer'), null);
    await adapter.advance(60_000);
    assert.deepEqual([played.errors, toasts(adapter)], [[], []]);

    const playing = await inState(PLAYING, { medias: 1, hash: '#/video' });
    playing.adapter.medias[0]!.fire('timeupdate');
    assert.ok(playing.adapter.document.querySelector('iframe'));
});

test('a trailer ready that does not play in 30 s is given up, the time in the background not counted', async () => {
    const played = await inPage();
    await played.adapter.advance(29_999);
    assert.deepEqual(played.errors, []);
    await played.adapter.advance(1);
    assert.deepEqual(played.errors, [5]);
    assert.deepEqual(toasts(played.adapter), [UNAVAILABLE]);

    const hidden = await inPage();
    hidden.adapter.setHidden(true);
    await hidden.adapter.advance(50_000);
    hidden.adapter.setHidden(false);
    assert.deepEqual(hidden.errors, []);
    await hidden.adapter.advance(10_000);
    assert.deepEqual(hidden.errors, [5]);

    const playing = await inState(PLAYING);
    await playing.adapter.advance(60_000);
    assert.deepEqual(playing.errors, []);
});

test('voice control drives a trailer that plays: its keys, its position', async () => {
    const { adapter, player, page } = await inState(PLAYING, { voice: true, hash: '#/video' });
    const keys = (): string[] => adapter.calls.keydowns.filter((key) => !key.trusted).map((key) => key.code);
    assert.equal(adapter.voice('onupdatestate'), 'Player');
    assert.equal(adapter.voice('onpause'), true);
    assert.deepEqual(keys(), ['Pause']);
    assert.equal(adapter.voice('onskipforward', 30), true);
    assert.equal(player.getCurrentTime(), 40);
    assert.equal(adapter.voice('onskipbackward', 50), true);
    assert.equal(player.getCurrentTime(), 0);
    assert.equal(adapter.voice('onsetplayposition', 500), true);
    assert.equal(player.getCurrentTime(), 120);
    page.send(PAUSED);
    await flush();
    assert.equal(adapter.voice('onrestart'), true);
    assert.equal(player.getCurrentTime(), 0);
    assert.deepEqual(keys(), ['Pause', 'MediaPlay']);

    // Not started, or closed
    const loading = await inPage({ voice: true, hash: '#/video' });
    assert.equal(loading.adapter.voice('onupdatestate'), 'None');
    player.destroy();
    assert.equal(adapter.voice('onpause'), false);
});

test('the ports are closed: of a load without an answer, and of a trailer left', async () => {
    const { adapter, player } = trailer();
    await flush();
    const page = servicePage(adapter);
    page.load();
    const first = page.port!;
    await adapter.advance(1500);
    page.load();
    const second = page.port!;
    page.send({ type: 'hello' });
    await flush();
    player.destroy();
    assert.deepEqual([first.otherClosed, second.otherClosed], [true, true]);
});

test('a trailer refused before it starts is over: Back is for jellyfin-web, the screen saver may start', async () => {
    const played = await inPage();
    const { adapter, page } = played;
    page.send({ type: 'state', data: 3, state: 3 });
    await flush();
    page.send({ type: 'error', data: 153 });
    await flush();
    assert.deepEqual(played.errors, [150]);
    assert.equal(adapter.document.querySelector('iframe'), null);
    assert.deepEqual(adapter.calls.screenSaver, [0, 1]);
    assert.ok(!adapter.press(10009).defaultPrevented);
    // One that played is still the one of the plugin
    const playing = await inState(PLAYING);
    playing.page.send({ type: 'error', data: 5 });
    await flush();
    assert.ok(playing.adapter.document.querySelector('iframe'));
});

test('window.YT is there before the plugin looks for it: the script of YouTube is not loaded in the app', () => {
    const { YT } = loadAdapter(TIZEN_10).window as { YT: { Player: unknown; PlayerState: object } };
    assert.equal(typeof YT.Player, 'function');
    assert.deepEqual(plain(YT.PlayerState), { ENDED: 0, PLAYING: 1, PAUSED: 2, BUFFERING: 3 });
});

const UNAVAILABLE = 'The player of the YouTube trailers did not start.';

/** The plugin got a playback error once, its element back, and the user a message */
function assertGivenUp({ adapter, errors, ready }: Trailer, reason: RegExp): void {
    assert.deepEqual(errors, [5]);
    assert.equal(ready, 0);
    assert.deepEqual(toasts(adapter), [UNAVAILABLE]);
    assert.equal(adapter.document.querySelector('iframe'), null);
    assert.equal(logged(adapter, 'warn').filter((message) => reason.test(message)).length, 1);
    // Not a trailer any more: Back is for jellyfin-web
    assert.ok(!adapter.press(10009).defaultPrevented);
}

test('a page that does not answer is loaded again every 1.5 s, a playback error after 6 s', async () => {
    const played = trailer();
    const { adapter } = played;
    await flush();
    const page = servicePage(adapter, false);
    const frame = page.frame as DomElement & { setAttribute(name: string, value: string): void };
    let loads = 1;
    const setAttribute = frame.setAttribute.bind(frame);
    frame.setAttribute = (name: string, value: string): void => {
        if (name === 'src') loads++;
        setAttribute(name, value);
    };
    page.load();
    await adapter.advance(1499);
    assert.equal(loads, 1);
    await adapter.advance(1);
    assert.equal(loads, 2);
    page.load();
    await adapter.advance(4499);
    assert.equal(loads, 4);
    assert.deepEqual(played.errors, []);
    assert.equal(adapter.listenerCount(frame, 'load'), 1);
    await adapter.advance(1);
    assert.equal(loads, 4);
    assert.equal(adapter.listenerCount(frame, 'load'), 0);
    // Each load got its own port
    assert.equal(page.inits.length, 2);
    assertGivenUp(played, /no answer in 6000 ms/);
    assert.ok(adapter.document.querySelector('.youtubePlayerContainer > div#player'));
});

test('a service that fails, throws or does not answer in 3 s: a playback error, the next trailer launches it again', async () => {
    for (const service of ['error', 'throw'] as const) {
        const played = trailer({ service });
        await flush();
        assertGivenUp(played, /the service did not start/);
    }
    const played = trailer({ service: 'never' });
    await played.adapter.advance(2999);
    assert.deepEqual(played.errors, []);
    await played.adapter.advance(1);
    assertGivenUp(played, /the service did not start/);
    assert.deepEqual(played.adapter.calls.launches, [SERVICE]);
    (played.adapter.window.onYouTubeIframeAPIReady as () => void)();
    assert.deepEqual(played.adapter.calls.launches, [SERVICE, SERVICE]);
});

test('the page cannot load the iframe API, or its player is not ready in 15 s: a playback error', async () => {
    for (const late of [false, true]) {
        const played = trailer();
        await flush();
        const page = servicePage(played.adapter);
        page.load();
        page.send({ type: 'hello' });
        await flush();
        if (late) {
            await played.adapter.advance(14999);
            assert.deepEqual(played.errors, []);
            await played.adapter.advance(1);
        } else {
            page.send({ type: 'unavailable' });
            await flush();
        }
        // Its port closed: a late ready is not delivered
        page.send({ type: 'ready' });
        await flush();
        assertGivenUp(played, late ? /not ready in 15000 ms/ : /cannot load the iframe API/);
    }
    // Once ready, unavailable changes nothing
    const { adapter, page, errors } = await inPage();
    page.send({ type: 'unavailable' });
    await adapter.advance(20000);
    assert.deepEqual(errors, []);
});

test('a wrong video id or no element: a playback error at once, without the service', async () => {
    for (const played of [trailer({}, { videoId: 'not-an-id' }), trailer({}, { html: '' })]) {
        await flush();
        assertGivenUp(played, /no element, or not a video id/);
        assert.deepEqual(played.adapter.calls.launches, []);
    }
});

test('the messages of YouTube in French', async () => {
    const played = await inState(PLAYING);
    (played.adapter.document as unknown as { documentElement: DomElement }).documentElement.setAttribute('lang', 'fr');
    played.page.send({ type: 'error', data: 153 });
    played.page.send({ type: 'error', data: 7 });
    await flush();
    assert.deepEqual(played.errors, [150, 5]);
    assert.deepEqual(toasts(played.adapter), [
        "YouTube ne laisse pas l'application lire cette bande-annonce (erreur 153).",
        'YouTube ne peut pas lire cette bande-annonce (erreur 7).'
    ]);
});

test('a trailer asked again while the first one loads: only the second plays, in the element of the plugin', async () => {
    // During the launch of the service, then once the iframe is there
    for (const loading of [false, true]) {
        const first = trailer();
        const { adapter } = first;
        if (loading) await flush();
        (adapter.window.onYouTubeIframeAPIReady as () => void)();
        assert.equal(adapter.document.querySelectorAll('iframe').length, 0);
        await flush();
        assert.equal(adapter.document.querySelectorAll('iframe').length, 1);
        const page = servicePage(adapter);
        page.load();
        page.send({ type: 'hello' });
        await flush();
        page.send({ type: 'ready' });
        page.send(PLAYING);
        await flush();
        // The page answers one player, whose events come once; the first gave no late error
        await adapter.advance(20_000);
        assert.deepEqual([first.ready, first.states, first.errors], [1, [1], []]);
        assert.deepEqual(toasts(adapter), []);
        assert.equal(adapter.calls.screenSaver.at(-1), 0);
        first.player.destroy();
        assert.equal(adapter.document.querySelectorAll('.youtubePlayerContainer > div#player').length, 1);
    }
});
