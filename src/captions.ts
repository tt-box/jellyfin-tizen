// Subtitles: their look follows the caption settings of the TV (Settings › Accessibility), when
// the Tizen settings ask for it. jellyfin-web keeps the subtitle appearance of each user in
// localStorage ('<user id>-localplayersubtitleappearance3') and reads it at each playback.

const APPEARANCE_KEY = 'localplayersubtitleappearance3';

// webapis.tvinfo TvInfoMenuKey (by name when the TV gives the enum)
const CAPTION_KEYS = {
    CAPTION_FONT_SIZE_KEY: 2,
    CAPTION_FG_COLOR_KEY: 4,
    CAPTION_BG_COLOR_KEY: 6,
    CAPTION_BG_OPACITY_KEY: 7,
    CAPTION_EDGE_TYPE_KEY: 8
};
type CaptionKey = keyof typeof CAPTION_KEYS;

// TvInfoMenuValue → jellyfin-web: textSize, then the colours (0 is the default of the TV)
const CAPTION_SIZES: Record<number, string> = { 1: 'small', 2: '', 3: 'large', 4: 'extralarge', 5: 'smaller' };
const CAPTION_COLOURS: Record<number, [number, number, number]> = {
    1: [255, 255, 255], 2: [0, 0, 0], 3: [255, 0, 0], 4: [0, 255, 0], 5: [0, 0, 255], 6: [255, 255, 0], 7: [255, 0, 255], 8: [0, 255, 255]
};
// The colours of the text are the ones jellyfin-web lists on a TV: another green would be an empty choice
// in its settings, saved as such
const CAPTION_TEXT_COLOURS: Record<number, string> = { 4: '#008000' };
// Background opacity: solid, flash (solid here), translucent, transparent, default, highly and
// slightly translucent
const CAPTION_OPACITIES: Record<number, number> = { 0: 1, 1: 1, 2: 0.5, 3: 0, 5: 0.25, 6: 0.75 };
const CAPTION_EDGES: Record<number, string> = { 0: 'none', 1: 'raised', 2: 'depressed', 3: 'uniform', 4: '' };

interface SubtitleAppearance {
    textSize?: string;
    textColor?: string;
    textBackground?: string;
    dropShadow?: string;
}

type TvInfo = NonNullable<NonNullable<typeof webapis>['tvinfo']>;

function getTvInfo(): TvInfo | undefined {
    return typeof webapis === 'undefined' ? undefined : webapis?.tvinfo;
}

const captionKey = (tvinfo: TvInfo, name: CaptionKey): number => tvinfo.TvInfoMenuKey?.[name] ?? CAPTION_KEYS[name];

const hex = ([r, g, b]: [number, number, number]): string => '#' + [r, g, b].map((value) => value.toString(16).padStart(2, '0')).join('');

// The appearance of the caption settings of the TV: only what the TV sets (its defaults leave the
// ones of jellyfin-web)
function getTvSubtitleAppearance(tvinfo: TvInfo): SubtitleAppearance {
    const read = (name: CaptionKey): number => tvinfo.getMenuValue(captionKey(tvinfo, name));
    const appearance: SubtitleAppearance = {};

    const size = CAPTION_SIZES[read('CAPTION_FONT_SIZE_KEY')];
    if (size !== undefined) appearance.textSize = size;

    const text = read('CAPTION_FG_COLOR_KEY');
    const colour = CAPTION_COLOURS[text];
    if (colour) appearance.textColor = CAPTION_TEXT_COLOURS[text] ?? hex(colour);

    const opacity = CAPTION_OPACITIES[read('CAPTION_BG_OPACITY_KEY')];
    if (opacity !== undefined) {
        const [r, g, b] = CAPTION_COLOURS[read('CAPTION_BG_COLOR_KEY')] ?? [0, 0, 0];
        appearance.textBackground = opacity === 0 ? 'transparent' : opacity === 1 ? hex([r, g, b]) : `rgba(${r},${g},${b},${opacity})`;
    }

    const edge = CAPTION_EDGES[read('CAPTION_EDGE_TYPE_KEY')];
    if (edge !== undefined) appearance.dropShadow = edge;
    return appearance;
}

