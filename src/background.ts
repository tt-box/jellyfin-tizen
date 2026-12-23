// Background: pause and resume, restart of the server streams

// Tizen pauses the media itself just before the app is hidden, and plays it again just before
// it is visible: a pause this close to the hide was not the user's
const PLATFORM_PAUSE_WINDOW = 1500;
// The server stops a remux/transcode after a minute without news from the player, and later
// ends the session: the default delay of the restart (restartDelay of the Tizen settings)
function getRestartDelay(): number {
    return Number(readChoice('restartDelay'));
}
// Further than this from the position saved at the hide, the playback did not resume where it was
const RESTART_TOLERANCE = 5;
// HLS stream remuxed or transcoded by the server
const SERVER_STREAM = /\/videos\/[^/]+\/master\.m3u8/i;

// Streams of the current playback, as jellyfin-web last reported them to the server (the
// subtitle index is not in the stream URL when the TV renders the subtitles)
let lastReport: PlaybackReport = {};
// The queue of the player, as last reported (not in each report)
let lastQueue: QueueEntry[] = [];
const trackedClients = new WeakSet<JellyfinApiClient>();
const normalizeId = (id: string): string => id.replaceAll('-', '').toLowerCase();

// The only place that overrides jellyfin-apiclient: if jellyfin-web stops reporting through
// these methods (e.g. through the SDK), only the stream URL and the session are left
function interceptPlaybackReports(api: JellyfinApiClient): void {
    for (const method of ['reportPlaybackStart', 'reportPlaybackProgress'] as const) {
        const report = api[method];
        if (typeof report !== 'function') continue;

        api[method] = function (this: JellyfinApiClient, info: PlaybackReport, ...rest: unknown[]): Promise<unknown> {
            // The volume of the TV (src/volume.ts), not the one of jellyfin-web
            reportTvVolume(info);
            if (info?.ItemId) {
                reportSeen = true;
                if (info.NowPlayingQueue) lastQueue = info.NowPlayingQueue;
                lastReport = {
                    ItemId: normalizeId(info.ItemId),
                    MediaSourceId: info.MediaSourceId,
                    AudioStreamIndex: info.AudioStreamIndex,
                    SubtitleStreamIndex: info.SubtitleStreamIndex,
                    PlaylistItemId: info.PlaylistItemId
                };
            }
            return report.call(this, info, ...rest);
        };
    }
}

function trackPlaybackReports(): void {
    const api = window.ApiClient;
    if (!api || trackedClients.has(api)) return;
    trackedClients.add(api);
    interceptPlaybackReports(api);
}

// Warned once per playback: it has run this long and no report went through ApiClient
const REPORT_WARN_DELAY = 30000;
let reportSeen = false;
let reportWarned = false;
let reportCheck = 0;
// Source of each media at its last 'playing': another one is a new playback
const playingSrc = new WeakMap<HTMLMediaElement, string>();

function checkPlaybackReports(): void {
    if (reportWarned || reportCheck || reportSeen) return;
    reportCheck = setTimeout(() => {
        reportCheck = 0;
        // Paused or stopped meanwhile: the next 'playing' checks again
        if (reportWarned || reportSeen || !isMediaPlaying()) return;
        reportWarned = true;
        console.warn('No playback report captured after 30 s of playback: jellyfin-web may report through the SDK now, a restart after standby uses the server session instead');
    }, REPORT_WARN_DELAY);
}

// End of a playback: the next one is checked (and may be warned) again
function resetPlaybackReports(): void {
    clearTimeout(reportCheck);
    reportCheck = 0;
    reportSeen = false;
    reportWarned = false;
}

function onPlaybackEnd(e: Event): void {
    if (!(e.target instanceof HTMLMediaElement)) return;
    eventPlaying.delete(e.target);
    resetPlaybackReports();
}

