// Minimal typings for the Tizen / Samsung web APIs used by the adapter (src/),
// and for the jellyfin-web NativeShell contract it implements

/** The commit of the build, written by scripts/adapter.ts */
declare const BUILD_COMMIT: string;

/** An item on the screen for the voice assistant: its title said to select it, its position */
interface VoiceContentItem {
    positionX: number;
    positionY: number;
    title: string;
    alias: string[];
    bFocused: boolean;
}

interface TizenDisplayInfo {
    resolutionWidth: number;
    resolutionHeight: number;
    dotsPerInchWidth: number;
    dotsPerInchHeight: number;
    physicalWidth: number;
    physicalHeight: number;
    brightness: number;
}

interface TizenApplicationControl {
    operation: string;
    uri: string | null;
}

declare const tizen: {
    ApplicationControl: new (operation: string, uri?: string | null, mime?: string | null) => TizenApplicationControl;
    application: {
        getCurrentApplication(): {
            appInfo: { version: string; id?: string; packageId?: string };
            exit(): void;
            hide?(): void;
        };
        /** Launches an application or a web service of the package by its id (privilege application.launch) */
        launch(id: string, onSuccess?: () => void, onError?: (error: Error) => void): void;
        launchAppControl(
            appControl: TizenApplicationControl,
            id?: string | null,
            onSuccess?: () => void,
            onError?: (error: Error) => void
        ): void;
    };
    systeminfo: {
        getPropertyValue(property: 'DISPLAY', onSuccess: (result: TizenDisplayInfo) => void, onError?: (error: Error) => void): void;
    };
    tvinputdevice: {
        /** The keys of the remote of this TV */
        getSupportedKeys?(): { name: string; code: number }[];
        registerKey(keyName: string): void;
        registerKeyBatch?(keyNames: string[], onSuccess?: () => void, onError?: (error: Error) => void): void;
    };
    /** TV Audio Control API (privilege http://tizen.org/privilege/tv.audio): volume 0-100 and mute of the TV */
    tvaudiocontrol?: {
        setVolume(volume: number): void;
        setVolumeUp(): void;
        setVolumeDown(): void;
        getVolume(): number;
        setMute(mute: boolean): void;
        isMute(): boolean;
        /** Called with the new volume when the volume of the TV changes (remote, another app) */
        setVolumeChangeListener?(listener: (volume: number) => void): void;
        /** 'PCM', 'DOLBY', 'DTS', 'AAC' or 'DOLBY_DIGITAL_PLUS' */
        getOutputMode?(): string;
    };
};

declare const webapis: {
    productinfo?: {
        is8KPanelSupported?: () => boolean;
        isUdPanelSupported?: () => boolean;
        getDuid?: () => string;
        getRealModel?: () => string;
        getModel?: () => string;
        getFirmware?: () => string;
    };
    avinfo?: {
        isHdrTvSupport?: () => boolean;
    };
    /** Network API (privilege http://developer.samsung.com/privilege/network.public) */
    network?: {
        isConnectedToGateway(): boolean;
        /** 0 disconnected, 1 Wi-Fi, 2 cellular, 3 Ethernet */
        getActiveConnectionType(): number;
        /** Called with a NetworkState (4 gateway connected, 5 gateway disconnected...); returns its id */
        addNetworkStateChangeListener(listener: (state: number) => void): number;
        removeNetworkStateChangeListener(id: number): void;
        /** 1 to 5 */
        getWiFiSignalStrengthLevel?(): number;
        /** MHz */
        getWiFiFrequency?(): number;
    };
    /** Voice assistant of the TV (privileges microphone and voicecontrol) */
    voiceinteraction?: {
        setCallback(callbacks: Record<string, (...args: unknown[]) => unknown>): void;
        listen(): void;
        getVersion?(): string;
        /** The answer of onrequestcontentcontext: the JSON string of the items on the screen */
        buildVoiceInteractionContentContextResponse?(items: readonly VoiceContentItem[]): string;
    };
    /** TV menu values: the caption (subtitle) settings of the TV */
    tvinfo?: {
        TvInfoMenuKey?: Record<string, number>;
        getMenuValue(key: number): number;
        addCaptionChangeListener(key: number, listener: (key: number) => void): number;
    };
    appcommon?: {
        AppCommonScreenSaverState: { SCREEN_SAVER_OFF: number; SCREEN_SAVER_ON: number };
        setScreenSaver(state: number, onSuccess?: () => void, onError?: (error: Error) => void): void;
    };
} | undefined;

