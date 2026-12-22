// Tizen settings: the options of the adapter, in localStorage, and their dialog, opened from a
// "Tizen" entry the adapter adds to the Settings menu of jellyfin-web (#/mypreferencesmenu)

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

// Dialog order, by section
// after: markup below the options of the section (a button that is not a setting)
const SETTINGS_SECTIONS: readonly { name: keyof Texts['sections']; names: readonly SettingName[]; after?: (text: Texts) => string }[] = [
    { name: 'playback', names: ['restartAfterBackground', 'restartDelay', 'blockScreenSaver', 'disableHevc', 'ethernetBitrate'] },
    { name: 'remote', names: ['keyRed', 'keyGreen', 'keyYellow', 'keyBlue', 'backHidesApp', 'voiceControl'] },
    { name: 'display', names: ['maxVideoResolution', 'tvCaptions'] },
    { name: 'advanced', names: ['externalLinks', 'debug'], after: sendLogOption }
];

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

// --- About ----------------------------------------------------------------------------------------

const NOT_AVAILABLE = '—';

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
    const avinfo = typeof webapis === 'undefined' ? undefined : webapis?.avinfo;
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
function describeKeyLatency(text: Texts['about']): string | undefined {
    const latency = getKeyLatency();
    if (!latency) return undefined;
    const keys = text.keys(latency.count);
    return latency.count ? `p75 ${latency.p75} ms · max ${latency.max} ms · ${keys}` : keys;
}

function aboutRows(text: Texts['about']): [label: string, value: string][] {
    const userAgent = (pattern: RegExp): string | undefined => pattern.exec(navigator.userAgent)?.[1];
    const resolution = systeminfo ? `${systeminfo.resolutionWidth} × ${systeminfo.resolutionHeight}` : '';
    return [
        // The placeholder of getAppVersion is not a version
        [text.appVersion, aboutValue(() => (AppInfo.appVersion === '0.0.0' ? undefined : AppInfo.appVersion))],
        [text.tizen, aboutValue(() => userAgent(/Tizen (\d+(?:\.\d+)?)/))],
        [text.chromium, aboutValue(() => userAgent(/\b(\d+\.\d+\.\d+\.\d+)\b/))],
        [text.model, aboutValue(getModel)],
        // The panel is only known with the product info, its resolution after AppHost.init
        [text.panel, aboutValue(() => [getPanelName(), resolution].filter(Boolean).join(', '))],
        [text.hdr, aboutValue(() => {
            const hdr = getHdrSupport();
            return hdr === undefined ? undefined : hdr ? text.yes : text.no;
        })],
        [text.deviceId, aboutValue(() => (AppInfo.deviceId ? AppInfo.deviceId.slice(0, 8) + '…' : undefined))],
        // Diagnostics
        [text.firmware, aboutValue(() => getProductInfo((productinfo) => productinfo.getFirmware?.()))],
        [text.audioOutput, aboutValue(getAudioOutput)],
        [text.network, aboutValue(getConnectionInfo)],
        [text.localQuality, aboutValue(() => {
            const bitrate = getLocalBitrate();
            if (!bitrate) return text.automatic;
            return [text.megabits(bitrate.mbps), bitrate.ethernetDefault ? text.ethernetDefault : ''].filter(Boolean).join(', ');
        })],
        [text.codecs, aboutValue(getCodecSupport)],
        // The DOM of jellyfin-web (views kept in memory included) and the blurhash canvases
        [text.page, aboutValue(() => pageStats(text))],
        // Responsiveness, since the start
        [text.keyLatency, aboutValue(() => describeKeyLatency(text))],
        [text.longFrames, aboutValue(() => getLongAnimationFrames()?.toString())],
        [text.jsMemory, aboutValue(() => {
            const heap = getJsHeapSize();
            return heap === undefined ? undefined : `${heap} ${text.megabytes}`;
        })]
    ];
}

