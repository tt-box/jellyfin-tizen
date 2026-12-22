// Remote control

// The exit jellyfin-web asks next comes from a Back on its home screen, not from its Exit menu (see
// AppHost.exit). jellyfin-web confirms it first (Yes / No, an action sheet), and only exits once the
// sheet is closed: the state lives from Back to the answer, however long it takes.
let exitAskedByBack = false;

// Any click but Yes ends it: No, or on the way to the Exit menu
function onExitClick(e: Event): void {
    if (!(e.target instanceof Element && e.target.closest('.dialogContainer [data-id="yes"]'))) exitAskedByBack = false;
}

// True once per Back
function takeExitAskedByBack(): boolean {
    const asked = exitAskedByBack;
    exitAskedByBack = false;
    return asked;
}

// Keys delivered to the app instead of the TV
const Keys = [
    'MediaPlay',
    'MediaPause',
    'MediaPlayPause',
    'MediaStop',
    'MediaTrackPrevious',
    'MediaTrackNext',
    'MediaRewind',
    'MediaFastForward',
    'ChannelUp',
    'ChannelDown',
    'ColorF0Red',
    'ColorF1Green',
    'ColorF2Yellow',
    'ColorF3Blue',
    'Info',
    'Caption',
    'MTS',
    'Search',
    'Tools',
    '0', '1', '2', '3', '4', '5', '6', '7', '8', '9'
];

// The keys of the list this TV has (all of them when it cannot tell): no registration error for a
// key its remote does not have
function getRegisteredKeys(input: NonNullable<typeof tizen.tvinputdevice>): string[] {
    try {
        const supported = input.getSupportedKeys?.();
        if (!supported) return Keys;
        const names = new Set(supported.map((key) => key.name));
        return Keys.filter((key) => names.has(key));
    } catch (error) {
        console.warn('getSupportedKeys failed', error);
        return Keys;
    }
}

// Runs once: installKeys only calls it again at 'load' when it threw here, before any key
function registerKeys(): void {
    const input = tizen.tvinputdevice;
    if (!input) throw new Error('No tizen.tvinputdevice');
    const keys = getRegisteredKeys(input);

    const registerEach = (): void => {
        for (const key of keys) {
            try {
                input.registerKey(key);
            } catch (error) {
                console.warn(`Cannot register key ${key}`, error);
            }
        }
    };

    if (input.registerKeyBatch) {
        try {
            input.registerKeyBatch(keys, undefined, registerEach);
            return;
        } catch (error) {
            console.warn('registerKeyBatch failed', error);
        }
    }

    registerEach();
}

const KEY_PAUSE = 19;
const KEY_CHANNEL_UP = 427;
const KEY_CHANNEL_DOWN = 428;
const KEY_DIGIT_0 = 48;
const KEY_IME_DONE = 65376;
const KEY_IME_CANCEL = 65385;
const KEY_BACK = 10009;
const KEY_RED = 403;
const KEY_GREEN = 404;
const KEY_YELLOW = 405;
const KEY_BLUE = 406;
const KEY_INFO = 457;
const KEY_CAPTION = 10221;
const KEY_MTS = 10195;
const KEY_SEARCH = 10225;
const KEY_TOOLS = 10135;

// Actions of the remote keys jellyfin-web has no use for: the colour keys have the one of the Tizen
// settings (src/settings.ts), CC and MTS always the subtitles and the audio track
type OsdAction = 'subtitles' | 'audio' | 'settings' | 'previousChapter' | 'nextChapter';
type ColourKeyAction = OsdAction | 'osd' | 'search' | 'none';

// Video player buttons of the actions (hidden by jellyfin-web when there is nothing to choose)
const OsdButtons: Record<OsdAction, string> = {
    subtitles: '.btnSubtitles',
    audio: '.btnAudio',
    settings: '.btnVideoOsdSettings',
    previousChapter: '.btnPreviousChapter',
    nextChapter: '.btnNextChapter'
};

// The other actions: the KeyboardEvent.code jellyfin-web knows for them
const ActionCodes: Record<'osd' | 'search', string> = {
    osd: 'ArrowUp', // shows the video OSD
    search: 'Find'
};

const ColourKeys: Record<number, 'keyRed' | 'keyGreen' | 'keyYellow' | 'keyBlue'> = {
    [KEY_RED]: 'keyRed',
    [KEY_GREEN]: 'keyGreen',
    [KEY_YELLOW]: 'keyYellow',
    [KEY_BLUE]: 'keyBlue'
};

// Read at each key: a change of the settings applies at once
function getKeyAction(keyCode: number): ColourKeyAction | undefined {
    if (keyCode === KEY_CAPTION) return 'subtitles';
    if (keyCode === KEY_MTS) return 'audio';
    // The Search key of the remote: the search of jellyfin-web, on every page
    if (keyCode === KEY_SEARCH) return 'search';
    // Tools: the playback settings of the video player
    if (keyCode === KEY_TOOLS) return 'settings';
    const setting = ColourKeys[keyCode];
    return setting ? readChoice(setting) : undefined;
}

const isChannelKey = (keyCode: number): boolean => keyCode === KEY_CHANNEL_UP || keyCode === KEY_CHANNEL_DOWN;

