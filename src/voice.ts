// Voice control: the voice assistant of the TV (Bixby, the microphone key of the remote) drives
// the player of jellyfin-web, when the Tizen settings allow it (webapis.voiceinteraction,
// privileges microphone and voicecontrol). "Next" and "previous" reach the app as media keys
// without it (src/keys.ts leaves them to jellyfin-web).

// The keys jellyfin-web knows for its player (keyboardnavigation): handled as the remote keys
const VOICE_KEYS = {
    play: 'MediaPlay',
    pause: 'Pause',
    stop: 'MediaStop',
    fastForward: 'MediaFastForward',
    rewind: 'MediaRewind'
} as const;

type VoiceInteraction = NonNullable<NonNullable<typeof webapis>['voiceinteraction']>;

function getVoiceInteraction(): VoiceInteraction | undefined {
    return typeof webapis === 'undefined' ? undefined : webapis?.voiceinteraction;
}

// The video of the player of jellyfin-web, when it plays one: once stopped, currentSrc keeps its last
// source and only networkState tells there is none
function getPlayerVideo(): HTMLVideoElement | undefined {
    if (!isVideoPage()) return undefined;
    return [...document.querySelectorAll('video')].find((video) => !!video.currentSrc && video.networkState !== HTMLMediaElement.NETWORK_EMPTY);
}

function sendPlayerKey(key: string): boolean {
    (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent('keydown', { code: key, key, bubbles: true, cancelable: true }));
    return true;
}

// What the assistant drives: the video of the player, or a YouTube trailer (src/youtube.ts), whose
// video is not in the page
interface VoicePlayer {
    time: number;
    paused: boolean;
    seek(seconds: number): boolean;
}

function getVoicePlayer(): VoicePlayer | undefined {
    const video = getPlayerVideo();
    if (video) return { time: video.currentTime, paused: video.paused, seek: (seconds) => seekTo(video, seconds) };
    const trailer = isVideoPage() ? getStartedTrailer() : undefined;
    return trailer && {
        time: trailer.getCurrentTime(),
        paused: trailer.getPlayerState() === YOUTUBE_PAUSED,
        seek: (seconds) => {
            trailer.seekTo(Math.min(Math.max(0, seconds), trailer.getDuration() || Infinity), true);
            return true;
        }
    };
}

// A command of the player: only while a video plays, else the assistant answers itself
function onPlayer(run: (player: VoicePlayer) => boolean): () => boolean {
    return () => {
        const player = getVoicePlayer();
        return player ? run(player) : false;
    };
}

// Seconds from the assistant (a number, or a numeric string), undefined when not a number
function parseSeconds(value: unknown): number | undefined {
    const seconds = typeof value === 'number' ? value : typeof value === 'string' && value.trim() ? Number(value) : NaN;
    return Number.isFinite(seconds) && seconds >= 0 ? seconds : undefined;
}

// The position, kept in the media: a seek of the video element, which jellyfin-web follows
function seekTo(video: HTMLVideoElement, seconds: number): boolean {
    const end = Number.isFinite(video.duration) ? video.duration : Infinity;
    video.currentTime = Math.min(Math.max(0, seconds), end);
    return true;
}

const seekBy = (sign: 1 | -1) => (offset: unknown): boolean => {
    const seconds = parseSeconds(offset);
    const player = getVoicePlayer();
    if (!player || seconds === undefined) return false;
    return player.seek(player.time + sign * seconds);
};

// A button of the player, when it shows it: false when hidden (nothing to choose) or missing
function clickPlayerButton(selector: string): boolean {
    const button = document.querySelector<HTMLElement>(selector);
    if (!button || button.classList.contains('hide')) return false;
    button.click();
    return true;
}

