// Tizen settings: the options of the adapter, in localStorage, and their dialog, opened from a
// "Tizen" entry the adapter adds to the Settings menu of jellyfin-web (#/mypreferencesmenu)

type SettingsLanguage = 'en' | 'fr';
type Label = Record<SettingsLanguage, string>;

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
    label: Label;
    description: Label;
}

interface Choice<T extends string> {
    // A value not in the list (not set, unreadable, from an older version) is the default
    key: string;
    defaultValue: T;
    values: readonly (readonly [value: T, label: Label])[];
    label: Label;
    description?: Label;
}

const TOGGLES: Record<ToggleName, Toggle> = {
    // The key of src/core.ts, set by hand before this dialog: kept as it is
    debug: {
        key: 'tizenDebug',
        defaultValue: false,
        label: { en: 'Debug logs', fr: 'Journaux de débogage' },
        description: {
            en: 'Verbose logs of the Tizen adapter, for the web inspector.',
            fr: "Journaux détaillés de l'adaptateur Tizen, pour l'inspecteur web."
        }
    },
    restartAfterBackground: {
        key: 'tizen.restartAfterBackground',
        defaultValue: true,
        label: { en: 'Restart the playback after a long background', fr: 'Relancer la lecture après une longue mise en arrière-plan' },
        description: {
            en: 'After the delay below in the background, a stream converted by the server is played again from its position. Off: the playback only resumes.',
            fr: 'Après le délai ci-dessous en arrière-plan, un flux converti par le serveur est relu depuis sa position. Désactivé : la lecture reprend seulement.'
        }
    },
    blockScreenSaver: {
        key: 'tizen.blockScreenSaver',
        defaultValue: true,
        label: { en: 'Block the screen saver during the playback', fr: "Bloquer l'économiseur d'écran pendant la lecture" },
        description: {
            en: 'Off: the screen saver is left as the TV sets it, it may start during a playback.',
            fr: "Désactivé : l'économiseur d'écran reste celui de la TV, il peut démarrer pendant une lecture."
        }
    },
    disableHevc: {
        key: 'tizen.disableHevc',
        defaultValue: false,
        label: { en: 'Disable HEVC (H.265)', fr: 'Désactiver HEVC (H.265)' },
        description: {
            en: 'The server converts the HEVC videos to H.264, for files whose HEVC playback fails (more work for the server). From the next playback.',
            fr: 'Le serveur convertit les vidéos HEVC en H.264, pour les fichiers dont la lecture HEVC échoue (plus de travail pour le serveur). À partir de la prochaine lecture.'
        }
    },
    ethernetBitrate: {
        key: 'tizen.ethernetBitrate',
        defaultValue: true,
        label: { en: 'Full quality on Ethernet', fr: 'Qualité maximale en Ethernet' },
        description: {
            en: 'On a wired connection, the quality for the local network is 120 Mbps instead of the bandwidth test of Jellyfin, which often underestimates the network and converts the 4K videos. Only while that quality is left on Auto; Wi-Fi keeps the test. From the next playback.',
            fr: "En connexion filaire, la qualité pour le réseau local est de 120 Mbit/s au lieu du test de débit de Jellyfin, qui sous-estime souvent le réseau et convertit les vidéos 4K. Seulement tant que cette qualité est laissée sur Auto ; le Wi-Fi garde le test. À partir de la prochaine lecture."
        }
    },
    voiceControl: {
        key: 'tizen.voiceControl',
        defaultValue: true,
        label: { en: 'Voice control', fr: 'Commande vocale' },
        description: {
            en: 'The voice assistant of the TV (microphone key) drives the player: play, pause, stop, skip forward or back, go to a position, subtitles, and search. From the next start.',
            fr: "L'assistant vocal de la TV (touche micro) pilote le lecteur : lecture, pause, stop, avance ou recul, aller à une position, sous-titres, et recherche. Au prochain démarrage."
        }
    },
    tvCaptions: {
        key: 'tizen.tvCaptions',
        defaultValue: false,
        label: { en: 'Subtitles with the look of the TV captions', fr: "Sous-titres avec l'apparence de ceux de la TV" },
        description: {
            en: 'The size, colours, background and edge of the subtitles follow the caption settings of the TV (Accessibility). Off: the subtitle settings of Jellyfin. From the next playback.',
            fr: "La taille, les couleurs, le fond et le contour des sous-titres suivent les réglages des sous-titres de la TV (Accessibilité). Désactivé : les réglages de sous-titres de Jellyfin. À partir de la prochaine lecture."
        }
    },
    backHidesApp: {
        key: 'tizen.backHidesApp',
        defaultValue: true,
        label: { en: 'Back on the home screen keeps the app in the background', fr: "Retour sur l'accueil garde l'application en arrière-plan" },
        description: {
            en: 'Quitting with Back (within a second) only hides the app, for an instant return. Off: the app quits. Exit in the menu always quits.',
            fr: "Quitter avec Retour (en moins d'une seconde) masque seulement l'application, pour un retour instantané. Désactivé : l'application se ferme. Quitter dans le menu la ferme toujours."
        }
    }
};