// --- jellyfin-web (12.4) -------------------------------------------------------------------------

/** Values of the jellyfin-web AppFeature enum */
type AppFeature =
    | 'castmenuhashchange' | 'chromecast' | 'clientsettings' | 'displaylanguage' | 'displaymode'
    | 'downloadmanagement' | 'exit' | 'exitmenu' | 'externallinks' | 'externalplayerintent'
    | 'filedownload' | 'fileinput' | 'fullscreenchange' | 'htmlaudioautoplay' | 'htmlvideoautoplay'
    | 'multiserver' | 'nativeblurayplayback' | 'nativedvdplayback' | 'nativeisoplayback'
    | 'physicalvolumecontrol' | 'remoteaudio' | 'remotecontrol' | 'remotevideo' | 'screensaver'
    | 'sharing' | 'subtitleappearancesettings' | 'subtitleburnsettings' | 'targetblank';

/** Options of the jellyfin-web browserDeviceProfile builder */
interface ProfileOptions {
    maxVideoWidth?: number;
    enableSsaRender?: boolean;
    supportsHdr10?: boolean;
    supportsHlg?: boolean;
    supportsDolbyVision?: boolean;
    supportsDts?: boolean;
    supportsTrueHd?: boolean;
    supportsMp2VideoAudio?: boolean;
}

interface ProfileCondition {
    Condition: string;
    Property: string;
    Value?: string | null;
    IsRequired?: boolean;
}

interface DirectPlayProfile {
    Container?: string;
    Type: string;
    VideoCodec?: string;
    AudioCodec?: string;
}

interface TranscodingProfile {
    Container?: string;
    Type: string;
    Protocol?: string;
    VideoCodec?: string;
    AudioCodec?: string;
}

interface DeviceProfile {
    DirectPlayProfiles?: DirectPlayProfile[];
    TranscodingProfiles?: TranscodingProfile[];
    CodecProfiles?: { Type: string; Codec?: string; Conditions?: ProfileCondition[] }[];
}

interface AppInfo {
    deviceId: string;
    deviceName: string;
    appName: string;
    appVersion: string;
}

interface NativeShell {
    AppHost: {
        init(): Promise<AppInfo>;
        appName(): string;
        appVersion(): string;
        deviceId(): string;
        deviceName(): string;
        exit(): void;
        getDefaultLayout(): string;
        getDeviceProfile(profileBuilder: (options: ProfileOptions) => DeviceProfile): DeviceProfile;
        screen(): { width: number; height: number } | null;
        supports(command?: string): boolean;
    };
    enableFullscreen(): void;
    disableFullscreen(): void;
    getPlugins(): string[];
    openUrl(url: string, target?: string): void;
    updateMediaSession(mediaInfo: unknown): void;
    hideMediaSession(): void;
}

/** Playback report of jellyfin-web (the fields the adapter reads) */
interface PlaybackReport {
    ItemId?: string;
    MediaSourceId?: string;
    AudioStreamIndex?: number | null;
    SubtitleStreamIndex?: number | null;
    VolumeLevel?: number;
    IsMuted?: boolean;
    /** The entry of the queue that plays */
    PlaylistItemId?: string | null;
    /** Of a stream opened by the server: a Live TV channel */
    LiveStreamId?: string | null;
    /** The queue, in the order it plays: in some reports only (the start, a change of the queue) */
    NowPlayingQueue?: QueueEntry[];
}

/** An entry of the queue of the player; ServerId: of an item of another server */
interface QueueEntry {
    Id?: string;
    PlaylistItemId?: string;
    ServerId?: string;
}

/** A stream of an item of the server (the fields the adapter reads) */
interface JellyfinMediaStream {
    Type?: string;
    Index?: number;
    IsDefault?: boolean;
    Codec?: string | null;
    Width?: number | null;
    Height?: number | null;
    /** Bits per second */
    BitRate?: number | null;
    /** 'SDR', 'HDR10', 'HDR10Plus', 'HLG', 'DOVI'... */
    VideoRangeType?: string | null;
}

