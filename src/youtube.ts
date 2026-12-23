// YouTube trailers (the youtubePlayer plugin of jellyfin-web, on the iframe API of YouTube).
//
// YouTube refuses its embedded player in a page without an http(s) origin: the app is a file://
// page, its embeds go without a Referer and YouTube answers error 153. A web service of the package
// (service/service.js, the <tizen:service> of config.xml) serves a player page on the loopback, an
// origin YouTube accepts: the plugin gets a bridge instead of YT.Player, which shows that page in
// an iframe and drives it through a MessagePort. A service that does not start, or a page that does
// not answer in time, leaves the plugin with the player of YouTube, as before. The error codes the
// plugin does not know (152, 153...) are said in a message of the adapter, and the plugin gets the
// nearest code it knows instead of its generic error.

// The player page: the port and the path of service/service.js
const YOUTUBE_ORIGIN = 'http://127.0.0.1:8128';
const YOUTUBE_PAGE = YOUTUBE_ORIGIN + '/player.html';
// The name of the service in config.xml: its id is <package id>.<name>
const YOUTUBE_SERVICE = 'youtube';

// Time limits: Tizen confirms the launch of the service; its page loads and answers (each load
// waits YOUTUBE_ATTEMPT_TIMEOUT, then the page is loaded again: the server may listen a little
// after the launch); the player of YouTube in the page is ready
const YOUTUBE_LAUNCH_TIMEOUT = 3000;
const YOUTUBE_CONNECT_TIMEOUT = 6000;
const YOUTUBE_ATTEMPT_TIMEOUT = 1500;
const YOUTUBE_READY_TIMEOUT = 15000;

// A video id of YouTube (the page checks it too)
const YOUTUBE_VIDEO_ID = /^[\w-]{11}$/;

// The error codes the plugin knows; 152 and 153 are refusals of the embedding (153: the page has no
// origin YouTube accepts), the plugin gets its "not allowed in embedded players" (150) for them,
// and its "cannot be played" (5) for any other code it does not know
const YOUTUBE_KNOWN_ERRORS = new Set([2, 5, 100, 101, 150]);
const YOUTUBE_EMBED_ERRORS = new Set([152, 153]);
const YOUTUBE_DENIED = 150;
const YOUTUBE_PLAYBACK_ERROR = 5;

// YT.PlayerState
const YOUTUBE_PLAYING = 1;
const YOUTUBE_PAUSED = 2;
const YOUTUBE_BUFFERING = 3;

// After a seek, the status of the page may still have the position before it: for this long, only a
// position this close to the one sought (in seconds) counts
const YOUTUBE_SEEK_SETTLE = 1500;
const YOUTUBE_SEEK_TOLERANCE = 3;

// A message of the player page: its status comes with each one
interface YouTubePageMessage {
    type?: unknown;
    data?: unknown;
    time?: unknown;
    duration?: unknown;
    state?: unknown;
    volume?: unknown;
    muted?: unknown;
}

// The YT.Player of YouTube, for the fallback
let youtubeFallbackPlayer: YouTubePlayerConstructor | undefined;
// The callback of the plugin (window.onYouTubeIframeAPIReady)
let youtubeReady: (() => void) | undefined;
// The launch of the service in progress, shared by the callback and the player
let youtubeLaunch: Promise<boolean> | undefined;

// The trailer of the plugin, from new YT.Player to its destroy()
let youtubeTrailer: YouTubeBridge | undefined;

function setTrailer(trailer: YouTubeBridge): void {
    youtubeTrailer = trailer;
}

const isTrailerPlaying = (): boolean => [YOUTUBE_PLAYING, YOUTUBE_BUFFERING].includes(youtubeTrailer?.getPlayerState() ?? -1);

const getStartedTrailer = (): YouTubePlayer | undefined => (youtubeTrailer?.started ? youtubeTrailer : undefined);

// Starts the service of the player page (one already running is only asked again): true once Tizen
// confirms it, false on an error or after YOUTUBE_LAUNCH_TIMEOUT
function launchYouTubeService(): Promise<boolean> {
    if (youtubeLaunch) return youtubeLaunch;
    const launch = new Promise<boolean>((resolve) => {
        let settled = false;
        const done = (started: boolean, reason?: unknown): void => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            if (!started) console.warn('[tizen] YouTube player service not started', reason);
            resolve(started);
        };
        const timer = setTimeout(() => done(false, 'no answer in ' + YOUTUBE_LAUNCH_TIMEOUT + ' ms'), YOUTUBE_LAUNCH_TIMEOUT);
        try {
            const id = tizen.application.getCurrentApplication().appInfo.packageId + '.' + YOUTUBE_SERVICE;
            tizen.application.launch(id, () => done(true), (error) => done(false, error));
        } catch (error) {
            done(false, error);
        }
    });
    youtubeLaunch = launch;
    // The next trailer launches it again: the service may have stopped meanwhile
    void launch.then(() => {
        if (youtubeLaunch === launch) youtubeLaunch = undefined;
    });
    return launch;
}