// The actions of a colour key (src/keys.ts)
const COLOUR_KEY_ACTIONS: readonly (readonly [ColourKeyAction, Label])[] = [
    ['subtitles', { en: 'Subtitles', fr: 'Sous-titres' }],
    ['audio', { en: 'Audio track', fr: 'Piste audio' }],
    ['settings', { en: 'Playback settings (speed, quality)', fr: 'Paramètres de lecture (vitesse, qualité)' }],
    ['previousChapter', { en: 'Previous chapter', fr: 'Chapitre précédent' }],
    ['nextChapter', { en: 'Next chapter', fr: 'Chapitre suivant' }],
    ['osd', { en: 'Show the player controls', fr: 'Afficher les commandes du lecteur' }],
    ['search', { en: 'Search', fr: 'Recherche' }],
    ['none', { en: 'None', fr: 'Aucune' }]
];

const colourKey = (defaultValue: ColourKeyAction, key: string, label: Label): Choice<ColourKeyAction> =>
    ({ key: 'tizen.' + key, defaultValue, values: COLOUR_KEY_ACTIONS, label });

const CHOICES: { [N in ChoiceName]: Choice<ChoiceValues[N]> } = {
    // A minute by default: when the server stops a converted stream (src/background.ts)
    restartDelay: {
        key: 'tizen.restartDelay',
        defaultValue: '60000',
        values: [
            ['30000', { en: '30 s', fr: '30 s' }],
            ['60000', { en: '1 min', fr: '1 min' }],
            ['120000', { en: '2 min', fr: '2 min' }],
            ['300000', { en: '5 min', fr: '5 min' }]
        ],
        label: { en: 'Delay before the restart', fr: 'Délai avant la relance' },
        description: {
            en: 'The server stops a converted stream after about a minute in the background: with a longer delay, such a stream may resume at a wrong position.',
            fr: 'Le serveur arrête un flux converti après environ une minute en arrière-plan : avec un délai plus long, ce flux peut reprendre à une mauvaise position.'
        }
    },
    keyRed: colourKey('subtitles', 'keyRed', { en: 'Red key', fr: 'Touche rouge' }),
    keyGreen: colourKey('audio', 'keyGreen', { en: 'Green key', fr: 'Touche verte' }),
    keyYellow: colourKey('settings', 'keyYellow', { en: 'Yellow key', fr: 'Touche jaune' }),
    keyBlue: colourKey('search', 'keyBlue', { en: 'Blue key', fr: 'Touche bleue' }),
    maxVideoResolution: {
        key: 'tizen.maxVideoResolution',
        defaultValue: 'panel',
        values: [
            ['panel', { en: 'Panel (4K on a UHD TV)', fr: 'Écran (4K sur une TV UHD)' }],
            ['1080p', { en: '1080p', fr: '1080p' }]
        ],
        label: { en: 'Video resolution', fr: 'Résolution des vidéos' },
        description: {
            en: 'The resolution given to the server: 1080p plays the 4K videos converted to 1080p (less bandwidth). The TV chooses the resolution of the interface. From the next playback.',
            fr: 'La résolution donnée au serveur : 1080p lit les vidéos 4K converties en 1080p (moins de débit). La TV choisit la résolution de l\'interface. À partir de la prochaine lecture.'
        }
    },
    externalLinks: {
        key: 'tizen.externalLinks',
        defaultValue: 'browser',
        values: [
            ['browser', { en: 'Open in the TV browser', fr: 'Ouvrir dans le navigateur de la TV' }],
            ['ignore', { en: 'Ignore', fr: 'Ignorer' }]
        ],
        label: { en: 'External links', fr: 'Liens externes' },
        description: {
            en: 'Links to other sites (IMDb, TMDB...) in the details of an item. Ignore: nothing opens.',
            fr: "Liens vers d'autres sites (IMDb, TMDB...) dans les détails d'un élément. Ignorer : rien ne s'ouvre."
        }
    }
};

