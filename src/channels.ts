// Channel +/- and the digits of the remote beyond the seek of a video: outside the video player,
// Channel +/- page the focused row or grid; in the player of a Live TV channel, they zap to the
// next or previous channel and the digits typed tune the channel of their number. The player of
// the other videos keeps them (src/keys.ts: next and previous, seek to N*10%).

// The focus moves this many items on a page, as on the pageup and pagedown commands of jellyfin-web
const PAGE_STEP = 12;
// The focusable items of the rows and grids, and the containers of their items
const PAGE_ITEMS = '.card, .listItem';
const PAGE_CONTAINERS = '.itemsContainer, .scrollSlider';

// Digits typed within this delay of each other compose one channel number, tuned after it
const CHANNEL_DIGIT_DELAY = 1500;
const CHANNEL_MAX_DIGITS = 4;
// Channel +/- pressed again (or held) within this delay goes on: only the last channel is tuned
const CHANNEL_ZAP_DELAY = 300;
// The digits typed, then the channel tuned, over the video
const CHANNEL_OVERLAY_DURATION = 2500;
// The channels of the server are asked again after this delay (a channel added or removed)
const CHANNEL_LIST_TTL = 600000;

// The command of jellyfin-web (inputManager): a row with data-navcommands (emby-scroller) moves the
// focus itself and cancels it
function sendPageCommand(target: Element, step: number): boolean {
    const command = new CustomEvent('command', { detail: { command: step < 0 ? 'pageup' : 'pagedown' }, bubbles: true, cancelable: true });
    return !target.dispatchEvent(command);
}

// The other rows and the grids: the focus moves the step in the items of the container of the
// focused one, within its ends
function movePageFocus(target: Element, step: number): boolean {
    const item = target.closest(PAGE_ITEMS);
    const container = item?.parentElement?.closest(PAGE_CONTAINERS);
    if (!item || !container) return false;
    const items = [...container.querySelectorAll<HTMLElement>(PAGE_ITEMS)].filter((element) => !element.closest('.hide'));
    const index = Math.min(Math.max(items.indexOf(item as HTMLElement) + step, 0), items.length - 1);
    items[index]?.focus();
    return true;
}

// False when the focus is not on an item of a row or a grid: the key goes on to jellyfin-web
function pageFocus(step: number): boolean {
    const target = document.activeElement;
    if (!target || target === document.body) return false;
    return sendPageCommand(target, step) || movePageFocus(target, step);
}

// A channel tuned is the item of the player this long at most, until the app reports it: the
// previous source still plays, then there is none, and the server knows the new one last
const CHANNEL_LOAD_TIMEOUT = 20000;

// The item the player plays, for its source: after a zap, the channel tuned, whatever the source
// while it loads (the next zap goes on from it)
interface PlayerItem {
    id: string;
    live: boolean;
    // Of an item asked to the server
    src?: string;
    // When a channel was tuned
    tunedAt?: number;
    // The player loaded a source since the tune
    loaded?: boolean;
}
let playerItem: PlayerItem | undefined;

// The last playback report (src/reports.ts) when the player loaded its source: a later one is
// about this source
let reportAtLoad: PlaybackReport | undefined;
const getReportedId = (): string | undefined => lastReport === reportAtLoad ? undefined : lastReport.ItemId;

// The app plays another item than the channel tuned, which never started (no tuner left): told by the
// report of a source loaded since. Not when it is a channel: the one of a zap just before
function isAnotherItemPlayed(tuned: PlayerItem): boolean {
    const reported = tuned.loaded ? getReportedId() : undefined;
    return reported !== undefined && reported !== tuned.id && !channelList?.channels.some((channel) => normalizeId(channel.Id) === reported);
}

const isChannelLoading = (): boolean => !!playerItem?.tunedAt && Date.now() - playerItem.tunedAt < CHANNEL_LOAD_TIMEOUT && !isAnotherItemPlayed(playerItem);

function onPlayerLoad(e: Event): void {
    if (!(e.target instanceof HTMLVideoElement)) return;
    // The channel tuned was playing: this source is another item
    if (playerItem?.tunedAt && getReportedId() === playerItem.id) playerItem = undefined;
    if (playerItem) playerItem.loaded = true;
    reportAtLoad = lastReport;
}