/** What the server converts for a session, while it remuxes or transcodes */
interface JellyfinTranscodingInfo {
    VideoCodec?: string | null;
    AudioCodec?: string | null;
    Width?: number | null;
    Height?: number | null;
    /** Bits per second */
    Bitrate?: number | null;
    IsVideoDirect?: boolean;
    IsAudioDirect?: boolean;
    /** 'VideoCodecNotSupported', 'ContainerBitrateExceedsLimit'... */
    TranscodeReasons?: string[] | null;
}

/** A session of the server (the fields the adapter reads) */
interface JellyfinSession {
    Id: string;
    NowPlayingItem?: { Id?: string; Type?: string; MediaStreams?: JellyfinMediaStream[] } | null;
    PlayState?: {
        MediaSourceId?: string | null;
        AudioStreamIndex?: number | null;
        SubtitleStreamIndex?: number | null;
        /** 'DirectPlay', 'DirectStream' or 'Transcode' */
        PlayMethod?: string | null;
    } | null;
    TranscodingInfo?: JellyfinTranscodingInfo | null;
}

/** An item of the server (the fields the adapter reads) */
interface JellyfinItem {
    Id: string;
    Type?: string;
    /** The number of files, with the first one */
    PartCount?: number | null;
}

/** A Live TV channel of the server (the fields the adapter reads) */
interface LiveTvChannel {
    Id: string;
    Name?: string;
    ChannelNumber?: string | null;
    Number?: string | null;
}

/** The jellyfin-apiclient instance of jellyfin-web (window.ApiClient) */
interface JellyfinApiClient {
    deviceId(): string;
    serverAddress(): string;
    getSessions(query: Record<string, string>): Promise<JellyfinSession[]>;
    /** The token of the signed-in user, null when signed out (jellyfin-apiclient) */
    accessToken?(): string | null;
    getCurrentUserId?(): string;
    /** GET LiveTv/Channels with the query */
    getLiveTvChannels?(query: Record<string, string | boolean>): Promise<{ Items?: LiveTvChannel[] }>;
    /** GET Users/<id>/Items with the query */
    getItems?(userId: string, query: Record<string, string | number | boolean>): Promise<{ Items?: JellyfinItem[] }>;
    /** The other files of a movie or an episode in several files */
    getAdditionalVideoParts?(userId: string, itemId: string): Promise<{ Items?: JellyfinItem[] }>;
    getUrl(name: string, params?: Record<string, string | number>): string;
    /** data: the body (a string is sent as it is); dataType 'json': resolves the parsed answer */
    ajax(request: { type: string; url: string; data?: string; contentType?: string; dataType?: 'json' | 'text' }): Promise<unknown>;
    reportPlaybackStart(info: PlaybackReport, ...rest: unknown[]): Promise<unknown>;
    reportPlaybackProgress(info: PlaybackReport, ...rest: unknown[]): Promise<unknown>;
}

// --- YouTube iframe API (the youtubePlayer plugin of jellyfin-web) ----------------------------

/** An event of a YouTube player: the player, and the state or the error code */
interface YouTubePlayerEvent {
    target: unknown;
    data?: number;
}

interface YouTubePlayerOptions {
    width?: number | string;
    height?: number | string;
    videoId?: string;
    events?: {
        onReady?(event: YouTubePlayerEvent): void;
        onStateChange?(event: YouTubePlayerEvent): void;
        onError?(event: YouTubePlayerEvent): void;
    };
    playerVars?: Record<string, unknown>;
}

/** The methods of YT.Player the plugin calls */
interface YouTubePlayer {
    playVideo(): void;
    pauseVideo(): void;
    stopVideo(): void;
    seekTo(seconds: number, allowSeekAhead?: boolean): void;
    getCurrentTime(): number;
    getDuration(): number;
    getPlayerState(): number;
    setVolume(volume: number): void;
    getVolume(): number;
    mute(): void;
    unMute(): void;
    isMuted(): boolean;
    setSize(width: number | string, height: number | string): void;
    destroy(): void;
}

type YouTubePlayerConstructor = new (element: string | HTMLElement, options?: YouTubePlayerOptions) => YouTubePlayer;

interface Window {
    NativeShell: NativeShell;
    ApiClient?: JellyfinApiClient;
    /** The iframe API of YouTube as its plugin of jellyfin-web uses it: the one of the adapter (src/youtube.ts) */
    YT?: { Player: YouTubePlayerConstructor; PlayerState: Record<'ENDED' | 'PLAYING' | 'PAUSED' | 'BUFFERING', number> };
}
