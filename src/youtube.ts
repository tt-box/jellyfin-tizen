// YouTube trailers (the youtubePlayer plugin of jellyfin-web, on the iframe API of YouTube).
//
// YouTube refuses its embedded player in a page without an http(s) origin: the app is a file://
// page, its embeds go without a Referer and YouTube answers error 153. A web service of the package
// (service/service.js, the <tizen:service> of config.xml) serves a player page on the loopback, an
// origin YouTube accepts. The adapter gives jellyfin-web its own window.YT, whose Player shows that page
// in an iframe and drives it through a MessagePort: the script of YouTube only runs in that page, never
// in the app, where it would have the token of the user and the APIs of the TV. A service that does not
// start, or a page that does not answer in time, is a playback error: the player of YouTube in the page
// of the app would only get error 153. The error codes the plugin does not know (152, 153...) are said in
// a message of the adapter, and the plugin gets the nearest code it knows instead of its generic error.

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
// Once ready, the time to play (a slow network): YouTube may wait for ever without an error
const YOUTUBE_START_TIMEOUT = 30000;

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
const YOUTUBE_ENDED = 0;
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
    return new Promise<boolean>((resolve) => {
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
}

// What the plugin gets as YT.Player: the same methods and events
class YouTubeBridge implements YouTubePlayer {
    readonly #options: YouTubePlayerOptions;
    // The element of the plugin (div#player): the iframe of the page takes its place, then gives it back
    readonly #placeholder: HTMLElement | null;
    #frame: HTMLIFrameElement | null = null;
    #port: MessagePort | null = null;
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
        // One asked again while the first loads: the first ends, and its iframe gives the element back
        youtubeTrailer?.destroy();
        this.#placeholder = typeof element === 'string' ? document.getElementById(element) : element;
        setTrailer(this);
        void this.#connect();
    }

    playVideo(): void {
        this.#send('playVideo');
    }

    pauseVideo(): void {
        this.#send('pauseVideo');
    }

    stopVideo(): void {
        this.#send('stopVideo');
    }

    seekTo(seconds: number): void {
        // At once: the plugin seeks again from it (a key held, or pressed several times)
        this.#time = seconds;
        this.#sought = seconds;
        this.#soughtAt = Date.now();
        this.#send('seekTo', seconds);
    }

    setVolume(volume: number): void {
        this.#volume = volume;
        this.#send('setVolume', volume);
    }

    mute(): void {
        this.#muted = true;
        this.#send('mute');
    }

    unMute(): void {
        this.#muted = false;
        this.#send('unMute');
    }

    getCurrentTime(): number {
        return this.#time;
    }

    getDuration(): number {
        return this.#duration;
    }

    getPlayerState(): number {
        return this.#state;
    }

    getVolume(): number {
        return this.#volume;
    }

    isMuted(): boolean {
        return this.#muted;
    }

    setSize(width: number | string, height: number | string): void {
        this.#resize(width, height);
    }

    destroy(): void {
        if (this.#destroyed) return;
        this.#destroyed = true;
        clearTimeout(this.#readyTimer);
        this.#port?.close();
        this.#port = null;
        this.#restore();
        if (youtubeTrailer === this) youtubeTrailer = undefined;
        refreshScreenSaver();
    }

    /** Given up while it loads (Back): jellyfin-web has no player to stop yet, the plugin gets an error instead */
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
        if (state === YOUTUBE_PLAYING) {
            this.started = true;
            clearTimeout(this.#readyTimer);
        }
        this.#options.events?.onStateChange?.({ target: this, data: state });
        if (this.#destroyed) return;
        if (state === YOUTUBE_PLAYING && document.hidden) this.#pauseHidden();
        refreshScreenSaver();
    }

    // Not the position before a seek that is not done yet
    #isCurrentTime(time: number): boolean {
        return Date.now() - this.#soughtAt >= YOUTUBE_SEEK_SETTLE || Math.abs(time - this.#sought) <= YOUTUBE_SEEK_TOLERANCE;
    }

    // The service, then its page in the iframe
    async #connect(): Promise<void> {
        const videoId = this.#options.videoId ?? '';
        const placeholder = this.#placeholder;
        if (!placeholder || !YOUTUBE_VIDEO_ID.test(videoId)) {
            // Once the plugin has its player
            await Promise.resolve();
            this.#unavailable('no element, or not a video id: ' + videoId);
            return;
        }
        const launched = await launchYouTubeService();
        if (this.#destroyed) return;
        if (!launched) {
            this.#unavailable('the service did not start');
            return;
        }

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
            this.#unavailable('no answer in ' + YOUTUBE_CONNECT_TIMEOUT + ' ms');
            return;
        }
        debugLog('[tizen] YouTube trailer in the player page of the service');
        this.#port = port;
        port.onmessage = (event) => this.#receive(event.data);
        this.#readyTimer = setTimeout(() => this.#unavailable('not ready in ' + YOUTUBE_READY_TIMEOUT + ' ms'), YOUTUBE_READY_TIMEOUT);
    }

    // Hidden, the trailer is paused: its time starts again at the return
    #waitForStart(): void {
        this.#readyTimer = setTimeout(() => {
            if (document.hidden) this.#waitForStart();
            else this.#unavailable('not playing in ' + YOUTUBE_START_TIMEOUT + ' ms');
        }, YOUTUBE_START_TIMEOUT);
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
            this.#waitForStart();
            events?.onReady?.({ target: this });
        } else if (message.type === 'state' && typeof message.data === 'number') {
            this.#stateChanged(message.data);
        } else if (message.type === 'error') {
            this.#error(message.data);
        } else if (message.type === 'unavailable' && !this.#ready) {
            // The iframe API did not load in the page
            this.#unavailable('the page cannot load the iframe API');
        }
    }

    // No player page: a playback error for the plugin, with a message of the adapter
    #unavailable(reason: string): void {
        if (this.#destroyed) return;
        console.warn('[tizen] YouTube player page: ' + reason);
        showToast(texts().youtube.unavailable);
        this.cancel();
    }

    // An error of YouTube: a code the plugin does not know is said here, the plugin gets the nearest one.
    // Any code once it played: the plugin shows nothing more then
    #error(data: unknown): void {
        let code = Number(data);
        const known = YOUTUBE_KNOWN_ERRORS.has(code);
        if (!known || this.started) {
            console.warn('[tizen] YouTube error ' + String(data));
            const embed = YOUTUBE_EMBED_ERRORS.has(code);
            showToast(embed ? texts().youtube.refused(code) : texts().youtube.failed(String(data)));
            if (!known) code = YOUTUBE_PLAYBACK_ERROR;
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

// The keys while a trailer loads, over the page: the page below would get them, and could play a movie
// beside it. Back gives it up: jellyfin-web would leave the page and the trailer start all the same
function onTrailerKeyDown(e: KeyboardEvent): void {
    if (!e.isTrusted || !youtubeTrailer || youtubeTrailer.started || isDialogOpen()) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (e.keyCode !== KEY_BACK) return;
    debugLog('[tizen] YouTube trailer given up: Back');
    youtubeTrailer.cancel();
}

// Another video plays while the trailer loads (asked from a phone): jellyfin-web does not know the trailer
// yet, and would leave both playing. Without an error for the plugin, which would end the video
function onVideoTime(e: Event): void {
    if (!youtubeTrailer || youtubeTrailer.started || !(e.target instanceof HTMLVideoElement) || !isVideoPage()) return;
    debugLog('[tizen] YouTube trailer given up: another video plays');
    youtubeTrailer.destroy();
    document.querySelector('.youtubePlayerContainer')?.remove();
}

function onTrailerVisibilityChange(): void {
    if (document.hidden) youtubeTrailer?.hide();
    else youtubeTrailer?.show();
}

function installYouTube(): void {
    window.addEventListener('keydown', onTrailerKeyDown, true);
    document.addEventListener('visibilitychange', onTrailerVisibilityChange);
    document.addEventListener('timeupdate', onVideoTime, true);
    // Before the plugin looks for it: it loads the script of YouTube only when there is none
    window.YT = {
        Player: YouTubeBridge,
        PlayerState: { ENDED: YOUTUBE_ENDED, PLAYING: YOUTUBE_PLAYING, PAUSED: YOUTUBE_PAUSED, BUFFERING: YOUTUBE_BUFFERING }
    };
}
