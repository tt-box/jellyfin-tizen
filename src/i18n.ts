// The texts of the adapter shown on the TV (its settings dialog, its messages), not those of
// jellyfin-web, which has its own translations. One catalog per language: English is the
// reference (its shape is the one every other catalog must have) and the fallback. Adding a
// language is adding its catalog to TEXTS; the debug logs and console warnings stay in English.

// A setting of the dialog: its label, and the description below it (not every selector has one)
interface OptionText {
    label: string;
    description?: string;
}

// A section of the dialog: its title, and the note below it
interface SectionText {
    title: string;
    note?: string;
}

const TEXTS_EN = {
    settings: {
        // The entry of the Settings page of jellyfin-web: the name of the platform
        entry: 'Tizen',
        title: 'Tizen settings',
        close: 'Close',
        // The new value of a selector, announced by the screen reader
        announce: (label: string, value: string): string => label + ': ' + value
    },
    sections: {
        playback: { title: 'Playback' },
        remote: {
            title: 'Remote control',
            note: 'Colour keys: in the video player, Search on every page. CC and MTS stay subtitles and audio track, Tools the playback settings, the Search key the search.'
        },
        display: { title: 'Display' },
        advanced: { title: 'Advanced' }
    } satisfies Record<string, SectionText>,
    toggles: {
        debug: {
            label: 'Debug logs',
            description: 'Verbose logs of the Tizen adapter, for the web inspector.'
        },
        restartAfterBackground: {
            label: 'Restart the playback after a long background',
            description: 'After the delay below in the background, a stream converted by the server is played again from its position. Off: the playback only resumes.'
        },
        blockScreenSaver: {
            label: 'Block the screen saver during the playback',
            description: 'Off: the screen saver is left as the TV sets it, it may start during a playback.'
        },
        disableHevc: {
            label: 'Disable HEVC (H.265)',
            description: 'The server converts the HEVC videos to H.264, for files whose HEVC playback fails (more work for the server). From the next playback.'
        },
        ethernetBitrate: {
            label: 'Full quality on Ethernet',
            description: 'On a wired connection, the quality for the local network is 120 Mbps instead of the bandwidth test of Jellyfin, which often underestimates the network and converts the 4K videos. Only while that quality is left on Auto; Wi-Fi keeps the test. From the next playback.'
        },
        voiceControl: {
            label: 'Voice control',
            description: 'The voice assistant of the TV (microphone key) drives the player: play, pause, stop, skip forward or back, go to a position, next or previous episode or chapter, subtitles. It also opens a card on the screen, by its title or its position, and searches. From the next start.'
        },
        tvCaptions: {
            label: 'Subtitles with the look of the TV captions',
            description: 'The size, colours, background and edge of the subtitles follow the caption settings of the TV (Accessibility). Off: the subtitle settings of Jellyfin. From the next playback.'
        },
        backHidesApp: {
            label: 'Back on the home screen keeps the app in the background',
            description: 'Quitting with Back only hides the app, for an instant return. Off: the app quits. Exit in the menu always quits.'
        }
    } satisfies Record<ToggleName, Required<OptionText>>,
    choices: {
        restartDelay: {
            label: 'Delay before the restart',
            description: 'The server stops a converted stream after about a minute in the background: with a longer delay, such a stream may resume at a wrong position.'
        },
        keyRed: { label: 'Red key' },
        keyGreen: { label: 'Green key' },
        keyYellow: { label: 'Yellow key' },
        keyBlue: { label: 'Blue key' },
        maxVideoResolution: {
            label: 'Video resolution',
            description: 'The resolution given to the server: 1080p plays the 4K videos converted to 1080p (less bandwidth). The TV chooses the resolution of the interface. From the next playback.'
        },
        externalLinks: {
            label: 'External links',
            description: 'Links to other sites (IMDb, TMDB...) in the details of an item. Ignore: nothing opens.'
        }
    } satisfies Record<ChoiceName, OptionText>,
    // The labels of the values of the selectors
    values: {
        restartDelay: { '30000': '30 s', '60000': '1 min', '120000': '2 min', '300000': '5 min' },
        // The actions of a colour key (src/keys.ts)
        colourKey: {
            subtitles: 'Subtitles',
            audio: 'Audio track',
            settings: 'Playback settings (speed, quality)',
            previousChapter: 'Previous chapter',
            nextChapter: 'Next chapter',
            osd: 'Show the player controls',
            search: 'Search',
            none: 'None'
        },
        maxVideoResolution: { panel: 'Panel (4K on a UHD TV)', '1080p': '1080p' },
        externalLinks: { browser: 'Open in the TV browser', ignore: 'Ignore' }
    },
    sendLog: {
        label: 'Send the diagnostic log to the server',
        description: 'The last warnings and errors of the app, with the TV model and versions (no password, token nor address of a stream), for the administrator of the server: a file in its log directory (Dashboard, Logs).',
        sending: 'Sending the diagnostic log…',
        sent: (fileName: string): string => `Diagnostic log sent to the server: ${fileName}`,
        signedOut: 'Not sent: sign in to a server first.',
        refused: 'Not sent: the server refuses the logs of the apps (AllowClientLogUpload of its configuration).',
        // The detail (HTTP status, network error) helps the administrator
        failed: (detail: string): string => `Not sent: the server cannot be reached (${detail}).`
    },
    about: {
        title: 'About',
        yes: 'Yes',
        no: 'No',
        appVersion: 'App version',
        tizen: 'Tizen',
        chromium: 'Chromium',
        model: 'TV model',
        panel: 'Panel',
        hdr: 'HDR',
        deviceId: 'Device id',
        firmware: 'Firmware',
        audioOutput: 'Audio output',
        network: 'Network',
        localQuality: 'Local quality',
        codecs: 'Codecs',
        page: 'Page',
        keyLatency: 'Keys slower than a frame',
        longFrames: 'Long animation frames',
        jsMemory: 'JS memory',
        // The local quality chosen by the bandwidth test of jellyfin-web, or the one of the adapter
        automatic: 'Auto (bandwidth test)',
        // The maximum of the local quality, in the number format of the language
        megabits: (value: number): string => `${value} Mbps`,
        ethernetDefault: 'Ethernet default',
        keys: (count: number): string => (count === 1 ? '1 key' : `${count} keys`),
        megabytes: 'MB',
        // The elements of the page, the blurhash canvases still in it and the removed ones (src/blurhash.ts)
        pageStats: (elements: number, canvases: number, removed: number): string =>
            `${elements} element${elements === 1 ? '' : 's'}, ${canvases} blurhash canvas${canvases === 1 ? '' : 'es'} (${removed} removed)`
    },
    background: {
        // "Playback restarted at 1:02:03": the new stream starts after a few seconds of loading
        waiting: 'Restarting the playback, waiting for the server…',
        failed: 'The server does not answer: press Play to try again',
        restarted: (position: string): string => 'Playback restarted at ' + position
    },
    segments: {
        // What the message calls each segment type the Green key skips
        skip: {
            Intro: 'Skip intro',
            Outro: 'Skip credits',
            Recap: 'Skip recap',
            Preview: 'Skip preview',
            Commercial: 'Skip commercial'
        } satisfies Record<SegmentType, string>,
        // "Skip intro: Green key"
        message: (skip: string): string => skip + ': Green key'
    },
    channels: {
        // A channel number typed that the server does not have
        none: (number: string): string => 'No channel ' + number,
        // The server refused it, or did not deliver it to the app
        failed: 'The channel cannot be played, try again'
    },
    stats: {
        title: 'Playback statistics',
        method: 'Play method',
        reasons: 'Conversion reasons',
        source: 'Source',
        stream: 'Stream',
        bitrate: 'Bitrate',
        decoded: 'Decoded',
        frames: 'Dropped frames',
        buffer: 'Buffer ahead',
        // A stream the server keeps as it is when it converts the other one
        copy: 'copied',
        // The share of dropped frames, the bitrate and the buffer, in the number format of the language
        percent: (value: number): string => `${value.toFixed(2)}%`,
        megabits: (value: number): string => `${value.toFixed(1)} Mb/s`,
        seconds: (value: number): string => `${value.toFixed(1)} s`,
        methods: { DirectPlay: 'Direct play', DirectStream: 'Direct stream (remux)', Transcode: 'Transcode' }
    } satisfies Record<StatsRow, string> & Record<string, unknown>,
    youtube: {
        // The errors of YouTube jellyfin-web does not know: 152 and 153 refuse the embedded player
        // (153: the app is not identified), any other one is a failure
        refused: (code: number): string => `YouTube does not let the app play this trailer (error ${code}).`,
        failed: (code: string): string => `YouTube cannot play this trailer (error ${code}).`,
        unavailable: 'The player of the YouTube trailers did not start.'
    }
};