// The users of the stored servers (jellyfin-web keeps one appearance per user)
function getStoredUserIds(): string[] {
    try {
        const credentials = JSON.parse(readStorage('jellyfin_credentials') ?? '{}') as { Servers?: { UserId?: string }[] };
        return [...new Set((credentials.Servers ?? []).map((server) => server.UserId).filter((id): id is string => !!id))];
    } catch {
        return [];
    }
}

// The object of a key of localStorage, empty when missing or unreadable
function readStoredObject<T extends object>(key: string): Partial<T> {
    try {
        return (JSON.parse(readStorage(key) ?? '{}') ?? {}) as Partial<T>;
    } catch {
        return {};
    }
}

// What the TV look replaced in the appearance of each user: given back when the option is off
const CAPTIONS_BACKUP_KEY = 'tizen.tvCaptionsBackup';
interface CaptionsBackup {
    applied: SubtitleAppearance;
    // A field that was not set is missing
    replaced: SubtitleAppearance;
}

const appearanceKey = (userId: string): string => userId + '-' + APPEARANCE_KEY;

// The appearance of a user without the TV look: a field changed in Jellyfin since is kept
function getOwnAppearance(userId: string, backup: CaptionsBackup | undefined): SubtitleAppearance {
    const own = readStoredObject<SubtitleAppearance>(appearanceKey(userId));
    for (const field of Object.keys(backup?.applied ?? {}) as (keyof SubtitleAppearance)[]) {
        if (own[field] !== backup?.applied[field]) continue;
        const replaced = backup?.replaced?.[field];
        if (replaced === undefined) delete own[field];
        else own[field] = replaced;
    }
    return own;
}

function restoreCaptions(): void {
    if (readStorage(CAPTIONS_BACKUP_KEY) === null) return;
    const backups = readStoredObject<Record<string, CaptionsBackup>>(CAPTIONS_BACKUP_KEY);
    let restored = true;
    for (const [userId, backup] of Object.entries(backups)) {
        if (!writeStorage(appearanceKey(userId), JSON.stringify(getOwnAppearance(userId, backup)))) restored = false;
    }
    // Kept for the next playback: localStorage is full
    if (!restored) return;
    removeStorage(CAPTIONS_BACKUP_KEY);
    debugLog('[tizen] captions of the TV taken back');
}

// Writes the look of the TV captions into the subtitle appearance of each user, the other settings
// (position, font, weight) kept; the option off, gives back what it replaced
function applyTvCaptions(): void {
    if (!readSetting('tvCaptions')) {
        restoreCaptions();
        return;
    }
    const tvinfo = getTvInfo();
    if (!tvinfo) return;
    try {
        const appearance = getTvSubtitleAppearance(tvinfo);
        const fields = Object.keys(appearance) as (keyof SubtitleAppearance)[];
        const backups = readStoredObject<Record<string, CaptionsBackup>>(CAPTIONS_BACKUP_KEY);
        const looks = getStoredUserIds().map((userId): [string, SubtitleAppearance] => {
            const own = getOwnAppearance(userId, backups[userId]);
            // JSON leaves out the fields that were not set
            backups[userId] = { applied: appearance, replaced: Object.fromEntries(fields.map((field) => [field, own[field]])) };
            return [userId, { ...own, ...appearance }];
        });
        // First: a look is never written without what it replaced
        if (!writeStorage(CAPTIONS_BACKUP_KEY, JSON.stringify(backups))) return;
        for (const [userId, look] of looks) writeStorage(appearanceKey(userId), JSON.stringify(look));
        debugLog('[tizen] captions of the TV applied', appearance);
    } catch (error) {
        console.warn('Cannot read the caption settings of the TV', error);
    }
}

function installCaptions(): void {
    applyTvCaptions();
    // Each playback reads the appearance: a user logged in since the start, or a change of the TV
    // settings or of the option, applies from the next one
    document.addEventListener('loadstart', applyTvCaptions, true);
}