function onPlaying(e: Event): void {
    const media = e.target;
    if (media instanceof HTMLMediaElement) {
        const src = playingSrc.get(media);
        if (src !== undefined && src !== media.currentSrc) resetPlaybackReports();
        playingSrc.set(media, media.currentSrc);
        eventPlaying.add(media);
        // The next item, started once the app is hidden: it waits for the return. The source of the
        // hide is played by Tizen just before the return, and left to it
        if (document.hidden && hiddenSrc.get(media) !== media.currentSrc) hideMedia(media, true);
    }
    // window.ApiClient is created by jellyfin-web after this script
    trackPlaybackReports();
    checkPlaybackReports();
}

const sleep = (ms: number): Promise<void> => new Promise((resolve) => { setTimeout(resolve, ms); });

// What came of a restart command: the new source, the player stopped without a new source, or no sign
// of it in the app
type CommandOutcome = 'loaded' | 'stopped' | 'undelivered';

// Waits for the player (this media, or another of its kind) to load another source: not a theme
// song, not a reload of the same source. jellyfin-web stops its player (source removed: 'emptied')
// before it asks the server for the new stream, which may take long to prepare: from then on the
// command is known to be received, and only the wait is longer.
// The time for its delivery starts at the answer of the server, which may come after the command
// itself; a command that fails is not waited for, unless the player stopped for it.
function sendAndWaitForNewSource(media: HTMLMediaElement, src: string, send: () => Promise<unknown>): Promise<CommandOutcome> {
    return new Promise((resolve) => {
        let timer = 0;
        let answered = false;
        let received = false;
        const stop = (): void => {
            clearTimeout(timer);
            document.removeEventListener('loadstart', onLoad, true);
            document.removeEventListener('emptied', onEmptied, true);
        };
        const done = (outcome: CommandOutcome): void => {
            stop();
            received = true;
            resolve(outcome);
        };
        const wait = (outcome: CommandOutcome, ms: number): void => {
            clearTimeout(timer);
            timer = setTimeout(() => done(outcome), ms);
        };
        const onLoad = (e: Event): void => {
            const {target} = e;
            if (!(target instanceof HTMLMediaElement)) return;
            if (target !== media && target.localName !== media.localName) return;
            // Emptied by a reload of Tizen, not by the command
            if (target.currentSrc !== src) {
                done('loaded');
                return;
            }
            received = false;
            clearTimeout(timer);
            if (answered) wait('undelivered', RESTART_CHECK_DELAY);
        };
        const onEmptied = (e: Event): void => {
            if (e.target !== media) return;
            received = true;
            wait('stopped', RESTART_LOAD_DELAY);
        };
        document.addEventListener('loadstart', onLoad, true);
        document.addEventListener('emptied', onEmptied, true);
        const command = send();
        command.then(() => {
            answered = true;
            if (!received) wait('undelivered', RESTART_CHECK_DELAY);
        }, () => {
            answered = true;
            if (received) return;
            stop();
            // Rejected with its error
            resolve(command as Promise<never>);
        });
    });
}

// Back from standby, the network and the jellyfin-web websocket (the server only creates the
// session again then) take a few seconds
const RESTART_ATTEMPTS = 8;
const RESTART_RETRY_DELAY = 2500;
const RESTART_CHECK_DELAY = 8000;
// Once the player stopped for the new playback, the time the server has to prepare its stream
const RESTART_LOAD_DELAY = 60000;

// A request without an answer (a connection dead since the standby) fails after this
const RESTART_REQUEST_TIMEOUT = 10000;

function answerInTime<T>(request: Promise<T>, ms = RESTART_REQUEST_TIMEOUT): Promise<T> {
    return new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('No answer of the server in ' + ms + ' ms')), ms);
        void request.then(resolve, reject).finally(() => clearTimeout(timer));
    });
}

// The items of the queue sent with the restarted one, before and after it: they are in the URL of the
// command, whose length the server limits
const RESTART_QUEUE_BEFORE = 20;
const RESTART_QUEUE_AFTER = 80;