// Out of the player this long, the channel tuned is given up: jellyfin-web also leaves it for a
// moment between two items
const CHANNEL_LEFT_DELAY = 3000;
let channelLeftTimer = 0;

function onChannelPageChange(): void {
    clearTimeout(channelLeftTimer);
    if (isVideoPage() || !playerItem?.tunedAt) return;
    // Back in the player meanwhile: jellyfin-web goes to it without a hashchange event
    channelLeftTimer = setTimeout(() => {
        if (!isVideoPage()) playerItem = undefined;
    }, CHANNEL_LEFT_DELAY);
}

// A request for a key of the remote without an answer (a dead connection) is given up after this, the
// longer list of the channels after the default
const CHANNEL_REQUEST_TIMEOUT = 3000;

// The item of a source ('' without one), when it is known without the server
function getKnownItem(src: string): PlayerItem | undefined {
    if (isChannelLoading()) return playerItem;
    if (!playerItem || !src) return undefined;
    const reported = getReportedId();
    return (reported === undefined ? playerItem.src === src : playerItem.id === reported) ? playerItem : undefined;
}

// From the session of the app on the server, kept once the app reported the same item for this
// source: before, the server may still answer the previous one
async function getPlayerItem(api: JellyfinApiClient, src: string): Promise<PlayerItem | undefined> {
    const known = getKnownItem(src);
    if (known) return known;
    const session = await getOwnSession(api, CHANNEL_REQUEST_TIMEOUT);
    const playing = session?.NowPlayingItem;
    if (!playing?.Id) return undefined;
    const item: PlayerItem = { src, id: normalizeId(playing.Id), live: playing.Type === 'TvChannel' };
    if (item.id === getReportedId()) playerItem = item;
    debugLog('[tizen] channels: playing ' + item.id + (item.live ? ' (Live TV)' : ''));
    return item;
}

// The Live TV channel the player plays, with the API client: undefined for another item, or when
// the server cannot tell
async function getLiveItem(src: string): Promise<{ api: JellyfinApiClient; item: PlayerItem } | undefined> {
    const api = window.ApiClient;
    if (!api) return undefined;
    try {
        const item = await getPlayerItem(api, src);
        return item?.live ? { api, item } : undefined;
    } catch (error) {
        console.warn('Cannot read the playing item', error);
        channelFailedAt = Date.now();
        return undefined;
    }
}

const channelNumber = (channel: LiveTvChannel): string => channel.ChannelNumber ?? channel.Number ?? '';

// By number ("5.1" between 5 and 6), then by name: the channels without a number last
function channelOrder(channel: LiveTvChannel): number {
    const number = parseFloat(channelNumber(channel));
    return Number.isFinite(number) ? number : Infinity;
}

function compareChannels(a: LiveTvChannel, b: LiveTvChannel): number {
    return (channelOrder(a) - channelOrder(b)) || (a.Name ?? '').localeCompare(b.Name ?? '');
}

let channelList: { api: JellyfinApiClient; at: number; channels: LiveTvChannel[] } | undefined;

async function getChannels(api: JellyfinApiClient): Promise<LiveTvChannel[]> {
    if (channelList?.api === api && Date.now() - channelList.at < CHANNEL_LIST_TTL) return channelList.channels;
    if (!api.getLiveTvChannels || !api.getCurrentUserId) throw new Error('No Live TV in ApiClient');
    const result = await answerInTime(api.getLiveTvChannels({ UserId: api.getCurrentUserId(), EnableImages: false, EnableUserData: false }));
    const channels = (result?.Items ?? []).toSorted(compareChannels);
    channelList = { api, at: Date.now(), channels };
    return channels;
}

// A small box at the top right of the video (a manual popover: over the player, not closed by the
// keys), read by the screen reader; one at a time
const CHANNEL_OVERLAY_STYLE = '.tizenChannel{inset:5% 5% auto auto;margin:0;padding:.3em .7em;border:0;border-radius:.3em;'
    + 'background:rgba(0,0,0,.8);color:#fff;font-size:2.4em;font-variant-numeric:tabular-nums}';
