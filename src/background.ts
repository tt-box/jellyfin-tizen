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

function onPlaybackEnd(e: Event): void {
    if (!(e.target instanceof HTMLMediaElement)) return;
    eventPlaying.delete(e.target);
}

function onPlaying(e: Event): void {
    const media = e.target;
    if (!(media instanceof HTMLMediaElement)) return;
    eventPlaying.add(media);
    // The next item, started once the app is hidden: it waits for the return. The source of the
    // hide is played by Tizen just before the return, and left to it
    if (document.hidden && hiddenSrc.get(media) !== media.currentSrc) hideMedia(media, true);
}

const sleep = (ms: number): Promise<void> => new Promise((resolve) => { setTimeout(resolve, ms); });

// What came of a restart command: the new source, the player stopped without a new source, or no sign
// of it in the app
type CommandOutcome = 'loaded' | 'stopped' | 'undelivered';
interface CommandResult {
    outcome: CommandOutcome;
    // The new source
    src?: string;
}

// The commands sent whose outcome is not known yet
const playerCommands = { running: 0 };
const PLAYER_CHECK_DELAY = 200;

// jellyfin-web loses, without a word, a command that comes while it asks the server for the stream of
// another one: the next command waits for the outcome of the one before, while it is wanted. No media
// element any more: the player ended on an error, nothing loads
async function waitForPlayer(isWanted: () => boolean): Promise<void> {
    while (playerCommands.running > 0 && isWanted() && document.querySelector('video, audio')) await sleep(PLAYER_CHECK_DELAY);
}