// The queue around the item, and the index of the item in it: the item alone when it is not in the
// last queue reported. Each item once, as jellyfin-web gets them from the server
interface RestartQueue {
    ids: string[];
    index: number;
}

function getRestartQueue(itemId: string, report: PlaybackReport | undefined): RestartQueue {
    const id = normalizeId(itemId);
    const queue = lastQueue.filter((entry) => !!entry.Id && !entry.ServerId)
        .map((entry) => ({ id: normalizeId(entry.Id!), entry: entry.PlaylistItemId }));
    const played = queue.findIndex((item) => item.id === id && item.entry === report?.PlaylistItemId);
    const current = played === -1 ? queue.findIndex((item) => item.id === id) : played;
    if (current === -1) return { ids: [id], index: 0 };
    const before = new Set(queue.slice(Math.max(0, current - RESTART_QUEUE_BEFORE), current).map((item) => item.id));
    before.delete(id);
    const after = queue.slice(current + 1, current + 1 + RESTART_QUEUE_AFTER).map((item) => item.id);
    return { ids: [...new Set([...before, id, ...after])], index: before.size };
}

// The types jellyfin-web adds the parts of (a movie in several files), after each one it plays
const PART_OWNERS = new Set(['Movie', 'Episode']);

// jellyfin-web applies the index to the items the server still has, then adds their parts itself: the
// items gone and the parts it adds are left out. A part played stays, without the item it is a part of.
// The item alone when the server does not tell: never another item in its place
async function checkRestartQueue(api: JellyfinApiClient, queue: RestartQueue, mediaSourceId: string | null | undefined): Promise<RestartQueue> {
    if (queue.ids.length === 1) return queue;
    const current = queue.ids[queue.index]!;
    const alone = { ids: [current], index: 0 };
    try {
        if (!api.getItems || !api.getAdditionalVideoParts || !api.getCurrentUserId) throw new Error('No items in ApiClient');
        const user = api.getCurrentUserId();
        // As jellyfin-web asks them
        const answer = await answerInTime(api.getItems(user, { Ids: queue.ids.join(','), Limit: queue.ids.length, ExcludeLocationTypes: 'Virtual', EnableTotalRecordCount: false, CollapseBoxSetItems: false }));
        const items = answer.Items ?? [];
        const kept = new Set(items.map((item) => normalizeId(item.Id)));
        const owners = items.filter((item) => (item.PartCount ?? 0) > 1 && PART_OWNERS.has(item.Type ?? '')).map((item) => normalizeId(item.Id));
        await Promise.all(owners.map(async (owner) => {
            // The version played has its own parts
            const version = owner === current ? normalizeId(mediaSourceId ?? '') : '';
            const parts = await answerInTime(api.getAdditionalVideoParts!(user, ITEM_ID.test(version) ? version : owner));
            const ids = (parts.Items ?? []).map((part) => normalizeId(part.Id));
            for (const id of ids.includes(current) ? [owner] : ids) kept.delete(id);
        }));
        const ids = queue.ids.filter((id) => kept.has(id));
        return kept.has(current) ? { ids, index: ids.indexOf(current) } : alone;
    } catch (error) {
        console.warn('Cannot check the queue: the item is restarted alone', error);
        return alone;
    }
}

// Streams of the server session, when it still plays this item (or does not say which)
function getSessionState(session: JellyfinSession, itemId: string): PlaybackReport {
    const playing = session.NowPlayingItem?.Id;
    const state = session.PlayState;
    if (!state || (playing && normalizeId(playing) !== normalizeId(itemId))) return {};
    return {
        MediaSourceId: state.MediaSourceId ?? undefined,
        AudioStreamIndex: state.AudioStreamIndex,
        SubtitleStreamIndex: state.SubtitleStreamIndex
    };
}

