// The options of the adapter, in localStorage: their keys, defaults and values. Their dialog is in
// src/settings.ts

// Actions of the remote keys jellyfin-web has no use for: the colour keys have the one of the Tizen
// settings (src/settings.ts), CC and MTS always the subtitles and the audio track
type OsdAction = 'subtitles' | 'audio' | 'settings' | 'previousChapter' | 'nextChapter';
type ColourKeyAction = OsdAction | 'osd' | 'search' | 'none';

// On/off options: 'true' or 'false' in localStorage
type ToggleName = 'debug' | 'restartAfterBackground' | 'blockScreenSaver' | 'disableHevc' | 'ethernetBitrate' | 'backHidesApp' | 'tvCaptions' | 'voiceControl';

// Options with a list of values (stored as they are)
interface ChoiceValues {
    restartDelay: '30000' | '60000' | '120000' | '300000';
    keyRed: ColourKeyAction;
    keyGreen: ColourKeyAction;
    keyYellow: ColourKeyAction;
    keyBlue: ColourKeyAction;
    maxVideoResolution: 'panel' | '1080p';
    externalLinks: 'browser' | 'ignore';
}
type ChoiceName = keyof ChoiceValues;
type SettingName = ToggleName | ChoiceName;

interface Toggle {
    // Anything else than 'true' or 'false' (not set, unreadable) is the default
    key: string;
    defaultValue: boolean;
}

interface Choice<T extends string> {
    // A value not in the list (not set, unreadable, from an older version) is the default
    key: string;
    defaultValue: T;
    // In the order of the dialog
    values: readonly T[];
    // The labels of the values, in the catalog of a language (src/i18n.ts)
    labels: (text: Texts) => Record<T, string>;
}

const TOGGLES: Record<ToggleName, Toggle> = {
    // The key of src/core.ts, set by hand before this dialog: kept as it is
    debug: { key: 'tizenDebug', defaultValue: false },
    restartAfterBackground: { key: 'tizen.restartAfterBackground', defaultValue: true },
    blockScreenSaver: { key: 'tizen.blockScreenSaver', defaultValue: true },
    disableHevc: { key: 'tizen.disableHevc', defaultValue: false },
    ethernetBitrate: { key: 'tizen.ethernetBitrate', defaultValue: true },
    voiceControl: { key: 'tizen.voiceControl', defaultValue: true },
    tvCaptions: { key: 'tizen.tvCaptions', defaultValue: false },
    backHidesApp: { key: 'tizen.backHidesApp', defaultValue: true }
};

// The actions of a colour key (src/keys.ts)
const COLOUR_KEY_ACTIONS: readonly ColourKeyAction[] = ['subtitles', 'audio', 'settings', 'previousChapter', 'nextChapter', 'osd', 'search', 'none'];

const colourKey = (defaultValue: ColourKeyAction, key: string): Choice<ColourKeyAction> =>
    ({ key: 'tizen.' + key, defaultValue, values: COLOUR_KEY_ACTIONS, labels: (text) => text.values.colourKey });

const CHOICES: { [N in ChoiceName]: Choice<ChoiceValues[N]> } = {
    // A minute by default: when the server stops a converted stream (src/background.ts)
    restartDelay: {
        key: 'tizen.restartDelay',
        defaultValue: '60000',
        values: ['30000', '60000', '120000', '300000'],
        labels: (text) => text.values.restartDelay
    },
    keyRed: colourKey('subtitles', 'keyRed'),
    keyGreen: colourKey('audio', 'keyGreen'),
    keyYellow: colourKey('settings', 'keyYellow'),
    keyBlue: colourKey('search', 'keyBlue'),
    maxVideoResolution: {
        key: 'tizen.maxVideoResolution',
        defaultValue: 'panel',
        values: ['panel', '1080p'],
        labels: (text) => text.values.maxVideoResolution
    },
    externalLinks: {
        key: 'tizen.externalLinks',
        defaultValue: 'browser',
        values: ['browser', 'ignore'],
        labels: (text) => text.values.externalLinks
    }
};

const isToggle = (name: SettingName): name is ToggleName => Object.hasOwn(TOGGLES, name);

// The values localStorage could not write (full, disabled), with what it has instead: they apply
// until the restart, or until it has another value (a later write, or a change by other means)
const unwrittenValues = new Map<string, { value: string; stored: string | null }>();

function readValue(key: string): string | null {
    const stored = readStorage(key);
    const unwritten = unwrittenValues.get(key);
    if (!unwritten) return stored;
    if (stored === unwritten.stored) return unwritten.value;
    unwrittenValues.delete(key);
    return stored;
}

function writeValue(key: string, value: string): void {
    writeStorage(key, value);
    const stored = readStorage(key);
    if (stored === value) unwrittenValues.delete(key);
    else unwrittenValues.set(key, { value, stored });
}

// Read where they are used: a change applies at once, unless its description says otherwise
function readSetting(name: ToggleName): boolean {
    const setting = TOGGLES[name];
    const value = readValue(setting.key);
    if (value === 'true') return true;
    if (value === 'false') return false;
    return setting.defaultValue;
}

function readChoice<N extends ChoiceName>(name: N): ChoiceValues[N] {
    const choice: Choice<string> = CHOICES[name];
    const value = readValue(choice.key);
    return (value !== null && choice.values.includes(value) ? value : choice.defaultValue) as ChoiceValues[N];
}