const isOsdAction = (action: ColourKeyAction): action is OsdAction => Object.hasOwn(OsdButtons, action);

// Tizen key codes that jellyfin-web does not know: re-dispatched with the KeyboardEvent.code
// jellyfin-web falls back to (keyboardNavigation getKeyName)
const KeyCodes: Record<number, string> = {
    [KEY_PAUSE]: 'Pause',
    [KEY_CHANNEL_UP]: 'MediaTrackNext',
    [KEY_CHANNEL_DOWN]: 'MediaTrackPrevious',
    // Seek to N*10% in the video OSD
    ...Object.fromEntries(Array.from({ length: 10 }, (_, digit) => [KEY_DIGIT_0 + digit, `Digit${digit}`]))
};


function isTextInput(element: Element | null): element is HTMLInputElement | HTMLTextAreaElement {
    return element instanceof HTMLTextAreaElement
        || (element instanceof HTMLInputElement && !['button', 'checkbox', 'radio', 'range', 'submit'].includes(element.type));
}

function isVideoPage(): boolean {
    return location.hash.replace(/^#/, '').split('?')[0] === '/video';
}

function isDialogOpen(): boolean {
    return !!document.querySelector('.dialogContainer .dialog.opened');
}

// The actions (Info, colour keys, CC, MTS, Search, Tools) run once per press: the repeats of a held
// key are kept from jellyfin-web, without action. Also Green held in a segment, which it skips first
// (src/segments.ts). The digits and Pause repeat, Channel +/- in the pages and
// on Live TV only.
function onKeyDown(e: KeyboardEvent): void {
    if (!e.isTrusted) return;

    const target = document.activeElement;

    // Samsung virtual keyboard Done/Cancel: leave the field and give the focus back to the page
    if ((e.keyCode === KEY_IME_DONE || e.keyCode === KEY_IME_CANCEL) && isTextInput(target)) {
        e.preventDefault();
        target.blur();
        document.body.dispatchEvent(new KeyboardEvent('keydown', { code: 'ArrowDown', key: 'ArrowDown', bubbles: true, cancelable: true }));
        return;
    }

    // In a dialog, Back closes it: the exit confirmation is answered No
    if (e.keyCode === KEY_BACK) exitAskedByBack = !isDialogOpen();

    // Info: the playback statistics (src/stats.ts), while the player plays a video; elsewhere the
    // key goes to jellyfin-web as it is
    if (e.keyCode === KEY_INFO) {
        if (isDialogOpen() || isTextInput(target) || !getPlayerVideo()) return;
        e.preventDefault();
        e.stopImmediatePropagation();
        if (!e.repeat) toggleStats();
        return;
    }

    const action = getKeyAction(e.keyCode);
    // None: the key goes to jellyfin-web as it is
    if (action === 'none') return;

    if (action && isOsdAction(action)) {
        if (!isVideoPage() || isDialogOpen() || isTextInput(target)) return;
        const element = document.querySelector<HTMLElement>(OsdButtons[action]);
        if (element && !element.classList.contains('hide')) {
            e.preventDefault();
            e.stopImmediatePropagation();
            if (!e.repeat) element.click();
        }
        return;
    }

    const code = action ? ActionCodes[action] : KeyCodes[e.keyCode];
    if (!code) return;

    // Digits, Channel +/- and the OSD action only drive the video player: elsewhere (dialogs,
    // other pages) they keep their default behavior; Pause and the search work on every page, and
    // text fields keep every key but Pause
    if (e.keyCode !== KEY_PAUSE && isTextInput(target)) return;
    // Channel +/- out of the player, Channel +/- and the digits of Live TV (src/channels.ts)
    const sendPlayerKey = (): void => {
        // Held: one item of the queue, not one per repeat
        if (!e.repeat || !isChannelKey(e.keyCode)) sendKey(code, e.repeat);
    };
    if (!isDialogOpen() && handleChannelKey(e, sendPlayerKey)) {
        e.preventDefault();
        e.stopImmediatePropagation();
        return;
    }
    // jellyfin-web knows it as it is (a keyboard): after the channels, whose digits it would seek with
    if (e.code === code) return;
    if (e.keyCode !== KEY_PAUSE && action !== 'search' && (!isVideoPage() || isDialogOpen())) return;

    e.preventDefault();
    e.stopImmediatePropagation();
    if (action && e.repeat) return;
    sendPlayerKey();
}

// To the focused element, as jellyfin-web gets the keys
function sendKey(code: string, repeat: boolean): void {
    (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent('keydown', {
        code,
        key: code,
        repeat,
        bubbles: true,
        cancelable: true
    }));
}

function installKeys(): void {
    window.addEventListener('keydown', onKeyDown, true);
    document.addEventListener('click', onExitClick, true);
    // Back on another page went to the previous one (a dialog of jellyfin-web keeps the hash)
    window.addEventListener('hashchange', () => { exitAskedByBack = false; });

    // Registered at once: keys pressed before 'load' must not go to the TV
    try {
        registerKeys();
    } catch (error) {
        console.warn('Cannot register the keys yet, retrying at load', error);
        window.addEventListener('load', () => {
            try {
                registerKeys();
            } catch (retryError) {
                console.error('Cannot register the keys', retryError);
            }
        });
    }
}
