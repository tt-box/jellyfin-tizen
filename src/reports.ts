// The playback reports of jellyfin-web to the server: what it plays, for the restart (src/background.ts)
// and Live TV (src/channels.ts), with the volume of the TV (src/volume.ts)

// Streams of the current playback, as jellyfin-web last reported them to the server (the
// subtitle index is not in the stream URL when the TV renders the subtitles)
let lastReport: PlaybackReport = {};
// The queue of the player, as last reported (not in each report)
let lastQueue: QueueEntry[] = [];
const trackedClients = new WeakSet<JellyfinApiClient>();

// The only place that overrides jellyfin-apiclient: if jellyfin-web stops reporting through
// these methods (e.g. through the SDK), only the stream URL and the session are left
function interceptPlaybackReports(api: JellyfinApiClient): void {
    for (const method of ['reportPlaybackStart', 'reportPlaybackProgress'] as const) {
        const report = api[method];
        if (typeof report !== 'function') continue;

        api[method] = function (this: JellyfinApiClient, info: PlaybackReport, ...rest: unknown[]): Promise<unknown> {
            // The volume of the TV (src/volume.ts), not the one of jellyfin-web
            reportTvVolume(info);
            if (info?.ItemId) {
                reportSeen = true;
                if (info.NowPlayingQueue) lastQueue = info.NowPlayingQueue;
                // A new object each time: src/channels.ts tells a later report by it
                lastReport = {
                    ItemId: normalizeId(info.ItemId),
                    MediaSourceId: info.MediaSourceId,
                    AudioStreamIndex: info.AudioStreamIndex,
                    SubtitleStreamIndex: info.SubtitleStreamIndex,
                    PlaylistItemId: info.PlaylistItemId,
                    LiveStreamId: info.LiveStreamId
                };
            }
            return report.call(this, info, ...rest);
        };
    }
}

function trackPlaybackReports(): void {
    const api = window.ApiClient;
    if (!api || trackedClients.has(api)) return;
    trackedClients.add(api);
    interceptPlaybackReports(api);
}

// Warned once per playback: it has run this long and no report went through ApiClient
const REPORT_WARN_DELAY = 30000;
let reportSeen = false;
let reportWarned = false;
let reportCheck = 0;
// Source of each media at its last 'playing': another one is a new playback
const playingSrc = new WeakMap<HTMLMediaElement, string>();

function checkPlaybackReports(): void {
    if (reportWarned || reportCheck || reportSeen) return;
    reportCheck = setTimeout(() => {
        reportCheck = 0;
        // Paused or stopped meanwhile: the next 'playing' checks again
        if (reportWarned || reportSeen || !isMediaPlaying()) return;
        reportWarned = true;
        console.warn('No playback report captured after 30 s of playback: jellyfin-web may report through the SDK now, a restart after standby uses the server session instead');
    }, REPORT_WARN_DELAY);
}

// End of a playback: the next one is checked (and may be warned) again
function resetPlaybackReports(): void {
    clearTimeout(reportCheck);
    reportCheck = 0;
    reportSeen = false;
    reportWarned = false;
}

// The restart (src/background.ts) and the segments (src/segments.ts) read the URL of the server in the
// source of the video: jellyfin-web plays HLS with the player of the TV, not with hls.js (a blob: source)
let blobWarned = false;

function checkVideoSource(media: HTMLMediaElement): void {
    if (blobWarned || !media.currentSrc.startsWith('blob:')) return;
    blobWarned = true;
    console.warn('The video has a blob: source: jellyfin-web may play HLS with hls.js now, no restart after a standby nor segments for it');
}

function onReportedPlaying(e: Event): void {
    const media = e.target;
    if (media instanceof HTMLMediaElement) {
        checkVideoSource(media);
        const src = playingSrc.get(media);
        if (src !== undefined && src !== media.currentSrc) resetPlaybackReports();
        playingSrc.set(media, media.currentSrc);
    }
    // window.ApiClient is created by jellyfin-web after this script
    trackPlaybackReports();
    checkPlaybackReports();
}

function onReportedEnd(e: Event): void {
    if (e.target instanceof HTMLMediaElement) resetPlaybackReports();
}

function installReports(): void {
    document.addEventListener('playing', onReportedPlaying, true);
    document.addEventListener('ended', onReportedEnd, true);
    document.addEventListener('emptied', onReportedEnd, true);
}