// Waits for the player (this media, or another of its kind) to load another source: not a theme
// song, not a reload of the same source. jellyfin-web stops its player (source removed: 'emptied')
// before it asks the server for the new stream, which may take long to prepare: from then on the
// command is known to be received, and only the wait is longer.
// The time for its delivery starts at the answer of the server, which may come after the command
// itself; a command that fails is not waited for, unless the player stopped for it.
function sendAndWaitForNewSource(media: HTMLMediaElement, src: string, send: () => Promise<unknown>): Promise<CommandResult> {
    playerCommands.running++;
    return new Promise<CommandResult>((resolve) => {
        let timer = 0;
        let answered = false;
        let received = false;
        const stop = (): void => {
            clearTimeout(timer);
            document.removeEventListener('loadstart', onLoad, true);
            document.removeEventListener('emptied', onEmptied, true);
        };
        const done = (outcome: CommandOutcome, newSrc?: string): void => {
            stop();
            received = true;
            resolve({ outcome, src: newSrc });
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
                done('loaded', target.currentSrc);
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
    }).finally(() => { playerCommands.running--; });
}

// Back from standby, the network and the jellyfin-web websocket (the server only creates the
// session again then) take a few seconds
const RESTART_ATTEMPTS = 8;
const RESTART_RETRY_DELAY = 2500;
const RESTART_CHECK_DELAY = 8000;
// Once the player stopped for the new playback, the time the server has to prepare its stream
const RESTART_LOAD_DELAY = 60000;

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

// 'hidden': given up until the return, the app is hidden again; 'replaced': the user asked for a channel
// meanwhile, the stream is still dead when that one cannot play; 'gone': given up for good, the player is
// closed, stopped or plays something else
type RestartOutcome = 'restarted' | 'hidden' | 'replaced' | 'gone';

// Changed by what plays another item instead of the restart
let restartGeneration = 0;

// A channel is tuned (src/channels.ts): a restart that runs sends no more command
function cancelRestarts(): void {
    restartGeneration++;
}

// The server did not answer, or did not deliver the command: worth another try at the next Play
class RestartFailedError extends Error {
    override name = 'RestartFailedError';
}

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
        const query: Record<string, string | number> = { itemIds: ids.join(',') };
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

    const generation = restartGeneration;
    const abandoned = (): 'hidden' | 'replaced' | 'gone' | undefined => {
        if (!media.isConnected || media.currentSrc !== src) return 'gone';
        if (generation !== restartGeneration) return 'replaced';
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

            const session = await getOwnSession(api);
            if (!session) throw new Error('No session for this device yet');

            const state = reported ?? getSessionState(session, itemId);
            queue ??= await checkRestartQueue(api, getRestartQueue(itemId, reported), state.MediaSourceId ?? url.searchParams.get('MediaSourceId'));
            const query = buildQuery(state, queue);
            await waitForPlayer(() => !abandoned());
            givenUp = abandoned();
            if (givenUp) break;
            console.log(`Restarting the playback at ${Math.round(position)} s (attempt ${attempt})`);
            // The server accepts the command even when it cannot deliver it to the app yet
            const { outcome, src: newSrc = '' } = await sendAndWaitForNewSource(media, src, async () => playOnSession(api, session, query));
            // The source of a channel tuned meanwhile
            if (generation !== restartGeneration) return 'replaced';
            // Another item, played by the user before the command came: not the restart
            if (outcome === 'loaded') return live || normalizeId(newSrc).includes(normalizeId(itemId)) ? 'restarted' : 'gone';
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
    throw new RestartFailedError('Restart failed', { cause: lastError });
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
    // false: paused by the user before the hide, or its restart failed: restarted at the next play only
    playing: boolean;
    // Play pressed while a restart ran: restartGeneration then
    pressed?: number;
}
const dueRestarts = new WeakMap<HTMLMediaElement, DueRestart>();
// A restart that takes longer (a network slow to come back) says so
const RESTART_MESSAGE_DELAY = 5000;
// Medias whose restart runs: one at a time each
const restarting = new WeakSet<HTMLMediaElement>();

function getDueRestart(media: HTMLMediaElement): DueRestart | undefined {
    const due = dueRestarts.get(media);
    return due?.src === media.currentSrc ? due : undefined;
}

// Given up because the app is hidden again, the restart stays due for the next return; failed, for the
// next Play: the server may be back then
function restartDueStream(media: HTMLMediaElement, due: DueRestart): void {
    // The server stopped the stream: Tizen reloads it from its beginning while the clock keeps the
    // old position, so only a new playback at that position plays the right part
    media.pause();
    if (restarting.has(media)) {
        // Play pressed meanwhile: it is not ignored
        due.pressed = restartGeneration;
        showToast(texts().background.waiting);
        return;
    }
    restarting.add(media);
    const waiting = setTimeout(() => showToast(texts().background.waiting), RESTART_MESSAGE_DELAY);
    let again = false;

    restartServerStream(media, due.position).then((outcome) => {
        if (outcome === 'hidden' || outcome === 'replaced') {
            console.log('Restart given up for now: ' + (outcome === 'hidden' ? 'the app is hidden again' : 'a channel is tuned'));
            // Play pressed since that channel, which the server refused: this restart sent nothing for it
            again = outcome === 'replaced' && due.pressed === restartGeneration;
            return;
        }
        dueRestarts.delete(media);
        if (outcome === 'restarted') showToast(restartMessage(due.position));
        else console.log('Restart given up: the playback changed meanwhile');
    }, (error: unknown) => {
        console.warn('Cannot restart the playback', error);
        if (error instanceof RestartFailedError) {
            // Left paused: the stopped stream would play another part than its position
            due.playing = false;
            showToast(texts().background.failed);
            return;
        }
        dueRestarts.delete(media);
        resumeMedia(media);
    }).finally(() => {
        clearTimeout(waiting);
        restarting.delete(media);
        if (again && !document.hidden && getDueRestart(media) === due) restartDueStream(media, due);
    });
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

function installBackground(): void {
    document.addEventListener('pause', onPause, true);
    document.addEventListener('play', onPlay, true);
    document.addEventListener('playing', onPlaying, true);
    document.addEventListener('ended', onPlaybackEnd, true);
    document.addEventListener('emptied', onPlaybackEnd, true);
    document.addEventListener('visibilitychange', onVisibilityChange);
}