// A URL of the server: same origin, under its base path (case-insensitive), not a neighbour path
// (/jellyfin2 for /jellyfin) nor the same host on another port
function isFromServer(url: URL, server: string): boolean {
    const base = URL.parse(server);
    if (!base) return false;
    const path = base.pathname.replace(/\/+$/, '').toLowerCase() + '/';
    return url.origin === base.origin && url.pathname.toLowerCase().startsWith(path);
}

// 'hidden': given up until the return, the app is hidden again; 'gone': given up for good, the player
// is closed, stopped or plays something else
type RestartOutcome = 'restarted' | 'hidden' | 'gone';

// Plays the item again from a position, with the same media source and streams, through the
// remote control API of the server (what "Resume" does)
async function restartServerStream(media: HTMLMediaElement, position: number): Promise<RestartOutcome> {
    const src = media.currentSrc;
    const url = new URL(src);
    const itemId = /\/videos\/([^/]+)\/master\.m3u8/i.exec(url.pathname)?.[1];
    if (!itemId) throw new Error('No item in the stream URL');

    // Another server (multi-server): its session is not the one of window.ApiClient
    const server = window.ApiClient?.serverAddress();
    if (server && !isFromServer(url, server)) {
        throw new Error('The stream is not from the current server');
    }

    const reported = lastReport.ItemId === normalizeId(itemId) ? lastReport : undefined;
    let queue: RestartQueue | undefined;
    // Live TV: a new tune of the channel, its media source is gone
    // (a NaN duration is only not known yet)
    const live = url.searchParams.has('LiveStreamId') || media.duration === Infinity;

    // Streams: the last report, else the play state of the server session, else the stream URL
    const buildQuery = (state: PlaybackReport, { ids, index }: RestartQueue): Record<string, string | number> => {
        const query: Record<string, string | number> = { playCommand: 'PlayNow', itemIds: ids.join(',') };
        // An item alone: jellyfin-web adds the next episodes itself, not with an index
        if (ids.length > 1) query.startIndex = index;

        if (!live) {
            query.startPositionTicks = Math.round(position * 1e7);
            const mediaSourceId = state.MediaSourceId ?? url.searchParams.get('MediaSourceId');
            if (mediaSourceId) query.mediaSourceId = mediaSourceId;
        }

        const audio = state.AudioStreamIndex ?? url.searchParams.get('AudioStreamIndex');
        if (audio !== null && audio !== undefined) query.audioStreamIndex = audio;
        query.subtitleStreamIndex = state.SubtitleStreamIndex ?? url.searchParams.get('SubtitleStreamIndex') ?? -1;
        return query;
    };

    const abandoned = (): 'hidden' | 'gone' | undefined => {
        if (!media.isConnected || media.currentSrc !== src) return 'gone';
        return document.hidden ? 'hidden' : undefined;
    };

    let lastError: unknown;
    let givenUp = abandoned();
    for (let attempt = 1; attempt <= RESTART_ATTEMPTS && !givenUp; attempt++) {
        try {
            const api = window.ApiClient;
            if (!api) throw new Error('No ApiClient');
            // Back from a standby or a Wi-Fi loss: the network may come back a little later
            if (!await waitForNetwork()) throw new Error('Offline');

            const [session] = await answerInTime(api.getSessions({ deviceId: api.deviceId() }));
            if (!session) throw new Error('No session for this device yet');

            const state = reported ?? getSessionState(session, itemId);
            queue ??= await checkRestartQueue(api, getRestartQueue(itemId, reported), state.MediaSourceId ?? url.searchParams.get('MediaSourceId'));
            const query = buildQuery(state, queue);
            console.log(`Restarting the playback at ${Math.round(position)} s (attempt ${attempt})`);
            givenUp = abandoned();
            if (givenUp) break;
            // The server accepts the command even when it cannot deliver it to the app yet
            const outcome = await sendAndWaitForNewSource(media, src, async () =>
                answerInTime(api.ajax({ type: 'POST', url: api.getUrl(`Sessions/${session.Id}/Playing`, query) })));
            if (outcome === 'loaded') return 'restarted';
            if (outcome === 'stopped') return 'gone';
            console.warn('The restart command was not delivered');
        } catch (error) {
            lastError = error;
            console.warn('Cannot restart the playback yet', error);
            await sleep(RESTART_RETRY_DELAY);
        }
        givenUp = abandoned();
    }

    if (givenUp) return givenUp;
    throw new Error('Restart failed', { cause: lastError });
}