// Dialog order, by section
// after: markup below the options of the section (a button that is not a setting)
const SETTINGS_SECTIONS: readonly { title: Label; note?: Label; names: readonly SettingName[]; after?: (lang: SettingsLanguage) => string }[] = [
    { title: { en: 'Playback', fr: 'Lecture' }, names: ['restartAfterBackground', 'restartDelay', 'blockScreenSaver', 'disableHevc', 'ethernetBitrate'] },
    {
        title: { en: 'Remote control', fr: 'Télécommande' },
        note: {
            en: 'Colour keys: in the video player, Search on every page. CC and MTS stay subtitles and audio track, Tools the playback settings, the Search key the search.',
            fr: 'Touches de couleur : dans le lecteur vidéo, Recherche sur toutes les pages. CC et MTS restent sous-titres et piste audio, Outils les paramètres de lecture, la touche Recherche la recherche.'
        },
        names: ['keyRed', 'keyGreen', 'keyYellow', 'keyBlue', 'backHidesApp', 'voiceControl']
    },
    { title: { en: 'Display', fr: 'Affichage' }, names: ['maxVideoResolution', 'tvCaptions'] },
    { title: { en: 'Advanced', fr: 'Avancé' }, names: ['externalLinks', 'debug'], after: sendLogOption }
];

const isToggle = (name: SettingName): name is ToggleName => Object.hasOwn(TOGGLES, name);

// The values written this session: a localStorage that cannot write keeps them until the restart
const settingValues = new Map<string, string>();

function readValue(key: string): string | null {
    return readStorage(key) ?? settingValues.get(key) ?? null;
}

function writeValue(key: string, value: string): void {
    settingValues.set(key, value);
    writeStorage(key, value);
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
    return (choice.values.some(([known]) => known === value) ? value : choice.defaultValue) as ChoiceValues[N];
}

function writeSetting(name: ToggleName, value: boolean): void {
    writeValue(TOGGLES[name].key, String(value));
    if (name === 'debug') DEBUG = value;
    debugLog('Tizen setting', name, value);
    // A playback that goes on (audio) blocks the screen saver, or not, at once
    if (name === 'blockScreenSaver') refreshScreenSaver();
    // The local quality of jellyfin-web is set or taken back at once
    if (name === 'ethernetBitrate') applyEthernetBitrate();
}

function writeChoice(name: ChoiceName, value: string): void {
    writeValue(CHOICES[name].key, value);
    debugLog('Tizen setting', name, value);
}

// The language of jellyfin-web (its lang attribute), else of the TV
function settingsLanguage(): SettingsLanguage {
    const lang = document.documentElement.getAttribute('lang') || navigator.language || '';
    return /^fr/i.test(lang) ? 'fr' : 'en';
}

const SETTINGS_TEXT: Record<SettingsLanguage, { title: string; close: string }> = {
    en: { title: 'Tizen settings', close: 'Close' },
    fr: { title: 'Paramètres Tizen', close: 'Fermer' }
};

// --- About ----------------------------------------------------------------------------------------

const NOT_AVAILABLE = '—';

const ABOUT_TEXT: Record<SettingsLanguage, { title: string; yes: string; no: string; automatic: string; ethernetDefault: string; keys: (count: number) => string; megabytes: string }> = {
    en: { title: 'About', yes: 'Yes', no: 'No', automatic: 'Auto (bandwidth test)', ethernetDefault: 'Ethernet default', keys: (count) => (count === 1 ? '1 key' : `${count} keys`), megabytes: 'MB' },
    fr: { title: 'À propos', yes: 'Oui', no: 'Non', automatic: 'Auto (test de débit)', ethernetDefault: 'défaut Ethernet', keys: (count) => (count > 1 ? `${count} touches` : `${count} touche`), megabytes: 'Mo' }
};

// Not getPanelScale: Full HD there is also "unknown"
function getPanelName(): string | undefined {
    return getProductInfo((productinfo) => (productinfo.is8KPanelSupported?.() ? '8K'
        : productinfo.isUdPanelSupported?.() ? '4K UHD'
            : productinfo.isUdPanelSupported ? 'Full HD' : undefined));
}

// A value of the TV, or NOT_AVAILABLE when its API is missing or fails
function aboutValue(read: () => string | undefined): string {
    try {
        return read() || NOT_AVAILABLE;
    } catch (error) {
        debugLog('Tizen settings: no about value', error);
        return NOT_AVAILABLE;
    }
}

function getHdrSupport(): boolean | undefined {
    const avinfo = typeof webapis !== 'undefined' ? webapis?.avinfo : undefined;
    return avinfo?.isHdrTvSupport?.();
}

// HEVC Main10 levels (level × 30), highest first: one line gives the highest the TV plays
// instead of a check per level (6.1 on a 2025 4K TV)
const HEVC_LEVELS: readonly number[] = [186, 183, 180, 156, 153, 150, 123, 120];

// Codecs the video element plays, for the diagnostics (canPlayType). DTS and TrueHD are the checks
// of the device profile: shown with ✗, the server converts them
const CODEC_CHECKS: readonly [name: string, types: readonly string[]][] = [
    ['AV1', ['video/mp4; codecs="av01.0.12M.10"']],
    ['VP9', ['video/webm; codecs="vp09.02.51.10"']],
    ['E-AC-3', ['audio/mp4; codecs="ec-3"']],
    ['FLAC', ['audio/mp4; codecs="flac"']],
    ['DTS', DTS_TYPES],
    ['TrueHD', TRUEHD_TYPES]
];