// Subtitles on (the default track, else the first) or off, by a command of the server to the
// session of the app (SetSubtitleStreamIndex), which jellyfin-web applies as from a remote: its
// subtitle menu, clicked while the assistant shows, leaves no subtitles on the TV
async function setSubtitles(api: JellyfinApiClient, on: boolean): Promise<void> {
    const [session] = await api.getSessions({ deviceId: api.deviceId() });
    if (!session) throw new Error('No session for this device');
    // Already on: the track the user chose is kept
    if (on && (session.PlayState?.SubtitleStreamIndex ?? -1) >= 0) return;
    const tracks = (session.NowPlayingItem?.MediaStreams ?? []).filter((stream) => stream.Type === 'Subtitle');
    const index = on ? (tracks.find((stream) => stream.IsDefault) ?? tracks[0])?.Index : -1;
    if (index === undefined) {
        debugLog('[tizen] voice: no subtitle track');
        return;
    }
    debugLog('[tizen] voice: subtitle track ' + index);
    await api.ajax({
        type: 'POST',
        url: api.getUrl('Sessions/' + session.Id + '/Command'),
        data: JSON.stringify({ Name: 'SetSubtitleStreamIndex', Arguments: { Index: String(index) } }),
        contentType: 'application/json'
    });
}

function chooseSubtitles(on: boolean): boolean {
    const api = window.ApiClient;
    if (!api) return false;
    setSubtitles(api, on).catch((error: unknown) => console.warn('Cannot change the subtitles', error));
    return true;
}

// The cards of jellyfin-web on the screen (the hidden pages are not displayed), in rows from the top
function getScreenRows(): HTMLElement[][] {
    const rows = new Map<number, HTMLElement[]>();
    for (const card of document.querySelectorAll<HTMLElement>('.card')) {
        const rect = card.getBoundingClientRect();
        const shown = rect.width > 0 && rect.height > 0 && rect.bottom > 0 && rect.right > 0 && rect.top < innerHeight && rect.left < innerWidth;
        if (!shown || !getCardTitle(card)) continue;
        const top = Math.round(rect.top);
        rows.set(top, [...(rows.get(top) ?? []), card]);
    }
    return [...rows.entries()].toSorted(([a], [b]) => a - b).map(([, cards]) => cards.toSorted((a, b) => a.getBoundingClientRect().left - b.getBoundingClientRect().left));
}

const getCardTitle = (card: HTMLElement): string => (card.getAttribute('aria-label') ?? '').trim();

// The other texts of a card: the series of an episode, whose title is the name of the episode
const getCardAliases = (card: HTMLElement): string[] => [...new Set([...card.querySelectorAll('.cardText')].map((element) => element.textContent.trim()))]
    .filter((text) => !!text && text !== getCardTitle(card));

// The card of a title said: the same title, else the same other text, else a title then a text that
// contains it; the row of the focused card first (a series may be in several rows)
function findCard(title: string): HTMLElement | undefined {
    const rows = getScreenRows();
    const focused = rows.find((cards) => cards.includes(document.activeElement as HTMLElement)) ?? [];
    const cards = [...new Set([...focused, ...rows.flat()])];
    const titled = (match: (text: string) => boolean): HTMLElement | undefined => cards.find((card) => match(normalizeTitle(getCardTitle(card))))
        ?? cards.find((card) => getCardAliases(card).some((text) => match(normalizeTitle(text))));
    return titled((text) => text === title) ?? titled((text) => text.includes(title));
}

// Lower case, without accents and punctuation: as the assistant writes what it heard
const normalizeTitle = (title: string): string => title.normalize('NFD').replaceAll(/\p{M}/gu, '').toLowerCase().replaceAll(/[^\p{L}\p{N}]+/gu, ' ').trim();

// A card opened as with the OK key of the remote
function openCard(card: HTMLElement | undefined): boolean {
    if (!card) return false;
    card.focus();
    card.click();
    return true;
}