let hiddenAt = 0;
// The source of each media at the hide: the position saved is the one of this source
const hiddenSrc = new WeakMap<HTMLMediaElement, string>();
const lastPause = new WeakMap<HTMLMediaElement, number>();
// Medias whose last event was 'playing': one of them paused at the hide was paused so recently
// that its 'pause' event (queued as a task) is not delivered yet, by Tizen just before the hide
const eventPlaying = new WeakSet<HTMLMediaElement>();

function onPause(e: Event): void {
    if (!(e.target instanceof HTMLMediaElement)) return;
    lastPause.set(e.target, Date.now());
    eventPlaying.delete(e.target);
}

function resumeMedia(media: HTMLMediaElement): void {
    if (media.paused) {
        media.play().catch((error: unknown) => console.warn('Cannot resume the playback', error));
    }
}

// A server stream that did not survive a long background: its restart is still to do, unless the
// media has another source since
interface DueRestart {
    src: string;
    position: number;
    // currentTime at the return: a later move is a seek of the user
    returnedAt: number;
    // false: paused by the user before the hide, restarted at the next play only
    playing: boolean;
}
const dueRestarts = new WeakMap<HTMLMediaElement, DueRestart>();
// Medias whose restart runs: one at a time each
const restarting = new WeakSet<HTMLMediaElement>();

function getDueRestart(media: HTMLMediaElement): DueRestart | undefined {
    const due = dueRestarts.get(media);
    return due?.src === media.currentSrc ? due : undefined;
}

// Given up because the app is hidden again, the restart stays due for the next return
function restartDueStream(media: HTMLMediaElement, due: DueRestart): void {
    // The server stopped the stream: Tizen reloads it from its beginning while the clock keeps the
    // old position, so only a new playback at that position plays the right part
    media.pause();
    if (restarting.has(media)) return;
    restarting.add(media);

    restartServerStream(media, due.position).then((outcome) => {
        if (outcome === 'hidden') {
            console.log('Restart given up until the return: the app is hidden again');
            return;
        }
        dueRestarts.delete(media);
        if (outcome === 'restarted') showToast(restartMessage(due.position));
        else console.log('Restart given up: the playback changed meanwhile');
    }, (error: unknown) => {
        dueRestarts.delete(media);
        console.warn('Cannot restart the playback', error);
        resumeMedia(media);
    }).finally(() => restarting.delete(media));
}

// Play on a dead stream (Tizen plays the media just before the return: hidden, not the user)
function onPlay(e: Event): void {
    const media = e.target;
    if (!(media instanceof HTMLMediaElement) || document.hidden) return;
    const due = getDueRestart(media);
    if (!due) return;

    // Sought while paused; a clock near 0 is rather the stream reloaded by Tizen
    const time = media.currentTime;
    if (!due.playing && time > RESTART_TOLERANCE && Math.abs(time - due.returnedAt) > RESTART_TOLERANCE) due.position = time;
    due.playing = true;
    restartDueStream(media, due);
}

// Paused until the return, at its position; resume: it was playing
function hideMedia(media: HTMLMediaElement, resume: boolean): void {
    hiddenSrc.set(media, media.currentSrc);
    if (resume) {
        media.dataset.tizenResume = '1';
        if (!media.paused) media.pause();
    }
    // Paused by the user too: its stream may be stopped meanwhile
    if (!media.ended) media.dataset.tizenPosition = String(media.currentTime);
}