// The shape of every catalog: a missing or extra text is a type error
type Texts = typeof TEXTS_EN;

const TEXTS_FR: Texts = {
    settings: {
        entry: 'Tizen',
        title: 'Paramètres Tizen',
        close: 'Fermer',
        announce: (label, value) => label + ' : ' + value
    },
    sections: {
        playback: { title: 'Lecture' },
        remote: {
            title: 'Télécommande',
            note: 'Touches de couleur : dans le lecteur vidéo, Recherche sur toutes les pages. CC et MTS restent sous-titres et piste audio, Outils les paramètres de lecture, la touche Recherche la recherche.'
        },
        display: { title: 'Affichage' },
        advanced: { title: 'Avancé' }
    },
    toggles: {
        debug: {
            label: 'Journaux de débogage',
            description: "Journaux détaillés de l'adaptateur Tizen, pour l'inspecteur web."
        },
        restartAfterBackground: {
            label: 'Relancer la lecture après une longue mise en arrière-plan',
            description: 'Après le délai ci-dessous en arrière-plan, un flux converti par le serveur est relu depuis sa position. Désactivé : la lecture reprend seulement.'
        },
        blockScreenSaver: {
            label: "Bloquer l'économiseur d'écran pendant la lecture",
            description: "Désactivé : l'économiseur d'écran reste celui de la TV, il peut démarrer pendant une lecture."
        },
        disableHevc: {
            label: 'Désactiver HEVC (H.265)',
            description: 'Le serveur convertit les vidéos HEVC en H.264, pour les fichiers dont la lecture HEVC échoue (plus de travail pour le serveur). À partir de la prochaine lecture.'
        },
        ethernetBitrate: {
            label: 'Qualité maximale en Ethernet',
            description: "En connexion filaire, la qualité pour le réseau local est de 120 Mbit/s au lieu du test de débit de Jellyfin, qui sous-estime souvent le réseau et convertit les vidéos 4K. Seulement tant que cette qualité est laissée sur Auto ; le Wi-Fi garde le test. À partir de la prochaine lecture."
        },
        voiceControl: {
            label: 'Commande vocale',
            description: "L'assistant vocal de la TV (touche micro) pilote le lecteur : lecture, pause, stop, avance ou recul, aller à une position, épisode ou chapitre suivant ou précédent, sous-titres. Il ouvre aussi une carte à l'écran, par son titre ou sa position, et lance une recherche. Au prochain démarrage."
        },
        tvCaptions: {
            label: "Sous-titres avec l'apparence de ceux de la TV",
            description: 'La taille, les couleurs, le fond et le contour des sous-titres suivent les réglages des sous-titres de la TV (Accessibilité). Désactivé : les réglages de sous-titres de Jellyfin. À partir de la prochaine lecture.'
        },
        backHidesApp: {
            label: "Retour sur l'accueil garde l'application en arrière-plan",
            description: "Quitter avec Retour masque seulement l'application, pour un retour instantané. Désactivé : l'application se ferme. Quitter dans le menu la ferme toujours."
        }
    },
    choices: {
        restartDelay: {
            label: 'Délai avant la relance',
            description: 'Le serveur arrête un flux converti après environ une minute en arrière-plan : avec un délai plus long, ce flux peut reprendre à une mauvaise position.'
        },
        keyRed: { label: 'Touche rouge' },
        keyGreen: { label: 'Touche verte' },
        keyYellow: { label: 'Touche jaune' },
        keyBlue: { label: 'Touche bleue' },
        maxVideoResolution: {
            label: 'Résolution des vidéos',
            description: "La résolution donnée au serveur : 1080p lit les vidéos 4K converties en 1080p (moins de débit). La TV choisit la résolution de l'interface. À partir de la prochaine lecture."
        },
        externalLinks: {
            label: 'Liens externes',
            description: "Liens vers d'autres sites (IMDb, TMDB...) dans les détails d'un élément. Ignorer : rien ne s'ouvre."
        }
    },
    values: {
        restartDelay: { '30000': '30 s', '60000': '1 min', '120000': '2 min', '300000': '5 min' },
        colourKey: {
            subtitles: 'Sous-titres',
            audio: 'Piste audio',
            settings: 'Paramètres de lecture (vitesse, qualité)',
            previousChapter: 'Chapitre précédent',
            nextChapter: 'Chapitre suivant',
            osd: 'Afficher les commandes du lecteur',
            search: 'Recherche',
            none: 'Aucune'
        },
        maxVideoResolution: { panel: 'Écran (4K sur une TV UHD)', '1080p': '1080p' },
        externalLinks: { browser: 'Ouvrir dans le navigateur de la TV', ignore: 'Ignorer' }
    },
    sendLog: {
        label: 'Envoyer le journal de diagnostic au serveur',
        description: "Les derniers avertissements et erreurs de l'application, avec le modèle de TV et les versions (ni mot de passe, ni jeton, ni adresse de flux), pour l'administrateur du serveur : un fichier dans son dossier des journaux (Tableau de bord, Journaux).",
        sending: 'Envoi du journal de diagnostic…',
        sent: (fileName) => `Journal de diagnostic envoyé au serveur : ${fileName}`,
        signedOut: "Non envoyé : connectez-vous d'abord à un serveur.",
        refused: 'Non envoyé : le serveur refuse les journaux des applications (AllowClientLogUpload de sa configuration).',
        failed: (detail) => `Non envoyé : le serveur est injoignable (${detail}).`
    },
    about: {
        title: 'À propos',
        yes: 'Oui',
        no: 'Non',
        appVersion: "Version de l'application",
        tizen: 'Tizen',
        chromium: 'Chromium',
        model: 'Modèle de TV',
        panel: 'Écran',
        hdr: 'HDR',
        deviceId: "Identifiant de l'appareil",
        firmware: 'Micrologiciel',
        audioOutput: 'Sortie audio',
        network: 'Réseau',
        localQuality: 'Qualité locale',
        codecs: 'Codecs',
        page: 'Page',
        keyLatency: "Touches plus lentes qu'une image",
        longFrames: "Images d'animation longues",
        jsMemory: 'Mémoire JS',
        automatic: 'Auto (test de débit)',
        megabits: (value) => `${String(value).replace('.', ',')} Mbit/s`,
        ethernetDefault: 'défaut Ethernet',
        // Singular for 0 and 1 in French
        keys: (count) => (count > 1 ? `${count} touches` : `${count} touche`),
        megabytes: 'Mo',
        pageStats: (elements, canvases, removed) => `${elements} élément${elements > 1 ? 's' : ''}, ${canvases} canevas blurhash (${removed} retiré${removed > 1 ? 's' : ''})`
    },
    background: {
        waiting: 'Relance de la lecture, en attente du serveur…',
        failed: 'Le serveur ne répond pas : appuyez sur Lecture pour réessayer',
        restarted: (position) => 'Lecture relancée à ' + position
    },
    segments: {
        skip: {
            Intro: "Passer l'intro",
            Outro: 'Passer le générique',
            Recap: 'Passer le résumé',
            Preview: "Passer l'aperçu",
            Commercial: 'Passer la publicité'
        },
        message: (skip) => skip + ' : touche verte'
    },
    channels: {
        none: (number) => 'Aucune chaîne ' + number,
        failed: 'La chaîne ne peut pas être lue, réessayez'
    },
    stats: {
        title: 'Statistiques de lecture',
        method: 'Méthode de lecture',
        reasons: 'Raisons de la conversion',
        source: 'Source',
        stream: 'Flux',
        bitrate: 'Débit',
        decoded: 'Décodé',
        frames: 'Images perdues',
        buffer: 'Tampon',
        copy: 'copié',
        percent: (value) => `${value.toFixed(2).replace('.', ',')} %`,
        megabits: (value) => `${value.toFixed(1).replace('.', ',')} Mbit/s`,
        seconds: (value) => `${value.toFixed(1).replace('.', ',')} s`,
        methods: { DirectPlay: 'Lecture directe', DirectStream: 'Flux direct (remux)', Transcode: 'Transcodage' }
    },
    youtube: {
        refused: (code) => `YouTube ne laisse pas l'application lire cette bande-annonce (erreur ${code}).`,
        failed: (code) => `YouTube ne peut pas lire cette bande-annonce (erreur ${code}).`,
        unavailable: "Le lecteur des bandes-annonces YouTube n'a pas démarré."
    }
};

// The catalogs by language: the primary subtag of a language tag (fr for fr-FR or fr-CA)
const TEXTS = { en: TEXTS_EN, fr: TEXTS_FR } satisfies Record<string, Texts>;

type Language = keyof typeof TEXTS;

// The language of jellyfin-web (its lang attribute, from its display language), else of the TV:
// the catalog of its primary subtag, else English
function textLanguage(): Language {
    const tag = document.documentElement.getAttribute('lang') || navigator.language || '';
    const primary = tag.split(/[-_]/)[0]!.toLowerCase();
    return Object.hasOwn(TEXTS, primary) ? primary as Language : 'en';
}

// The catalog of a language, by default the one of jellyfin-web
function texts(lang: Language = textLanguage()): Texts {
    return TEXTS[lang];
}