let channelOverlay: HTMLElement | undefined;
let channelOverlayTimer = 0;

function hideChannelOverlay(): void {
    clearTimeout(channelOverlayTimer);
    channelOverlay?.remove();
    channelOverlay = undefined;
}

function showChannelOverlay(text: string): void {
    hideChannelOverlay();
    const overlay = document.createElement('div');
    overlay.className = 'tizenChannel';
    overlay.setAttribute('popover', 'manual');
    overlay.setAttribute('role', 'status');
    const style = document.createElement('style');
    style.textContent = CHANNEL_OVERLAY_STYLE;
    overlay.append(style, text);
    document.body.append(overlay);
    overlay.showPopover();
    channelOverlay = overlay;
    channelOverlayTimer = setTimeout(hideChannelOverlay, CHANNEL_OVERLAY_DURATION);
}

// Back from a standby, the server may accept a command it cannot deliver yet
const CHANNEL_ATTEMPTS = 3;

// Played through the remote control API of the server, as a channel chosen on a phone. One command at a
// time (waitForPlayer): of the channels asked while another one loads, only the last is played
async function tuneChannel(api: JellyfinApiClient, channel: LiveTvChannel): Promise<void> {
    const id = normalizeId(channel.Id);
    const previous = playerItem;
    const tuned: PlayerItem = { id, live: true, tunedAt: Date.now() };
    playerItem = tuned;
    // One command to the player: the restart of the previous channel after a standby would come back to it
    cancelRestarts();
    const label = channelLabel(channel);
    showChannelOverlay(label);
    debugLog('[tizen] channels: tuning ' + label);
    try {
        for (let attempt = 1; attempt <= CHANNEL_ATTEMPTS; attempt++) {
            const session = await getOwnSession(api);
            await waitForPlayer(() => {
                // Still to load, however long the one before takes
                tuned.tunedAt = Date.now();
                return playerItem === tuned && isVideoPage();
            });
            // Too late, on a slow server: another channel is tuned or another item plays since, or the player is left
            if (playerItem !== tuned) return;
            if (!isVideoPage()) {
                playerItem = undefined;
                return;
            }
            if (!session) throw new Error('No session for this device');
            const media = getPlayerVideo() ?? document.querySelector('video');
            tuned.loaded = false;
            const play = async (): Promise<unknown> => playOnSession(api, session, { itemIds: id });
            if (!media) {
                await play();
                return;
            }
            const { outcome } = await sendAndWaitForNewSource(media, media.currentSrc, play);
            if (outcome !== 'undelivered' || playerItem !== tuned || document.hidden) return;
            console.warn('The command of the channel was not delivered');
        }
        throw new Error('The channel was not delivered to the app');
    } catch (error) {
        // Refused: the previous channel still plays (unless another one was tuned meanwhile)
        if (playerItem === tuned) playerItem = previous;
        throw error;
    }
}

const channelLabel = (channel: LiveTvChannel): string => (channelNumber(channel) + ' ' + (channel.Name ?? '')).trim();

// The tune that waits for the end of the keys (a zap or a number typed): one at a time
let tuneTimer = 0;

function scheduleTune(delay: number, tune: () => Promise<void>): void {
    clearTimeout(tuneTimer);
    tuneTimer = setTimeout(() => {
        typedNumber = '';
        zapTarget = undefined;
        // The player left meanwhile: nothing to tune
        if (!isVideoPage() || (!getPlayerVideo() && !isChannelLoading())) return;
        tune().catch((error: unknown) => {
            console.warn('Cannot change the channel', error);
            if (isVideoPage()) showToast(texts().channels.failed);
        });
    }, delay);
}

// The channel of the overlay, tuned once Channel +/- is released
let zapTarget: LiveTvChannel | undefined;

// The next (1) or previous (-1) channel by number, from the last after the first and back: shown
// at once, tuned after the last key (a key held goes through the channels)
async function zapChannel(api: JellyfinApiClient, item: PlayerItem, step: number): Promise<void> {
    const channels = await getChannels(api);
    const from = zapTarget ? normalizeId(zapTarget.Id) : item.id;
    const index = channels.findIndex((channel) => normalizeId(channel.Id) === from);
    if (index === -1) throw new Error('The channel is not in the channel list');
    const next = channels[(index + step + channels.length) % channels.length]!;
    typedNumber = '';
    zapTarget = next;
    showChannelOverlay(channelLabel(next));
    scheduleTune(CHANNEL_ZAP_DELAY, async () => {
        // Back to the current channel
        if (normalizeId(next.Id) !== item.id) await tuneChannel(api, next);
    });
}