// The callbacks of the assistant: true when the app handled the command
function voiceCallbacks(): Record<string, (...args: unknown[]) => unknown> {
    const commands: Record<string, (...args: unknown[]) => boolean> = {
        onplay: onPlayer(() => sendPlayerKey(VOICE_KEYS.play)),
        onpause: onPlayer(() => sendPlayerKey(VOICE_KEYS.pause)),
        onstop: onPlayer(() => sendPlayerKey(VOICE_KEYS.stop)),
        onexit: onPlayer(() => sendPlayerKey(VOICE_KEYS.stop)),
        onfastforward: onPlayer(() => sendPlayerKey(VOICE_KEYS.fastForward)),
        onrewind: onPlayer(() => sendPlayerKey(VOICE_KEYS.rewind)),
        // From the start, played: "start over" on a paused video means to watch it
        onrestart: onPlayer((player) => {
            player.seek(0);
            if (player.paused) sendPlayerKey(VOICE_KEYS.play);
            return true;
        }),
        onskipforward: seekBy(1),
        onskipbackward: seekBy(-1),
        onsetplayposition: (position: unknown) => {
            const seconds = parseSeconds(position);
            const player = getVoicePlayer();
            return !!player && seconds !== undefined && player.seek(seconds);
        },
        // On (its first track) or off, chosen in the subtitle menu of the player
        onchangesubtitlemode: (mode: unknown) => (getPlayerVideo() ? chooseSubtitles(!/off/i.test(String(mode))) : false),
        // "Next chapter" (NAV_NEXT, NAV_PREVIOUS): the chapter buttons of the player, when it has
        // chapters (jellyfin-web hides them otherwise)
        onnavigation: (direction: unknown) => {
            const button = direction === 'NAV_NEXT' ? '.btnNextChapter' : direction === 'NAV_PREVIOUS' ? '.btnPreviousChapter' : undefined;
            return !!button && !!getPlayerVideo() && clickPlayerButton(button);
        },
        // "Next episode" (the next item of the queue): the buttons of the player
        onchangenexttrack: () => !!getPlayerVideo() && clickPlayerButton('.btnNextTrack'),
        onchangeprevioustrack: () => !!getPlayerVideo() && clickPlayerButton('.btnPreviousTrack'),
        // "The second one" (1 the first, -1 the last): in the row of the focused card, else the first
        // row on the screen; "this one" (0): the focused card
        onselection: (position: unknown) => {
            // Digits only: Number() reads null and '' as 0
            const index = /^-?\d+$/.test(String(position)) ? Number(position) : NaN;
            const rows = getScreenRows();
            const focused = document.activeElement as HTMLElement;
            const row = rows.find((cards) => cards.includes(focused));
            if (index === 0) return !!row && openCard(focused);
            const cards = row ?? rows[0];
            if (!cards || Number.isNaN(index)) return false;
            return openCard(index > 0 ? cards[index - 1] : cards[cards.length + index]);
        },
        // A title on the screen
        ontitleselection: (title: unknown) => {
            const wanted = normalizeTitle(typeof title === 'string' ? title : '');
            return !!wanted && openCard(findCard(wanted));
        },
        // "Search Dune": the search page of jellyfin-web with the words
        onsearchterm: (_origin: unknown, term: unknown) => {
            if (typeof term !== 'string' || !term.trim()) return false;
            location.hash = '#/search?query=' + encodeURIComponent(term.trim());
            return true;
        }
    };
    const callbacks: Record<string, (...args: unknown[]) => unknown> = {
        // The state the assistant asks first: the player commands only make sense in the player
        onupdatestate: () => (getVoicePlayer() ? 'Player' : 'None'),
        // The cards on the screen, for a selection by voice (by title or position); without it the
        // TV lists every clickable element of the document, the hidden pages too. The TV expects the
        // JSON string of buildVoiceInteractionContentContextResponse
        onrequestcontentcontext: () => {
            const items = getScreenRows().flatMap((cards, row) => cards.map((card, column) => ({
                positionX: column + 1,
                positionY: row + 1,
                title: getCardTitle(card),
                alias: getCardAliases(card),
                bFocused: card === document.activeElement
            })));
            // Called on its object: a method of the TV may need it
            return getVoiceInteraction()?.buildVoiceInteractionContentContextResponse?.(items) ?? JSON.stringify(items);
        }
    };
    for (const [name, command] of Object.entries(commands)) {
        callbacks[name] = (...args: unknown[]) => {
            const handled = command(...args);
            debugLog('[tizen] voice: ' + name + ' ' + JSON.stringify(args) + (handled ? ' handled' : ' left to the TV'));
            return handled;
        };
    }
    return callbacks;
}

// Read at the start: turned off in the Tizen settings, it applies at the next start
function installVoice(): void {
    if (!readSetting('voiceControl')) return;
    const voice = getVoiceInteraction();
    if (!voice) return;
    try {
        voice.setCallback(voiceCallbacks());
        voice.listen();
    } catch (error) {
        // Without the privileges, or a TV without the voice assistant
        console.warn('Voice control not available', error);
    }
}