// What the plugin gets as YT.Player: the same methods and events
class YouTubeBridge implements YouTubePlayer {
    readonly #options: YouTubePlayerOptions;
    // The element of the plugin (div#player): the iframe of the page takes its place, then gives it back
    readonly #placeholder: HTMLElement | null;
    #frame: HTMLIFrameElement | null = null;
    #port: MessagePort | null = null;
    // The player of YouTube, after a fallback
    #player: YouTubePlayer | null = null;
    // The same once it is ready: it has no method of its API before
    #fallbackReady: YouTubePlayer | null = null;
    #readyTimer = 0;
    #ready = false;
    #destroyed = false;
    // The last status of the page
    #time = 0;
    #duration = 0;
    #state = -1;
    #volume = 100;
    #muted = false;
    #sought = 0;
    #soughtAt = 0;
    // The background: paused by the user before it, to resume at the return
    #userPaused = false;
    #resume = false;
    /** It played: the plugin only knows its player from then on, and can stop it */
    started = false;

    constructor(element: string | HTMLElement, options: YouTubePlayerOptions = {}) {
        this.#options = options;
        this.#placeholder = typeof element === 'string' ? document.getElementById(element) : element;
        setTrailer(this);
        void this.#connect();
    }

    playVideo(): void {
        if (this.#fallbackReady) this.#fallbackReady.playVideo();
        else this.#send('playVideo');
    }

    pauseVideo(): void {
        if (this.#fallbackReady) this.#fallbackReady.pauseVideo();
        else this.#send('pauseVideo');
    }

    stopVideo(): void {
        if (this.#fallbackReady) this.#fallbackReady.stopVideo();
        else this.#send('stopVideo');
    }

    seekTo(seconds: number, allowSeekAhead?: boolean): void {
        if (this.#fallbackReady) {
            this.#fallbackReady.seekTo(seconds, allowSeekAhead);
            return;
        }
        // At once: the plugin seeks again from it (a key held, or pressed several times)
        this.#time = seconds;
        this.#sought = seconds;
        this.#soughtAt = Date.now();
        this.#send('seekTo', seconds);
    }

    setVolume(volume: number): void {
        if (this.#fallbackReady) {
            this.#fallbackReady.setVolume(volume);
            return;
        }
        this.#volume = volume;
        this.#send('setVolume', volume);
    }

    mute(): void {
        if (this.#fallbackReady) {
            this.#fallbackReady.mute();
            return;
        }
        this.#muted = true;
        this.#send('mute');
    }

    unMute(): void {
        if (this.#fallbackReady) {
            this.#fallbackReady.unMute();
            return;
        }
        this.#muted = false;
        this.#send('unMute');
    }

    getCurrentTime(): number {
        return this.#fallbackReady ? this.#fallbackReady.getCurrentTime() : this.#time;
    }

    getDuration(): number {
        return this.#fallbackReady ? this.#fallbackReady.getDuration() : this.#duration;
    }

    getPlayerState(): number {
        return this.#fallbackReady ? this.#fallbackReady.getPlayerState() : this.#state;
    }

    getVolume(): number {
        return this.#fallbackReady ? this.#fallbackReady.getVolume() : this.#volume;
    }

    isMuted(): boolean {
        return this.#fallbackReady ? this.#fallbackReady.isMuted() : this.#muted;
    }

    setSize(width: number | string, height: number | string): void {
        if (this.#fallbackReady) this.#fallbackReady.setSize(width, height);
        else this.#resize(width, height);
    }

    destroy(): void {
        if (this.#destroyed) return;
        this.#destroyed = true;
        clearTimeout(this.#readyTimer);
        this.#port?.close();
        this.#port = null;
        this.#player?.destroy();
        this.#restore();
        if (youtubeTrailer === this) youtubeTrailer = undefined;
        refreshScreenSaver();
    }

    /** Back while it loads: jellyfin-web has no player to stop yet, the plugin gets an error instead */
    cancel(): void {
        this.destroy();
        this.#options.events?.onError?.({ target: this, data: YOUTUBE_PLAYBACK_ERROR });
    }

    /** The app hidden: paused until the return; one the user paused stays paused */
    hide(): void {
        const state = this.getPlayerState();
        this.#userPaused = state === YOUTUBE_PAUSED;
        this.#resume = false;
        if (isTrailerPlaying()) this.#pauseHidden();
    }

    show(): void {
        if (this.#resume) this.playVideo();
        this.#resume = false;
    }

    #pauseHidden(): void {
        this.#resume = !this.#userPaused;
        this.pauseVideo();
    }

    // The state for the plugin, the screen saver and the background (a trailer that ends its loading,
    // or that Tizen plays, while the app is hidden)
    #stateChanged(state: number): void {
        if (state === YOUTUBE_PLAYING) this.started = true;
        this.#options.events?.onStateChange?.({ target: this, data: state });
        if (this.#destroyed) return;
        if (state === YOUTUBE_PLAYING && document.hidden) this.#pauseHidden();
        refreshScreenSaver();
    }

    // Not the position before a seek that is not done yet
    #isCurrentTime(time: number): boolean {
        return Date.now() - this.#soughtAt >= YOUTUBE_SEEK_SETTLE || Math.abs(time - this.#sought) <= YOUTUBE_SEEK_TOLERANCE;
    }

    // The service, then its page in the iframe; the player of YouTube when either fails
    async #connect(): Promise<void> {
        const videoId = this.#options.videoId ?? '';
        const placeholder = this.#placeholder;
        // No element or a wrong id: the player of YouTube says what is wrong
        if (!placeholder || !YOUTUBE_VIDEO_ID.test(videoId) || !(await launchYouTubeService())) {
            this.#fallback();
            return;
        }
        if (this.#destroyed) return;

        const frame = document.createElement('iframe');
        frame.id = placeholder.id;
        frame.setAttribute('allow', 'autoplay; encrypted-media');
        frame.setAttribute('style', 'border:0;background:#000');
        this.#frame = frame;
        this.#resize(this.#options.width, this.#options.height);
        placeholder.replaceWith(frame);

        const deadline = Date.now() + YOUTUBE_CONNECT_TIMEOUT;
        let port: MessagePort | null = null;
        while (!port && !this.#destroyed && Date.now() < deadline) {
            port = await this.#load(frame, videoId, Math.min(YOUTUBE_ATTEMPT_TIMEOUT, deadline - Date.now()));
        }
        if (this.#destroyed) {
            port?.close();
            return;
        }
        if (!port) {
            console.warn('[tizen] YouTube player page not answering in ' + YOUTUBE_CONNECT_TIMEOUT + ' ms: the player of YouTube instead');
            this.#fallback();
            return;
        }
        debugLog('[tizen] YouTube trailer in the player page of the service');
        this.#port = port;
        port.onmessage = (event) => this.#receive(event.data);
        this.#readyTimer = setTimeout(() => this.#notReady('not ready in ' + YOUTUBE_READY_TIMEOUT + ' ms'), YOUTUBE_READY_TIMEOUT);
    }

    // Loads the page once: its port when it answers the init, null after ms
    #load(frame: HTMLIFrameElement, videoId: string, ms: number): Promise<MessagePort | null> {
        return new Promise((resolve) => {
            const channel = new MessageChannel();
            const done = (port: MessagePort | null): void => {
                clearTimeout(timer);
                frame.removeEventListener('load', onLoad);
                channel.port1.onmessage = null;
                if (!port) channel.port1.close();
                resolve(port);
            };
            // To the origin of the service only: an error page (the server not listening yet) gets nothing
            const onLoad = (): void => frame.contentWindow?.postMessage({ type: 'init', videoId }, YOUTUBE_ORIGIN, [channel.port2]);
            channel.port1.onmessage = (event) => {
                if ((event.data as YouTubePageMessage | null)?.type === 'hello') done(channel.port1);
            };
            const timer = setTimeout(() => done(null), ms);
            frame.addEventListener('load', onLoad, { once: true });
            // Set again, it loads the page again
            frame.setAttribute('src', YOUTUBE_PAGE);
        });
    }

    #receive(data: unknown): void {
        if (this.#destroyed || !data || typeof data !== 'object') return;
        const message = data as YouTubePageMessage;
        if (typeof message.time === 'number' && this.#isCurrentTime(message.time)) this.#time = message.time;
        if (typeof message.duration === 'number') this.#duration = message.duration;
        if (typeof message.state === 'number') this.#state = message.state;
        if (typeof message.volume === 'number') this.#volume = message.volume;
        if (typeof message.muted === 'boolean') this.#muted = message.muted;

        const { events } = this.#options;
        if (message.type === 'ready' && !this.#ready) {
            this.#ready = true;
            clearTimeout(this.#readyTimer);
            events?.onReady?.({ target: this });
        } else if (message.type === 'state' && typeof message.data === 'number') {
            this.#stateChanged(message.data);
        } else if (message.type === 'error') {
            this.#error(message.data);
        } else if (message.type === 'unavailable' && !this.#ready) {
            // The iframe API did not load in the page
            this.#notReady('the page cannot load the iframe API');
        }
    }

    // The page answered but its player is not ready: the player of YouTube instead
    #notReady(reason: string): void {
        clearTimeout(this.#readyTimer);
        console.warn('[tizen] YouTube player page: ' + reason + ': the player of YouTube instead');
        this.#port?.close();
        this.#port = null;
        this.#fallback();
    }

    // The player of YouTube, as without the service, its events as the ones of the bridge
    #fallback(): void {
        if (this.#destroyed) return;
        this.#restore();
        this.#state = -1;
        const { events } = this.#options;
        try {
            if (!youtubeFallbackPlayer || !this.#placeholder) throw new Error('no player of YouTube or no element');
            const Player = youtubeFallbackPlayer;
            this.#player = new Player(this.#placeholder, {
                ...this.#options,
                events: {
                    onReady: () => {
                        this.#fallbackReady = this.#player;
                        events?.onReady?.({ target: this });
                    },
                    onStateChange: (event) => this.#stateChanged(event.data ?? -1),
                    onError: (event) => this.#error(event.data)
                }
            });
        } catch (error) {
            console.error('[tizen] YouTube player failed', error);
            this.#error(YOUTUBE_PLAYBACK_ERROR);
        }
    }

    // An error of YouTube: a code the plugin does not know is said here, the plugin gets the nearest one
    #error(data: unknown): void {
        let code = Number(data);
        if (!YOUTUBE_KNOWN_ERRORS.has(code)) {
            console.warn('[tizen] YouTube error ' + String(data));
            const embed = YOUTUBE_EMBED_ERRORS.has(code);
            showToast(embed ? texts().youtube.refused(code) : texts().youtube.failed(String(data)));
            code = YOUTUBE_PLAYBACK_ERROR;
            if (embed) code = YOUTUBE_DENIED;
        }
        // Never started: the plugin gives up its player without its destroy()
        if (!this.started) this.destroy();
        this.#options.events?.onError?.({ target: this, data: code });
    }

    #send(command: string, value?: number): void {
        this.#port?.postMessage(value === undefined ? { command } : { command, value });
    }

    #resize(width: number | string | undefined, height: number | string | undefined): void {
        if (width !== undefined) this.#frame?.setAttribute('width', String(width));
        if (height !== undefined) this.#frame?.setAttribute('height', String(height));
    }

    // The element of the plugin back in place of the iframe
    #restore(): void {
        if (this.#frame && this.#placeholder) this.#frame.replaceWith(this.#placeholder);
        this.#frame = null;
    }
}

// What the iframe API of YouTube calls once loaded, and the plugin itself when it is already
// there: YT.Player becomes the bridge, then the callback of the plugin runs (new YT.Player)
function onYouTubeReady(this: unknown): void {
    const api = window.YT;
    if (api && typeof api.Player === 'function' && api.Player !== YouTubeBridge) {
        youtubeFallbackPlayer = api.Player;
        api.Player = YouTubeBridge;
    }
    youtubeReady?.call(this);
}

// Back while a trailer loads: jellyfin-web would leave the page and the trailer start all the same
function onTrailerKeyDown(e: KeyboardEvent): void {
    if (!e.isTrusted || e.keyCode !== KEY_BACK || !youtubeTrailer || youtubeTrailer.started || isDialogOpen()) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    debugLog('[tizen] YouTube trailer given up: Back');
    youtubeTrailer.cancel();
}

function onTrailerVisibilityChange(): void {
    if (document.hidden) youtubeTrailer?.hide();
    else youtubeTrailer?.show();
}

function installYouTube(): void {
    window.addEventListener('keydown', onTrailerKeyDown, true);
    document.addEventListener('visibilitychange', onTrailerVisibilityChange);
    Object.defineProperty(window, 'onYouTubeIframeAPIReady', {
        configurable: true,
        enumerable: true,
        get: () => youtubeReady && onYouTubeReady,
        set: (callback: unknown) => {
            youtubeReady = typeof callback === 'function' ? callback as () => void : undefined;
            // Set at each trailer, before the iframe API loads: the service starts meanwhile
            if (youtubeReady) void launchYouTubeService();
        }
    });
}
