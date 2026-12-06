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
    const items = Array.from(container.querySelectorAll<HTMLElement>(PAGE_ITEMS)).filter((element) => !element.closest('.hide'));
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

// The item the player plays, for its source: after a zap, the channel tuned, while the source of
// the previous one still plays (the next zap goes on from it)
interface PlayerItem {
    src: string;
    id: string;
    live: boolean;
}
let playerItem: PlayerItem | undefined;

// From the session of the app on the server, once per source
async function getPlayerItem(api: JellyfinApiClient, src: string): Promise<PlayerItem | undefined> {
    if (playerItem?.src === src) return playerItem;
    const [session] = await api.getSessions({ deviceId: api.deviceId() });
    const playing = session?.NowPlayingItem;
    if (!playing?.Id) return undefined;
    playerItem = { src, id: normalizeId(playing.Id), live: playing.Type === 'TvChannel' };
    debugLog('[tizen] channels: playing ' + playerItem.id + (playerItem.live ? ' (Live TV)' : ''));
    return playerItem;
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
    const result = await api.getLiveTvChannels({ UserId: api.getCurrentUserId(), EnableImages: false, EnableUserData: false });
    const channels = [...(result?.Items ?? [])].sort(compareChannels);
    channelList = { api, at: Date.now(), channels };
    return channels;
}

const NO_CHANNEL_TEXT: Record<SettingsLanguage, string> = { en: 'No channel ', fr: 'Aucune chaîne ' };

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

// Played through the remote control API of the server, as a channel chosen on a phone
async function tuneChannel(api: JellyfinApiClient, channel: LiveTvChannel, src: string): Promise<void> {
    const id = normalizeId(channel.Id);
    playerItem = { src, id, live: true };
    const label = (channelNumber(channel) + ' ' + (channel.Name ?? '')).trim();
    showChannelOverlay(label);
    debugLog('[tizen] channels: tuning ' + label);
    const [session] = await api.getSessions({ deviceId: api.deviceId() });
    if (!session) throw new Error('No session for this device');
    await api.ajax({ type: 'POST', url: api.getUrl(`Sessions/${session.Id}/Playing`, { playCommand: 'PlayNow', itemIds: id }) });
}

// The next (1) or previous (-1) channel by number, from the last after the first and back
async function zapChannel(api: JellyfinApiClient, item: PlayerItem, step: number): Promise<void> {
    const channels = await getChannels(api);
    const index = channels.findIndex((channel) => normalizeId(channel.Id) === item.id);
    if (index < 0) throw new Error('The channel is not in the channel list');
    const next = channels[(index + step + channels.length) % channels.length]!;
    if (next === channels[index]) return;
    await tuneChannel(api, next, item.src);
}

// The channel of a number typed: "7" is "07", and the first channel of that number
async function tuneNumber(api: JellyfinApiClient, item: PlayerItem, number: string): Promise<void> {
    const channels = await getChannels(api);
    const channel = channels.find((candidate) => channelNumber(candidate) === number)
        ?? channels.find((candidate) => parseFloat(channelNumber(candidate)) === Number(number));
    if (!channel) {
        showChannelOverlay(NO_CHANNEL_TEXT[settingsLanguage()] + number);
        return;
    }
    if (normalizeId(channel.Id) === item.id) return;
    await tuneChannel(api, channel, item.src);
}

let typedNumber = '';
let typedNumberTimer = 0;

function typeChannelDigit(api: JellyfinApiClient, item: PlayerItem, digit: string): void {
    typedNumber = (typedNumber + digit).slice(-CHANNEL_MAX_DIGITS);
    showChannelOverlay(typedNumber);
    clearTimeout(typedNumberTimer);
    typedNumberTimer = setTimeout(() => {
        const number = typedNumber;
        typedNumber = '';
        // The player left meanwhile: nothing to tune
        if (!getPlayerVideo()) return;
        tuneNumber(api, item, number).catch((error: unknown) => console.warn('Cannot change the channel', error));
    }, CHANNEL_DIGIT_DELAY);
}

// The keys of the player are handled one after the other: the item of a new source is asked to
// the server first
let channelKeys: Promise<void> = Promise.resolve();

function queueLiveKey(src: string, step: number, digit: string | undefined, sendPlayerKey: () => void): void {
    channelKeys = channelKeys.then(async () => {
        const live = await getLiveItem(src);
        // Another video: the key of the player, as before
        if (!live) sendPlayerKey();
        else if (digit !== undefined) typeChannelDigit(live.api, live.item, digit);
        else await zapChannel(live.api, live.item, step);
    }).catch((error: unknown) => console.warn('Cannot change the channel', error));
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
    if (!video) return false;
    // Known to be another video: at once, as before
    if (playerItem?.src === video.currentSrc && !playerItem.live) return false;
    queueLiveKey(video.currentSrc, step, digit, sendPlayerKey);
    return true;
}