const escapeHtml = (value: string): string => value.replaceAll(/[&<>"]/g, (char) => `&#${char.codePointAt(0)};`);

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
        + `<div class="listItemBody"><div class="listItemBodyText">${texts().settings.entry}</div></div>`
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
    lang: Language;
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

function toggleOption(name: ToggleName, text: Texts): string {
    const setting = text.toggles[name];
    return '<div class="checkboxContainer checkboxContainer-withDescription">'
        + '<label class="emby-checkbox-label">'
        + `<input type="checkbox" class="emby-checkbox" data-setting="${name}" aria-describedby="${descriptionId(name)}">`
        + `<span class="checkboxLabel">${setting.label}</span>`
        + '<span class="checkboxOutline">'
        + '<span class="material-icons checkboxIcon checkboxIcon-checked check" aria-hidden="true"></span>'
        + '<span class="material-icons checkboxIcon checkboxIcon-unchecked" aria-hidden="true"></span>'
        + '</span></label>'
        + `<div class="fieldDescription checkboxFieldDescription" id="${descriptionId(name)}">${setting.description}</div>`
        + '</div>';
}

// A selector: Left and Right (or Enter, or a click) go through its values
function choiceOption(name: ChoiceName, text: Texts): string {
    const option: OptionText = text.choices[name];
    const describedBy = option.description ? ` aria-describedby="${descriptionId(name)}"` : '';
    return '<div class="tizenSettingsChoiceContainer">'
        + `<button type="button" class="${CHOICE_CLASS}" data-setting="${name}"${describedBy}>`
        + `<span class="tizenSettingsChoiceLabel">${option.label}</span>`
        + '<span class="tizenSettingsChoiceValue"></span></button>'
        + (option.description ? `<div class="fieldDescription" id="${descriptionId(name)}">${option.description}</div>` : '')
        + '</div>';
}

// The label of the value of a selector
function choiceValueLabel(name: ChoiceName, text: Texts): string {
    const choice: Choice<string> = CHOICES[name];
    const value = readChoice(name);
    return choice.labels(text)[value] ?? value;
}

// The value between arrows that the screen reader does not read
function showChoice(button: HTMLElement, text: Texts): void {
    const shown = button.querySelector('.tizenSettingsChoiceValue');
    if (!shown) return;
    const arrow = (symbol: string): HTMLElement => {
        const span = document.createElement('span');
        span.setAttribute('aria-hidden', 'true');
        span.textContent = symbol;
        return span;
    };
    shown.replaceChildren(arrow('‹ '), choiceValueLabel(button.dataset.setting as ChoiceName, text), arrow(' ›'));
}

function cycleChoice(button: HTMLElement, step: number, text: Texts): void {
    const name = button.dataset.setting as ChoiceName;
    const values: readonly string[] = CHOICES[name].values;
    const index = values.indexOf(readChoice(name));
    // Round: after the last value comes the first one
    writeChoice(name, values[(index + step + values.length) % values.length]!);
    showChoice(button, text);
    // The new value is announced: the text of the focused button changing may not be
    const status = button.closest('dialog')?.querySelector('.' + STATUS_CLASS);
    if (status) status.textContent = text.settings.announce(text.choices[name].label, choiceValueLabel(name, text));
}

// --- Diagnostic log (src/diagnostics.ts) ----------------------------------------------------------

const SEND_LOG_CLASS = 'tizenSettingsSendLog';
const SEND_LOG_RESULT_ID = 'tizenSettingsSendLogResult';

function sendLogOption(text: Texts): string {
    return '<div class="tizenSettingsChoiceContainer">'
        + `<button type="button" class="${SEND_LOG_CLASS}" aria-describedby="${SEND_LOG_RESULT_ID}">${text.sendLog.label}</button>`
        + `<div class="fieldDescription" id="${SEND_LOG_RESULT_ID}">${text.sendLog.description}</div>`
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
    const text = texts(dialog.lang).sendLog;
    showSendLogResult(dialog, text.sending);
    let message: string;
    try {
        message = text.sent(await sendDiagnosticLog());
    } catch (error) {
        const reason = error instanceof DiagnosticSendError ? error.reason : 'failed';
        message = reason === 'failed' ? text.failed((error as Error).message) : text[reason];
        console.warn('Cannot send the diagnostic log', error);
    } finally {
        sendingLog = false;
    }
    showSendLogResult(dialog, message);
}

function aboutSection(text: Texts['about']): string {
    return `<h2 class="sectionTitle tizenSettingsSection">${text.title}</h2>`
        + '<div class="tizenSettingsAbout">'
        + aboutRows(text).map(([label, value]) => '<div class="tizenSettingsAboutRow">'
            + `<span class="tizenSettingsAboutLabel">${label}</span>`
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
    const lang = textLanguage();
    const text = texts(lang);

    const sections = SETTINGS_SECTIONS.map((section) => {
        const heading: SectionText = text.sections[section.name];
        return `<h2 class="sectionTitle tizenSettingsSection">${heading.title}</h2>`
            + (heading.note ? `<div class="fieldDescription tizenSettingsNote">${heading.note}</div>` : '')
            + section.names.map((name) => (isToggle(name) ? toggleOption(name, text) : choiceOption(name, text))).join('')
            + (section.after?.(text) ?? '');
    }).join('');

    const container = document.createElement('div');
    container.className = 'dialogContainer tizenSettings';
    // Its name is its title, the first heading (h1) of the dialog, above the sections (h2)
    container.innerHTML = `<dialog class="focuscontainer dialog formDialog opened tizenSettingsDialog" lang="${lang}" aria-labelledby="${SETTINGS_TITLE_ID}">`
        + `<div class="formDialogHeader"><h1 id="${SETTINGS_TITLE_ID}" class="formDialogHeaderTitle">${text.settings.title}</h1></div>`
        + '<div class="formDialogContent"><div class="dialogContentInner">'
        + sections
        + aboutSection(text.about)
        + `<button type="button" class="raised button-cancel block emby-button tizenSettingsClose">${text.settings.close}</button>`
        + `</div></div><div class="${STATUS_CLASS}" role="status"></div></dialog>`;
    const element = container.querySelector('dialog')!;
    // The first option gets the focus when the dialog opens
    container.querySelector('input, button')?.setAttribute('autofocus', '');

    for (const input of container.querySelectorAll<HTMLInputElement>('input[data-setting]')) {
        const name = input.dataset.setting as ToggleName;
        input.checked = readSetting(name);
        // A pointer click toggles the checkbox itself
        input.addEventListener('change', () => writeSetting(name, input.checked));
    }
    for (const button of container.querySelectorAll<HTMLElement>('.' + CHOICE_CLASS)) {
        showChoice(button, text);
        button.addEventListener('click', () => cycleChoice(button, 1, text));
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

// The key that closed the dialog, until another press: held, its repeats are not for the page
let settingsCloseKey: number | undefined;

// Every key while the dialog is open: Up and Down move the focus, Left and Right change a selector,
// Enter toggles, changes or closes, Back and Escape close; none goes to jellyfin-web or to
// src/keys.ts (Back would leave the page)
function onSettingsKeyDown(e: KeyboardEvent): void {
    const dialog = settingsDialog;
    const closing = e.repeat && e.keyCode === settingsCloseKey;
    if (!closing) settingsCloseKey = undefined;
    if (!dialog && !closing) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    // OK and Back act once per press: also OK held on the entry that opened the dialog
    if (!dialog || (e.repeat && [KEY_ENTER, KEY_SPACE, KEY_BACK, KEY_ESCAPE].includes(e.keyCode))) return;

    const items = [...dialog.container.querySelectorAll<HTMLElement>('input, button')];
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
        if (choice) cycleChoice(choice, key === KEY_RIGHT ? 1 : -1, texts(dialog.lang));
    } else if (key === KEY_ENTER || key === KEY_SPACE) {
        if (focused instanceof HTMLInputElement) {
            focused.checked = !focused.checked;
            writeSetting(focused.dataset.setting as ToggleName, focused.checked);
        } else if (choice) {
            cycleChoice(choice, 1, texts(dialog.lang));
        } else if (focused?.classList.contains(SEND_LOG_CLASS)) {
            void sendLogFromDialog(dialog);
        } else if (focused) {
            settingsCloseKey = key;
            closeSettingsDialog();
        }
    } else if (key === KEY_BACK || key === KEY_ESCAPE) {
        settingsCloseKey = key;
        closeSettingsDialog();
    }
    // The other keys: nothing
}

function installSettings(): void {
    document.addEventListener('viewshow', onViewShow, true);
    // Installed before src/keys.ts: an open dialog takes the keys first
    window.addEventListener('keydown', onSettingsKeyDown, true);
}