function getCodecSupport(): string {
    const video = document.createElement('video');
    // 'probably' or 'maybe'; some TVs answer 'no' instead of ''
    const plays = (type: string): boolean => !!video.canPlayType(type).replace(/no/, '');
    const hevcLevel = HEVC_LEVELS.find((level) => plays(`video/mp4; codecs="hvc1.2.4.L${level}.B0"`));
    const hevc = hevcLevel ? `HEVC 10-bit L${(hevcLevel / 30).toFixed(1)} ✓` : 'HEVC 10-bit ✗';
    const others = CODEC_CHECKS.map(([name, types]) => name + (types.some(plays) ? ' ✓' : ' ✗'));
    return [hevc, ...others].join(' · ');
}

const AUDIO_OUTPUTS: Record<string, string> = {
    PCM: 'PCM', DOLBY: 'Dolby Digital', DOLBY_DIGITAL_PLUS: 'Dolby Digital Plus', DTS: 'DTS', AAC: 'AAC'
};

function getAudioOutput(): string | undefined {
    const mode = tizen.tvaudiocontrol?.getOutputMode?.();
    return mode ? AUDIO_OUTPUTS[mode] ?? mode : undefined;
}

// The keys slower than a frame (src/diagnostics.ts): "p75 48 ms · max 220 ms · 35 keys"
function describeKeyLatency(lang: SettingsLanguage): string | undefined {
    const latency = getKeyLatency();
    if (!latency) return undefined;
    const keys = ABOUT_TEXT[lang].keys(latency.count);
    return latency.count ? `p75 ${latency.p75} ms · max ${latency.max} ms · ${keys}` : keys;
}

function aboutRows(lang: SettingsLanguage): [label: Label, value: string][] {
    const text = ABOUT_TEXT[lang];
    const userAgent = (pattern: RegExp): string | undefined => pattern.exec(navigator.userAgent)?.[1];
    const resolution = systeminfo ? `${systeminfo.resolutionWidth} × ${systeminfo.resolutionHeight}` : '';
    return [
        // The placeholder of getAppVersion is not a version
        [{ en: 'App version', fr: "Version de l'application" }, aboutValue(() => (AppInfo.appVersion === '0.0.0' ? undefined : AppInfo.appVersion))],
        [{ en: 'Tizen', fr: 'Tizen' }, aboutValue(() => userAgent(/Tizen (\d+(?:\.\d+)?)/))],
        [{ en: 'Chromium', fr: 'Chromium' }, aboutValue(() => userAgent(/\b(\d+\.\d+\.\d+\.\d+)\b/))],
        [{ en: 'TV model', fr: 'Modèle de TV' }, aboutValue(getModel)],
        // The panel is only known with the product info, its resolution after AppHost.init
        [{ en: 'Panel', fr: 'Écran' }, aboutValue(() => [getPanelName(), resolution].filter(Boolean).join(', '))],
        [{ en: 'HDR', fr: 'HDR' }, aboutValue(() => {
            const hdr = getHdrSupport();
            return hdr === undefined ? undefined : hdr ? text.yes : text.no;
        })],
        [{ en: 'Device id', fr: "Identifiant de l'appareil" }, aboutValue(() => (AppInfo.deviceId ? AppInfo.deviceId.slice(0, 8) + '…' : undefined))],
        // Diagnostics
        [{ en: 'Firmware', fr: 'Micrologiciel' }, aboutValue(() => getProductInfo((productinfo) => productinfo.getFirmware?.()))],
        [{ en: 'Audio output', fr: 'Sortie audio' }, aboutValue(getAudioOutput)],
        [{ en: 'Network', fr: 'Réseau' }, aboutValue(getConnectionInfo)],
        [{ en: 'Local quality', fr: 'Qualité locale' }, aboutValue(() => {
            const bitrate = getLocalBitrate();
            if (!bitrate) return text.automatic;
            return [`${bitrate.mbps} Mbps`, bitrate.ethernetDefault ? text.ethernetDefault : ''].filter(Boolean).join(', ');
        })],
        [{ en: 'Codecs', fr: 'Codecs' }, aboutValue(getCodecSupport)],
        // The DOM of jellyfin-web (views kept in memory included) and the blurhash canvases
        [{ en: 'Page', fr: 'Page' }, aboutValue(() => pageStats(lang))],
        // Responsiveness, since the start
        [{ en: 'Keys slower than a frame', fr: "Touches plus lentes qu'une image" }, aboutValue(() => describeKeyLatency(lang))],
        [{ en: 'Long animation frames', fr: "Images d'animation longues" }, aboutValue(() => getLongAnimationFrames()?.toString())],
        [{ en: 'JS memory', fr: 'Mémoire JS' }, aboutValue(() => {
            const heap = getJsHeapSize();
            return heap === undefined ? undefined : `${heap} ${text.megabytes}`;
        })]
    ];
}

