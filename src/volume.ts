// Volume: the remote control apps of Jellyfin (GeneralCommand) drive the volume of the TV

// The adapter declares physicalvolumecontrol (src/device.ts): jellyfin-web then ignores
// SetVolume, VolumeUp and VolumeDown for its local player, and the TV volume is the only one.
// The commands are caught in the messages of the server websockets (protocol level, before
// jellyfin-web sees them) and applied with tizen.tvaudiocontrol (0-100, its own mute).

// The commands of the server for the volume, by GeneralCommand name
const VOLUME_COMMANDS = ['SetVolume', 'VolumeUp', 'VolumeDown', 'Mute', 'Unmute', 'ToggleMute'];

// Ids of the last messages applied: jellyfin-web may have two sockets open for the session
// (jellyfin-apiclient and the SDK), which get the same message, with the same MessageId
const APPLIED_IDS_KEPT = 20;
const appliedIds: string[] = [];

type AudioControl = NonNullable<typeof tizen.tvaudiocontrol>;

// Runs a call of the TV audio API: undefined when the API is missing or the call throws
function withAudioControl<T>(what: string, use: (audio: AudioControl) => T): T | undefined {
    try {
        const audio = tizen.tvaudiocontrol;
        if (!audio) {
            debugLog('[tizen] volume: no tizen.tvaudiocontrol for ' + what);
            return undefined;
        }
        return use(audio);
    } catch (error) {
        debugLog('[tizen] volume: ' + what + ' failed', error);
        return undefined;
    }
}

// Volume of a SetVolume command (a number or a numeric string): 0-100, undefined when not a number
function parseVolume(value: unknown): number | undefined {
    const volume = typeof value === 'number' ? value : typeof value === 'string' && value.trim() ? Number(value) : NaN;
    if (!Number.isFinite(volume)) return undefined;
    return Math.round(Math.min(100, Math.max(0, volume)));
}

// Applies a volume command to the TV: true when it was
function applyVolumeCommand(name: string, args: Record<string, unknown> | undefined): boolean {
    if (name === 'SetVolume') {
        const volume = parseVolume(args?.Volume);
        if (volume === undefined) {
            debugLog('[tizen] volume: SetVolume ignored, not a volume', args?.Volume);
            return false;
        }
        return withAudioControl(name, (audio) => (audio.setVolume(volume), true)) ?? false;
    }
    return withAudioControl(name, (audio) => {
        if (name === 'VolumeUp') audio.setVolumeUp();
        else if (name === 'VolumeDown') audio.setVolumeDown();
        // The state of the TV, not the one of jellyfin-web: the mute key of the remote changes it too
        else audio.setMute(name === 'ToggleMute' ? !audio.isMute() : name === 'Mute');
        return true;
    }) ?? false;
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;

// A message of a server socket: a volume command is applied to the TV, and kept from jellyfin-web
// (it would mute its own player too, out of step with the TV)
function onSocketMessage(event: MessageEvent): void {
    try {
        if (typeof event.data !== 'string' || !event.data.includes('GeneralCommand')) return;
        const message: unknown = JSON.parse(event.data);
        if (!isRecord(message) || message.MessageType !== 'GeneralCommand' || !isRecord(message.Data)) return;
        const name = message.Data.Name;
        if (typeof name !== 'string' || !VOLUME_COMMANDS.includes(name)) return;

        const id = typeof message.MessageId === 'string' ? message.MessageId : '';
        if (id && appliedIds.includes(id)) {
            // The same command through the other socket: already applied
            event.stopImmediatePropagation();
            return;
        }

        const args = isRecord(message.Data.Arguments) ? message.Data.Arguments : undefined;
        if (!applyVolumeCommand(name, args)) return;
        debugLog('[tizen] volume: ' + name, args);
        event.stopImmediatePropagation();
        if (id) {
            appliedIds.push(id);
            if (appliedIds.length > APPLIED_IDS_KEPT) appliedIds.shift();
        }
    } catch (error) {
        // Not JSON, or not a message of the server: jellyfin-web handles it
        debugLog('[tizen] volume: message ignored', error);
    }
}

// A socket to the Jellyfin server (its path ends with /socket, under the base URL of the server)
function isServerSocket(url: string | URL): boolean {
    const parsed = URL.parse(String(url), location.href);
    return !!parsed && /\/socket$/i.test(parsed.pathname);
}

// A playback report (src/background.ts) gets the volume and mute of the TV: jellyfin-web reports
// the ones of its video element (100, not muted). Left as it is without the API.
function reportTvVolume(info: unknown): void {
    if (!isRecord(info)) return;
    const volume = withAudioControl('getVolume', (audio) => ({ VolumeLevel: audio.getVolume(), IsMuted: audio.isMute() }));
    if (!volume) return;
    info.VolumeLevel = volume.VolumeLevel;
    info.IsMuted = volume.IsMuted;
}

// The volume of the TV changed (its remote, another app): the playing media fire volumechange, so
// that jellyfin-web reports at once the volume reportTvVolume puts in its report. Once per burst of
// changes (a held volume key).
const VOLUME_REPORT_DELAY = 300;
let volumeReportTimer = 0;

function onTvVolumeChange(): void {
    clearTimeout(volumeReportTimer);
    volumeReportTimer = setTimeout(() => {
        for (const media of Array.from(document.querySelectorAll<HTMLMediaElement>('video, audio'))) {
            if (!media.paused) media.dispatchEvent(new Event('volumechange'));
        }
    }, VOLUME_REPORT_DELAY);
}

// window.WebSocket becomes a subclass that listens to the messages of the server sockets: tizen.js
// runs before jellyfin-web, which opens its sockets later. instanceof, the constants (OPEN...) and
// the prototype are the ones of WebSocket.
function installVolume(): void {
    if (!withAudioControl('install', (audio) => audio)) return;
    const NativeWebSocket = window.WebSocket;

    class TizenWebSocket extends NativeWebSocket {
        constructor(url: string | URL, protocols?: string | string[]) {
            super(url, protocols);
            if (isServerSocket(url)) this.addEventListener('message', onSocketMessage);
        }
    }

    window.WebSocket = TizenWebSocket;

    withAudioControl('setVolumeChangeListener', (audio) => audio.setVolumeChangeListener?.(onTvVolumeChange));
}
