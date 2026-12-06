// Playback statistics: an overlay of the video player, shown and hidden with the Info key of the
// remote (src/keys.ts), that tells how the video plays: the play method of the server (and why it
// converts), the source and the stream, the bitrate, the decoded size, the dropped frames and the
// buffer ahead. For a playback that stutters, without a PC and its inspector

// The video is read every second while the overlay shows, the session of the server (play method,
// conversion) every 5 s only: one request to the server, not one a second
const STATS_REFRESH = 1000;
const STATS_SESSION_EVERY = 5;

const STATS_CLASS = 'tizenStats';
// Top left, out of the way of the OSD and the subtitles; big enough to be read 3 m away (a manual
// popover: top layer, not closed by the keys, above the video)
const STATS_STYLE = '.' + STATS_CLASS + '{inset:4% auto auto 3%;margin:0;padding:.6em 1em;border:0;border-radius:.3em;max-width:45%;'
    + 'background:rgba(0,0,0,.75);color:#fff;font-size:1.3em;line-height:1.4;font-variant-numeric:tabular-nums}'
    + '.' + STATS_CLASS + ' h2{margin:0 0 .3em;font-size:1em;font-weight:600}'
    + '.' + STATS_CLASS + ' dl{display:grid;grid-template-columns:auto 1fr;gap:0 1em;margin:0}'
    + '.' + STATS_CLASS + ' dt{opacity:.7}.' + STATS_CLASS + ' dd{margin:0;overflow-wrap:anywhere}';

type StatsRow = 'method' | 'reasons' | 'source' | 'stream' | 'bitrate' | 'decoded' | 'frames' | 'buffer';

const STATS_TEXT: Record<SettingsLanguage, Record<StatsRow, string> & { title: string; copy: string; methods: Record<string, string> }> = {
    en: {
        title: 'Playback statistics',
        method: 'Play method',
        reasons: 'Conversion reasons',
        source: 'Source',
        stream: 'Stream',
        bitrate: 'Bitrate',
        decoded: 'Decoded',
        frames: 'Dropped frames',
        buffer: 'Buffer ahead',
        copy: 'copied',
        methods: { DirectPlay: 'Direct play', DirectStream: 'Direct stream (remux)', Transcode: 'Transcode' }
    },
    fr: {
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
        methods: { DirectPlay: 'Lecture directe', DirectStream: 'Flux direct (remux)', Transcode: 'Transcodage' }
    }
};

interface StatsOverlay {
    element: HTMLElement;
    lang: SettingsLanguage;
    timer: number;
    ticks: number;
    // The last session the server gave, undefined before its answer (or when it fails)
    session?: JellyfinSession;
    reading: boolean;
}

let statsOverlay: StatsOverlay | null = null;

// "HEVC 3840×2160 HDR10": the parts the server knows
function describeVideo(codec: string | null | undefined, width: number | null | undefined, height: number | null | undefined, range?: string | null): string {
    return [codec?.toUpperCase(), width && height ? `${width}×${height}` : '', range].filter(Boolean).join(' ');
}

const formatBitrate = (bitsPerSecond: number): string => `${(bitsPerSecond / 1e6).toFixed(1)} Mb/s`;

// The video stream of the item the server plays
function sourceVideo(session: JellyfinSession | undefined): JellyfinMediaStream | undefined {
    return session?.NowPlayingItem?.MediaStreams?.find((stream) => stream.Type === 'Video');
}

// What the server sends when it converts: the video and the audio, or "copied" for the ones it keeps
function describeStream(info: JellyfinTranscodingInfo, copy: string): string {
    const video = info.IsVideoDirect ? copy : describeVideo(info.VideoCodec, info.Width, info.Height);
    const audio = info.IsAudioDirect ? copy : info.AudioCodec?.toUpperCase();
    return [video, audio].filter(Boolean).join(' · ');
}

// The seconds buffered ahead of the position (the range that holds it), 0 when it is not buffered
function bufferedAhead(video: HTMLVideoElement): number {
    const ranges = video.buffered;
    for (let i = 0; i < ranges.length; i++) {
        if (ranges.start(i) <= video.currentTime && video.currentTime <= ranges.end(i)) return ranges.end(i) - video.currentTime;
    }
    return 0;
}

