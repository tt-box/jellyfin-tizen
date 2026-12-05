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
    return typeof webapis !== 'undefined' ? webapis?.tvinfo : undefined;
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

    const colour = CAPTION_COLOURS[read('CAPTION_FG_COLOR_KEY')];
    if (colour) appearance.textColor = hex(colour);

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

// Writes the look of the TV captions into the subtitle appearance of each user, the other settings
// (position, font, weight) kept
function applyTvCaptions(): void {
    if (!readSetting('tvCaptions')) return;
    const tvinfo = getTvInfo();
    if (!tvinfo) return;
    try {
        const appearance = getTvSubtitleAppearance(tvinfo);
        for (const userId of getStoredUserIds()) {
            const key = userId + '-' + APPEARANCE_KEY;
            let current: Record<string, unknown> = {};
            try {
                current = JSON.parse(readStorage(key) ?? '{}') as Record<string, unknown>;
            } catch {
                // Unreadable: replaced
            }
            writeStorage(key, JSON.stringify({ ...current, ...appearance }));
        }
        debugLog('[tizen] captions of the TV applied', appearance);
    } catch (error) {
        console.warn('Cannot read the caption settings of the TV', error);
    }
}

function installCaptions(): void {
    applyTvCaptions();
    // Each playback reads the appearance: a user logged in since the start, or a change of the TV
    // settings, applies from the next one
    document.addEventListener('loadstart', applyTvCaptions, true);
}