// The channel of a number typed: "7" is "07", and the first channel of that number
async function tuneNumber(api: JellyfinApiClient, item: PlayerItem, number: string): Promise<void> {
    const channels = await getChannels(api);
    const channel = channels.find((candidate) => channelNumber(candidate) === number)
        ?? channels.find((candidate) => parseFloat(channelNumber(candidate)) === Number(number));
    if (!channel) {
        showChannelOverlay(texts().channels.none(number));
        return;
    }
    if (normalizeId(channel.Id) === item.id) return;
    await tuneChannel(api, channel);
}

let typedNumber = '';

function typeChannelDigit(api: JellyfinApiClient, item: PlayerItem, digit: string): void {
    typedNumber = (typedNumber + digit).slice(-CHANNEL_MAX_DIGITS);
    zapTarget = undefined;
    showChannelOverlay(typedNumber);
    const number = typedNumber;
    scheduleTune(CHANNEL_DIGIT_DELAY, () => tuneNumber(api, item, number));
}

// The keys of the player are handled one after the other: the item of a new source is asked to
// the server first
let channelKeys: Promise<void> = Promise.resolve();
// The last request of a key that failed: the keys pressed while it was waited for are dropped, not
// all played at once
let channelFailedAt = 0;

function queueLiveKey(src: string, step: number, digit: string | undefined, repeat: boolean, sendPlayerKey: () => void): void {
    const pressedAt = Date.now();
    channelKeys = channelKeys.then(async () => {
        if (pressedAt < channelFailedAt) return;
        const live = await getLiveItem(src);
        // The player left while the server was asked, or a dialog opened: the key was for the video
        if (!isVideoPage() || isDialogOpen()) return;
        // Another video: the key of the player, as before, unless it plays the next one since
        if (!live) {
            if ((getPlayerVideo()?.currentSrc ?? '') === src) sendPlayerKey();
        }
        else if (digit === undefined) await zapChannel(live.api, live.item, step);
        // A digit held is typed once
        else if (!repeat) typeChannelDigit(live.api, live.item, digit);
    }).catch((error: unknown) => {
        channelFailedAt = Date.now();
        console.warn('Cannot change the channel', error);
    });
}

// Not a channel, as reported for this source: no stream opened on a tuner, and a known end
function isRecorded(video: HTMLVideoElement | undefined): boolean {
    return !!video && getReportedId() !== undefined && !lastReport.LiveStreamId && Number.isFinite(video.duration);
}

// Called by src/keys.ts for the keys of the page (no dialog, no text field): true when handled
// here, sendPlayerKey gives the key to the player of jellyfin-web
function handleChannelKey(e: KeyboardEvent, sendPlayerKey: () => void): boolean {
    const step = e.keyCode === KEY_CHANNEL_UP ? 1 : e.keyCode === KEY_CHANNEL_DOWN ? -1 : 0;
    const digit = e.keyCode >= KEY_DIGIT_0 && e.keyCode <= KEY_DIGIT_0 + 9 ? String(e.keyCode - KEY_DIGIT_0) : undefined;
    if (!step && digit === undefined) return false;
    // Channel + is the previous page, as the up of a list
    if (!isVideoPage()) return !!step && pageFocus(-step * PAGE_STEP);

    const video = getPlayerVideo();
    const src = video?.currentSrc ?? '';
    const known = getKnownItem(src);
    // No video (unless a channel tuned loads), or known to be another one: at once, as before
    if (known ? !known.live : !src || isRecorded(video)) return false;
    queueLiveKey(src, step, digit, e.repeat, sendPlayerKey);
    return true;
}

function installChannels(): void {
    // Media events do not bubble: caught in the capture phase
    document.addEventListener('loadstart', onPlayerLoad, true);
    window.addEventListener('hashchange', onChannelPageChange);
}
