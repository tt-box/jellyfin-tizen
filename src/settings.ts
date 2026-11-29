// Tizen settings: the options of the adapter, in localStorage, and their dialog, opened from a
// "Tizen" entry the adapter adds to the Settings menu of jellyfin-web (#/mypreferencesmenu)

type SettingName = 'debug' | 'restartAfterBackground' | 'backHidesApp';
type SettingsLanguage = 'en' | 'fr';

interface Setting {
    // 'true' or 'false' in localStorage: anything else (not set, unreadable) is the default
    key: string;
    defaultValue: boolean;
    label: Record<SettingsLanguage, string>;
    description: Record<SettingsLanguage, string>;
}

const SETTINGS: Record<SettingName, Setting> = {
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
            en: 'After more than a minute in the background, a stream converted by the server is played again from its position. Off: the playback only resumes.',
            fr: "Après plus d'une minute en arrière-plan, un flux converti par le serveur est relu depuis sa position. Désactivé : la lecture reprend seulement."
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

// Dialog order
const SETTING_NAMES: readonly SettingName[] = ['debug', 'restartAfterBackground', 'backHidesApp'];

function readSetting(name: SettingName): boolean {
    const setting = SETTINGS[name];
    const value = readStorage(setting.key);
    if (value === 'true') return true;
    if (value === 'false') return false;
    return setting.defaultValue;
}

// The debug logs change at once, the other settings are read when they are used
function writeSetting(name: SettingName, value: boolean): void {
    writeStorage(SETTINGS[name].key, String(value));
    if (name === 'debug') DEBUG = value;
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
    entry.setAttribute('style', 'display:block;margin:0;padding:0');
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
    section.append(entry);
}

// --- The dialog -----------------------------------------------------------------------------------

interface SettingsDialog {
    backdrop: HTMLElement;
    container: HTMLElement;
    opener: HTMLElement;
}

let settingsDialog: SettingsDialog | null = null;

const KEY_UP = 38;
const KEY_DOWN = 40;
const KEY_ENTER = 13;
const KEY_ESCAPE = 27;

function settingOption(name: SettingName, lang: SettingsLanguage): string {
    const setting = SETTINGS[name];
    return '<div class="checkboxContainer checkboxContainer-withDescription">'
        + '<label class="emby-checkbox-label">'
        + `<input type="checkbox" class="emby-checkbox" data-setting="${name}">`
        + `<span class="checkboxLabel">${setting.label[lang]}</span>`
        + '<span class="checkboxOutline">'
        + '<span class="material-icons checkboxIcon checkboxIcon-checked check" aria-hidden="true"></span>'
        + '<span class="material-icons checkboxIcon checkboxIcon-unchecked" aria-hidden="true"></span>'
        + '</span></label>'
        + `<div class="fieldDescription checkboxFieldDescription">${setting.description[lang]}</div>`
        + '</div>';
}

// Plain DOM with the classes of the jellyfin-web dialogs and checkboxes (their styles only): the
// keys are handled by onSettingsKeyDown
function openSettingsDialog(opener: HTMLElement): void {
    if (settingsDialog) return;
    const lang = settingsLanguage();
    const text = SETTINGS_TEXT[lang];

    const backdrop = document.createElement('div');
    backdrop.className = 'dialogBackdrop dialogBackdropOpened tizenSettingsBackdrop';
    const container = document.createElement('div');
    container.className = 'dialogContainer tizenSettings';
    container.innerHTML = '<style>.tizenSettingsDialog .emby-checkbox-label:focus-within,.tizenSettingsDialog .tizenSettingsClose:focus'
        + '{background-color:rgba(255,255,255,.15)}</style>'
        + '<div class="focuscontainer dialog formDialog opened tizenSettingsDialog" role="dialog" aria-modal="true"'
        + ' style="width:90%;max-width:50em;max-height:90%;overflow-y:auto">'
        + `<div class="formDialogHeader"><h3 class="formDialogHeaderTitle" style="margin:1em 1.5em 0">${text.title}</h3></div>`
        + '<div class="formDialogContent"><div class="dialogContentInner" style="padding:1em 1.5em">'
        + SETTING_NAMES.map((name) => settingOption(name, lang)).join('')
        + `<button type="button" class="raised button-cancel block emby-button tizenSettingsClose">${text.close}</button>`
        + '</div></div></div>';

    for (const input of Array.from(container.querySelectorAll<HTMLInputElement>('input[data-setting]'))) {
        const name = input.dataset.setting as SettingName;
        input.checked = readSetting(name);
        // A pointer click toggles the checkbox itself
        input.addEventListener('change', () => writeSetting(name, input.checked));
    }
    container.querySelector('.tizenSettingsClose')?.addEventListener('click', closeSettingsDialog);

    document.body.append(backdrop, container);
    settingsDialog = { backdrop, container, opener };
    container.querySelector<HTMLElement>('input')?.focus();
}

function closeSettingsDialog(): void {
    const dialog = settingsDialog;
    if (!dialog) return;
    settingsDialog = null;
    dialog.container.remove();
    dialog.backdrop.remove();
    dialog.opener.focus();
}

// Every key while the dialog is open: Up and Down move the focus, Enter toggles or closes, Back and
// Escape close; none goes to jellyfin-web or to src/keys.ts (Back would leave the page)
function onSettingsKeyDown(e: KeyboardEvent): void {
    const dialog = settingsDialog;
    if (!dialog) return;
    e.preventDefault();
    e.stopImmediatePropagation();

    const items = Array.from(dialog.container.querySelectorAll<HTMLElement>('input, button'));
    const index = items.indexOf(document.activeElement as HTMLElement);
    const focused = items[index];

    const key = e.keyCode;
    if (key === KEY_UP) {
        // The first option from the top, or from outside the dialog
        items[Math.max(index - 1, 0)]?.focus();
    } else if (key === KEY_DOWN) {
        // None after Close: the focus stays there
        items[index + 1]?.focus();
    } else if (key === KEY_ENTER) {
        if (focused instanceof HTMLInputElement) {
            focused.checked = !focused.checked;
            writeSetting(focused.dataset.setting as SettingName, focused.checked);
        } else if (focused) {
            closeSettingsDialog();
        }
    } else if (key === KEY_BACK || key === KEY_ESCAPE) {
        closeSettingsDialog();
    }
    // Left, Right and the other keys: nothing
}

function installSettings(): void {
    document.addEventListener('viewshow', onViewShow, true);
    // Installed before src/keys.ts: an open dialog takes the keys first
    window.addEventListener('keydown', onSettingsKeyDown, true);
}