// Dropped and total frames of the decoder, when the TV tells them
function describeFrames(video: HTMLVideoElement): string | undefined {
    if (typeof video.getVideoPlaybackQuality !== 'function') return undefined;
    const quality = video.getVideoPlaybackQuality();
    const percent = quality.totalVideoFrames ? ` (${(quality.droppedVideoFrames / quality.totalVideoFrames * 100).toFixed(2)} %)` : '';
    return `${quality.droppedVideoFrames} / ${quality.totalVideoFrames}${percent}`;
}

// The rows of the overlay: a value the server or the TV did not give is a dash, the conversion
// rows are only there when the server converts
function statsRows(video: HTMLVideoElement, overlay: StatsOverlay): [StatsRow, string][] {
    const text = STATS_TEXT[overlay.lang];
    const session = overlay.session;
    const method = session?.PlayState?.PlayMethod ?? undefined;
    const transcoding = method !== 'DirectPlay' ? session?.TranscodingInfo ?? undefined : undefined;
    const source = sourceVideo(session);
    const reasons = transcoding?.TranscodeReasons ?? [];
    const bitrate = transcoding?.Bitrate ?? source?.BitRate;
    const rows: [StatsRow, string | undefined][] = [
        ['method', method ? text.methods[method] ?? method : undefined],
        ...(reasons.length ? [['reasons', reasons.join(', ')] as [StatsRow, string]] : []),
        ['source', source ? describeVideo(source.Codec, source.Width, source.Height, source.VideoRangeType) : undefined],
        ...(transcoding ? [['stream', describeStream(transcoding, text.copy)] as [StatsRow, string]] : []),
        ['bitrate', bitrate ? formatBitrate(bitrate) : undefined],
        ['decoded', video.videoWidth && video.videoHeight ? `${video.videoWidth}×${video.videoHeight}` : undefined],
        ['frames', describeFrames(video)],
        ['buffer', `${bufferedAhead(video).toFixed(1)} s`]
    ];
    return rows.map(([row, value]) => [row, value || NOT_AVAILABLE]);
}

function renderStats(video: HTMLVideoElement, overlay: StatsOverlay): void {
    const text = STATS_TEXT[overlay.lang];
    const title = document.createElement('h2');
    title.textContent = text.title;
    const list = document.createElement('dl');
    for (const [row, value] of statsRows(video, overlay)) {
        const term = document.createElement('dt');
        term.textContent = text[row];
        const detail = document.createElement('dd');
        detail.dataset.stat = row;
        detail.textContent = value;
        list.append(term, detail);
    }
    const style = document.createElement('style');
    style.textContent = STATS_STYLE;
    overlay.element.replaceChildren(style, title, list);
}

// The session of this TV on the server: the play method and the conversion. A failure keeps the
// last one (a dash before any), the overlay still shows the video
async function readStatsSession(overlay: StatsOverlay): Promise<void> {
    const api = window.ApiClient;
    if (!api || overlay.reading) return;
    overlay.reading = true;
    try {
        const [session] = await api.getSessions({ deviceId: api.deviceId() });
        overlay.session = session;
    } catch (error) {
        debugLog('[tizen] stats: no session', error);
    } finally {
        overlay.reading = false;
    }
    const video = getPlayerVideo();
    if (statsOverlay === overlay && video) renderStats(video, overlay);
}

// Every second: closed when the player has no video anymore (stopped, another page)
function refreshStats(): void {
    const overlay = statsOverlay;
    if (!overlay) return;
    const video = getPlayerVideo();
    if (!video) {
        closeStats();
        return;
    }
    if (overlay.ticks++ % STATS_SESSION_EVERY === 0) void readStatsSession(overlay);
    renderStats(video, overlay);
}

function openStats(): void {
    const element = document.createElement('div');
    element.className = STATS_CLASS;
    element.setAttribute('popover', 'manual');
    const lang = settingsLanguage();
    element.setAttribute('lang', lang);
    document.body.append(element);
    try {
        element.showPopover();
    } catch (error) {
        // No popover (an older browser): no overlay rather than one under the video
        console.warn('Cannot show the playback statistics', error);
        element.remove();
        return;
    }
    statsOverlay = { element, lang, timer: 0, ticks: 0, reading: false };
    statsOverlay.timer = setInterval(refreshStats, STATS_REFRESH);
    refreshStats();
}

function closeStats(): void {
    const overlay = statsOverlay;
    if (!overlay) return;
    statsOverlay = null;
    clearInterval(overlay.timer);
    overlay.element.hidePopover();
    overlay.element.remove();
}

// The Info key in the player (src/keys.ts)
function toggleStats(): void {
    if (statsOverlay) closeStats();
    else openStats();
}