// Pause the media while the app is in the background (Home, multitasking), resume it after
function onVisibilityChange(): void {
    const now = Date.now();
    const medias = [...document.querySelectorAll<HTMLMediaElement>('video, audio')];

    if (document.hidden) {
        hiddenAt = now;

        for (const media of medias) {
            // Paused just before the hide: its 'pause' event came within the window, or is not
            // delivered yet (an ended media is not paused by Tizen)
            const pausedByTizen = media.paused && !media.ended &&
                (now - (lastPause.get(media) ?? 0) < PLATFORM_PAUSE_WINDOW || eventPlaying.has(media));

            hideMedia(media, !media.paused || pausedByTizen);
        }
        return;
    }

    const longBackground = now - hiddenAt >= getRestartDelay();

    for (const media of medias) {
        const resume = !!media.dataset.tizenResume;
        // Another source since the hide (the next item, a restart that ended): not its position
        const position = hiddenSrc.get(media) === media.currentSrc ? Number(media.dataset.tizenPosition ?? 0) : 0;
        delete media.dataset.tizenResume;
        delete media.dataset.tizenPosition;

        let due = getDueRestart(media);
        if (!due && longBackground && position > 0 && SERVER_STREAM.test(media.currentSrc) && readSetting('restartAfterBackground')) {
            due = { src: media.currentSrc, position, returnedAt: media.currentTime, playing: resume };
            dueRestarts.set(media, due);
        }
        if (due) {
            if (due.playing) restartDueStream(media, due);
            continue;
        }

        if (!resume) continue;
        if (position > 0 && Math.abs(media.currentTime - position) > RESTART_TOLERANCE) {
            media.currentTime = position;
        }
        resumeMedia(media);
    }
}

function formatPosition(position: number): string {
    const seconds = Math.floor(position);
    const pad = (value: number): string => String(value).padStart(2, '0');
    const hours = Math.floor(seconds / 3600);
    const minutes = Math.floor(seconds / 60) % 60;
    return (hours ? hours + ':' + pad(minutes) : String(minutes)) + ':' + pad(seconds % 60);
}

// "Playback restarted at 1:02:03": the new stream starts after a few seconds of loading
const restartMessage = (position: number): string => texts().background.restarted(formatPosition(position));

// A short message over the page (a manual popover: top layer, not closed by the keys), read by the
// screen reader (role status), faded in and out
const TOAST_DURATION = 4000;
const TOAST_FADE = 300;
const TOAST_STYLE = '.tizenToast{inset:auto auto 8% 50%;translate:-50% 0;margin:0;padding:.6em 1.2em;border:0;border-radius:.3em;'
    + 'background:rgba(0,0,0,.8);color:#fff;font-size:1.3em;opacity:0;transition-property:opacity,display,overlay;transition-duration:.3s;transition-behavior:allow-discrete}'
    + '.tizenToast:popover-open{opacity:1}@starting-style{.tizenToast:popover-open{opacity:0}}';

function showToast(message: string): void {
    const toast = document.createElement('div');
    toast.className = 'tizenToast';
    toast.setAttribute('popover', 'manual');
    toast.setAttribute('role', 'status');
    const style = document.createElement('style');
    style.textContent = TOAST_STYLE;
    toast.append(style, message);
    document.body.append(toast);
    toast.showPopover();
    setTimeout(() => {
        toast.hidePopover();
        setTimeout(() => toast.remove(), TOAST_FADE);
    }, TOAST_DURATION);
}

function installBackground(): void {
    document.addEventListener('pause', onPause, true);
    document.addEventListener('play', onPlay, true);
    document.addEventListener('playing', onPlaying, true);
    document.addEventListener('ended', onPlaybackEnd, true);
    document.addEventListener('emptied', onPlaybackEnd, true);
    document.addEventListener('visibilitychange', onVisibilityChange);
}