const escapeHtml = (value: string): string => value.replace(/[&<>"]/g, (char) => `&#${char.charCodeAt(0)};`);

// --- The entry in the Settings menu ---------------------------------------------------------------

// The React page of jellyfin-web (user/settings): its first section lists the preferences of the
// user (Profile, Display, Home, Playback, Subtitles...), each a LinkButton (a.emby-button)
const PREFERENCES_PAGE_ID = 'myPreferencesMenuPage';
const SETTINGS_ENTRY_CLASS = 'lnkTizenSettings';

// jellyfin-web dispatches viewshow on the page element when it is shown (Page component)
function onViewShow(e: Event): void {
    const page = e.target;
    if (!(page instanceof HTMLElement) || page.id !== PREFERENCES_PAGE_ID) return;
    addSettingsEntry(page);
}

function addSettingsEntry(page: HTMLElement): void {
    // Shown again: the entry is there already
    if (page.querySelector('.' + SETTINGS_ENTRY_CLASS)) return;

    const section = page.querySelector('.verticalSection');
    if (!section?.querySelector('a.listItem-border')) {
        debugLog('Tizen settings: no preferences list in the Settings page');
        return;
    }

    // The markup of the native entries (LinkButton, show-focus on TV)
    const entry = document.createElement('a');
    entry.className = 'emby-button listItem-border show-focus ' + SETTINGS_ENTRY_CLASS;
    entry.setAttribute('href', '#');
    // Styled and focused as the native links, but it opens a dialog
    entry.setAttribute('role', 'button');
    entry.setAttribute('aria-haspopup', 'dialog');
    entry.innerHTML = '<div class="listItem">'
        + '<span class="material-icons listItemIcon listItemIcon-transparent settings_remote" aria-hidden="true"></span>'
        + '<div class="listItemBody"><div class="listItemBodyText">Tizen</div></div>'
        + '</div>';
    entry.addEventListener('click', (click) => {
        // Not the # link: jellyfin-web would navigate
        click.preventDefault();
        click.stopPropagation();
        openSettingsDialog(entry);
    });
    addSettingsStyle();
    section.append(entry);
}

// --- The dialog -----------------------------------------------------------------------------------

interface SettingsDialog {
    container: HTMLElement;
    element: HTMLDialogElement;
    opener: HTMLElement;
    lang: SettingsLanguage;
}

let settingsDialog: SettingsDialog | null = null;

const KEY_LEFT = 37;
const KEY_UP = 38;
const KEY_RIGHT = 39;
const KEY_DOWN = 40;
const KEY_ENTER = 13;
// OK of the remote on a control of the modal <dialog> (top layer): Tizen sends Space, not Enter
const KEY_SPACE = 32;
const KEY_ESCAPE = 27;

const CHOICE_CLASS = 'tizenSettingsChoice';
const SETTINGS_TITLE_ID = 'tizenSettingsTitle';
const STATUS_CLASS = 'tizenSettingsStatus';

// The id of the description of an option: read by the screen reader with the option
const descriptionId = (name: SettingName): string => 'tizenSettingsDescription-' + name;

function toggleOption(name: ToggleName, lang: SettingsLanguage): string {
    const setting = TOGGLES[name];
    return '<div class="checkboxContainer checkboxContainer-withDescription">'
        + '<label class="emby-checkbox-label">'
        + `<input type="checkbox" class="emby-checkbox" data-setting="${name}" aria-describedby="${descriptionId(name)}">`
        + `<span class="checkboxLabel">${setting.label[lang]}</span>`
        + '<span class="checkboxOutline">'
        + '<span class="material-icons checkboxIcon checkboxIcon-checked check" aria-hidden="true"></span>'
        + '<span class="material-icons checkboxIcon checkboxIcon-unchecked" aria-hidden="true"></span>'
        + '</span></label>'
        + `<div class="fieldDescription checkboxFieldDescription" id="${descriptionId(name)}">${setting.description[lang]}</div>`
        + '</div>';
}

// A selector: Left and Right (or Enter, or a click) go through its values
function choiceOption(name: ChoiceName, lang: SettingsLanguage): string {
    const choice: Choice<string> = CHOICES[name];
    const describedBy = choice.description ? ` aria-describedby="${descriptionId(name)}"` : '';
    return '<div class="tizenSettingsChoiceContainer">'
        + `<button type="button" class="${CHOICE_CLASS}" data-setting="${name}"${describedBy}>`
        + `<span class="tizenSettingsChoiceLabel">${choice.label[lang]}</span>`
        + '<span class="tizenSettingsChoiceValue"></span></button>'
        + (choice.description ? `<div class="fieldDescription" id="${descriptionId(name)}">${choice.description[lang]}</div>` : '')
        + '</div>';
}

// The label of the value of a selector
function choiceValueLabel(name: ChoiceName, lang: SettingsLanguage): string {
    const choice: Choice<string> = CHOICES[name];
    const value = readChoice(name);
    return choice.values.find(([known]) => known === value)?.[1][lang] ?? value;
}

// The value between arrows that the screen reader does not read
function showChoice(button: HTMLElement, lang: SettingsLanguage): void {
    const shown = button.querySelector('.tizenSettingsChoiceValue');
    if (!shown) return;
    const arrow = (text: string): HTMLElement => {
        const span = document.createElement('span');
        span.setAttribute('aria-hidden', 'true');
        span.textContent = text;
        return span;
    };
    shown.replaceChildren(arrow('‹ '), choiceValueLabel(button.dataset.setting as ChoiceName, lang), arrow(' ›'));
}

function cycleChoice(button: HTMLElement, step: number, lang: SettingsLanguage): void {
    const name = button.dataset.setting as ChoiceName;
    const values = (CHOICES[name] as Choice<string>).values.map(([value]) => value);
    const index = values.indexOf(readChoice(name));
    // Round: after the last value comes the first one
    writeChoice(name, values[(index + step + values.length) % values.length]!);
    showChoice(button, lang);
    // The new value is announced: the text of the focused button changing may not be
    const status = button.closest('dialog')?.querySelector('.' + STATUS_CLASS);
    if (status) status.textContent = CHOICES[name].label[lang] + ' : ' + choiceValueLabel(name, lang);
}

// --- Diagnostic log (src/diagnostics.ts) ----------------------------------------------------------

const SEND_LOG_CLASS = 'tizenSettingsSendLog';
const SEND_LOG_RESULT_ID = 'tizenSettingsSendLogResult';

const SEND_LOG_TEXT: Record<SettingsLanguage, Record<'label' | 'description' | 'sending' | DiagnosticFailure, string> & { sent: (fileName: string) => string }> = {
    en: {
        label: 'Send the diagnostic log to the server',
        description: 'The last warnings and errors of the app, with the TV model and versions (no password, token nor address of a stream), for the administrator of the server: a file in its log directory (Dashboard, Logs).',
        sending: 'Sending the diagnostic log…',
        sent: (fileName) => `Diagnostic log sent to the server: ${fileName}`,
        signedOut: 'Not sent: sign in to a server first.',
        refused: 'Not sent: the server refuses the logs of the apps (AllowClientLogUpload of its configuration).',
        failed: 'Not sent: the server cannot be reached'
    },
    fr: {
        label: 'Envoyer le journal de diagnostic au serveur',
        description: "Les derniers avertissements et erreurs de l'application, avec le modèle de TV et les versions (ni mot de passe, ni jeton, ni adresse de flux), pour l'administrateur du serveur : un fichier dans son dossier des journaux (Tableau de bord, Journaux).",
        sending: 'Envoi du journal de diagnostic…',
        sent: (fileName) => `Journal de diagnostic envoyé au serveur : ${fileName}`,
        signedOut: "Non envoyé : connectez-vous d'abord à un serveur.",
        refused: "Non envoyé : le serveur refuse les journaux des applications (AllowClientLogUpload de sa configuration).",
        failed: 'Non envoyé : le serveur est injoignable'
    }
};

function sendLogOption(lang: SettingsLanguage): string {
    const text = SEND_LOG_TEXT[lang];
    return '<div class="tizenSettingsChoiceContainer">'
        + `<button type="button" class="${SEND_LOG_CLASS}" aria-describedby="${SEND_LOG_RESULT_ID}">${text.label}</button>`
        + `<div class="fieldDescription" id="${SEND_LOG_RESULT_ID}">${text.description}</div>`
        + '</div>';
}

// The result is shown under the button (in place of its description) and announced
function showSendLogResult(dialog: SettingsDialog, message: string): void {
    const result = dialog.container.querySelector('#' + SEND_LOG_RESULT_ID);
    if (result) result.textContent = message;
    const region = dialog.container.querySelector('.' + STATUS_CLASS);
    if (region) region.textContent = message;
}

// One sending at a time: OK pressed again meanwhile does nothing
let sendingLog = false;

async function sendLogFromDialog(dialog: SettingsDialog): Promise<void> {
    if (sendingLog) return;
    sendingLog = true;
    const text = SEND_LOG_TEXT[dialog.lang];
    showSendLogResult(dialog, text.sending);
    let message: string;
    try {
        message = text.sent(await sendDiagnosticLog());
    } catch (error) {
        const reason = error instanceof DiagnosticSendError ? error.reason : 'failed';
        // The detail of a failure (HTTP status, network error) helps the administrator
        message = reason === 'failed' ? `${text.failed} (${(error as Error).message}).` : text[reason];
        console.warn('Cannot send the diagnostic log', error);
    } finally {
        sendingLog = false;
    }
    showSendLogResult(dialog, message);
}

function aboutSection(lang: SettingsLanguage): string {
    return `<h2 class="sectionTitle tizenSettingsSection">${ABOUT_TEXT[lang].title}</h2>`
        + '<div class="tizenSettingsAbout">'
        + aboutRows(lang).map(([label, value]) => '<div class="tizenSettingsAboutRow">'
            + `<span class="tizenSettingsAboutLabel">${label[lang]}</span>`
            + `<span class="tizenSettingsAboutValue">${escapeHtml(value)}</span></div>`).join('')
        + '</div>';
}

const SETTINGS_STYLE_ID = 'tizenSettingsStyle';

// One stylesheet for the entry and the dialog, added once. The dialog is a native modal <dialog>
// (top layer, page inert, ::backdrop) with the classes of the jellyfin-web dialogs: .dialog sets
// margin:0, the centring of the modal needs margin:auto. The focus ring is an outline in the colour
// of the text (it contrasts with the background in every theme), inside the option (the dialog
// scrolls and would clip it), on a button or a checkbox row that has the focus of the remote
const SETTINGS_STYLE = '.' + SETTINGS_ENTRY_CLASS + '{display:block;margin:0;padding:0}'
    + 'dialog.tizenSettingsDialog{width:90%;max-width:50em;max-height:90%;margin:auto;padding:0;border:0;color:inherit;overflow-y:auto;overscroll-behavior:contain}'
    + '.' + STATUS_CLASS + '{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}'
    // Opening: a fade (and a zoom without reduced motion) of the dialog and its backdrop; it closes at
    // once, removed with its container
    + 'dialog.tizenSettingsDialog{transition:opacity .2s ease-out,transform .2s ease-out}'
    + '@starting-style{dialog.tizenSettingsDialog[open]{opacity:0}}'
    + '@media (prefers-reduced-motion:no-preference){@starting-style{dialog.tizenSettingsDialog[open]{transform:scale(.95)}}}'
    + '.tizenSettingsDialog::backdrop{background-color:rgba(0,0,0,.5);transition:background-color .2s ease-out}'
    + '@starting-style{.tizenSettingsDialog[open]::backdrop{background-color:rgba(0,0,0,0)}}'
    + '.tizenSettingsDialog .formDialogHeaderTitle{margin:1em 1.5em 0;font-size:1.17em}'
    + '.tizenSettingsDialog .dialogContentInner{padding:1em 1.5em}'
    + '.tizenSettingsDialog .emby-checkbox-label:has(:focus-visible),.tizenSettingsDialog button:focus-visible'
    + '{background-color:rgba(255,255,255,.15);outline:.15em solid currentColor;outline-offset:-.15em}'
    + '.tizenSettingsChoice,.' + SEND_LOG_CLASS + '{display:flex;justify-content:space-between;width:100%;padding:.6em .5em;border:0;background:transparent;color:inherit;font:inherit;text-align:left}'
    + '.tizenSettingsChoiceValue{margin-left:1em;white-space:nowrap}'
    + '.tizenSettingsChoiceContainer{margin-bottom:1.2em}'
    + '.tizenSettingsSection{margin:1em 0 .5em}'
    + '.tizenSettingsAboutRow{display:flex;justify-content:space-between;padding:.25em .5em}'
    + '.tizenSettingsAboutValue{margin-left:1em;opacity:.8}';

function addSettingsStyle(): void {
    if (document.getElementById(SETTINGS_STYLE_ID)) return;
    const style = document.createElement('style');
    style.id = SETTINGS_STYLE_ID;
    style.textContent = SETTINGS_STYLE;
    document.head.append(style);
}

// A native modal <dialog> with the classes of the jellyfin-web dialogs and checkboxes (their styles
// only), in a .dialogContainer (the selector of jellyfin-web for an open dialog): the keys are
// handled by onSettingsKeyDown
function openSettingsDialog(opener: HTMLElement): void {
    if (settingsDialog) return;
    const lang = settingsLanguage();
    const text = SETTINGS_TEXT[lang];

    const sections = SETTINGS_SECTIONS.map((section) => `<h2 class="sectionTitle tizenSettingsSection">${section.title[lang]}</h2>`
        + (section.note ? `<div class="fieldDescription tizenSettingsNote">${section.note[lang]}</div>` : '')
        + section.names.map((name) => (isToggle(name) ? toggleOption(name, lang) : choiceOption(name, lang))).join('')
        + (section.after?.(lang) ?? '')).join('');

    const container = document.createElement('div');
    container.className = 'dialogContainer tizenSettings';
    // Its name is its title, the first heading (h1) of the dialog, above the sections (h2)
    container.innerHTML = `<dialog class="focuscontainer dialog formDialog opened tizenSettingsDialog" lang="${lang}" aria-labelledby="${SETTINGS_TITLE_ID}">`
        + `<div class="formDialogHeader"><h1 id="${SETTINGS_TITLE_ID}" class="formDialogHeaderTitle">${text.title}</h1></div>`
        + '<div class="formDialogContent"><div class="dialogContentInner">'
        + sections
        + aboutSection(lang)
        + `<button type="button" class="raised button-cancel block emby-button tizenSettingsClose">${text.close}</button>`
        + `</div></div><div class="${STATUS_CLASS}" role="status"></div></dialog>`;
    const element = container.querySelector('dialog')!;
    // The first option gets the focus when the dialog opens
    container.querySelector('input, button')?.setAttribute('autofocus', '');

    for (const input of Array.from(container.querySelectorAll<HTMLInputElement>('input[data-setting]'))) {
        const name = input.dataset.setting as ToggleName;
        input.checked = readSetting(name);
        // A pointer click toggles the checkbox itself
        input.addEventListener('change', () => writeSetting(name, input.checked));
    }
    for (const button of Array.from(container.querySelectorAll<HTMLElement>('.' + CHOICE_CLASS))) {
        showChoice(button, lang);
        button.addEventListener('click', () => cycleChoice(button, 1, lang));
    }
    container.querySelector('.tizenSettingsClose')?.addEventListener('click', closeSettingsDialog);
    // settingsDialog is set below, before any click
    container.querySelector('.' + SEND_LOG_CLASS)?.addEventListener('click', () => void sendLogFromDialog(settingsDialog!));
    // A close request the keys did not catch (Escape is): closed the same way
    element.addEventListener('cancel', (cancel) => {
        cancel.preventDefault();
        closeSettingsDialog();
    });

    addSettingsStyle();
    document.body.append(container);
    element.showModal();
    settingsDialog = { container, element, opener, lang };
    focusSettingsItem(container.querySelector<HTMLElement>('input, button'));
}

// The dialog scrolls (max-height): the focused option is brought into view
function focusSettingsItem(item: HTMLElement | null | undefined): void {
    if (!item) return;
    item.focus();
    item.scrollIntoView({ block: 'nearest' });
}

function closeSettingsDialog(): void {
    const dialog = settingsDialog;
    if (!dialog) return;
    settingsDialog = null;
    dialog.element.close();
    dialog.container.remove();
    // Not left to the browser: the dialog element is removed with its container
    dialog.opener.focus();
}

// Every key while the dialog is open: Up and Down move the focus, Left and Right change a selector,
// Enter toggles, changes or closes, Back and Escape close; none goes to jellyfin-web or to
// src/keys.ts (Back would leave the page)
function onSettingsKeyDown(e: KeyboardEvent): void {
    const dialog = settingsDialog;
    if (!dialog) return;
    e.preventDefault();
    e.stopImmediatePropagation();

    const items = Array.from(dialog.container.querySelectorAll<HTMLElement>('input, button'));
    const index = items.indexOf(document.activeElement as HTMLElement);
    const focused = items[index];
    const choice = focused?.classList.contains(CHOICE_CLASS) ? focused : undefined;

    const key = e.keyCode;
    if (key === KEY_UP) {
        // The first option from the top, or from outside the dialog: the title and its first
        // section are shown again with it
        focusSettingsItem(items[Math.max(index - 1, 0)]);
        if (index <= 1) dialog.element.scrollTop = 0;
    } else if (key === KEY_DOWN) {
        // None after Close: the focus stays there
        focusSettingsItem(items[index + 1]);
    } else if (key === KEY_LEFT || key === KEY_RIGHT) {
        // On a checkbox or Close: nothing
        if (choice) cycleChoice(choice, key === KEY_RIGHT ? 1 : -1, dialog.lang);
    } else if (key === KEY_ENTER || key === KEY_SPACE) {
        if (focused instanceof HTMLInputElement) {
            focused.checked = !focused.checked;
            writeSetting(focused.dataset.setting as ToggleName, focused.checked);
        } else if (choice) {
            cycleChoice(choice, 1, dialog.lang);
        } else if (focused?.classList.contains(SEND_LOG_CLASS)) {
            void sendLogFromDialog(dialog);
        } else if (focused) {
            closeSettingsDialog();
        }
    } else if (key === KEY_BACK || key === KEY_ESCAPE) {
        closeSettingsDialog();
    }
    // The other keys: nothing
}

function installSettings(): void {
    document.addEventListener('viewshow', onViewShow, true);
    // Installed before src/keys.ts: an open dialog takes the keys first
    window.addEventListener('keydown', onSettingsKeyDown, true);
}
