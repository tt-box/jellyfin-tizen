// Media segments (Jellyfin 10.10+): the intro, the credits, the recap, the preview or the
// commercial the video is in is skipped with the Green key of the remote, and a short message says
// so when one starts. jellyfin-web shows a Skip button for them, which the remote often cannot reach.
// A server without segments (older, or not detected yet) changes nothing.

const SEGMENT_TICKS_PER_SECOND = 10_000_000;

// The key that skips: Green (its action of the Tizen settings applies outside a segment); the
// audio track menu it opens by default is also on MTS
const SEGMENT_SKIP_KEY = KEY_GREEN;

// The segment types the key skips ("Unknown" segments are not), and what the message calls them
type SegmentType = 'Intro' | 'Outro' | 'Recap' | 'Preview' | 'Commercial';

const SEGMENT_LABELS: Record<SegmentType, Label> = {
    Intro: { en: 'Skip intro', fr: "Passer l'intro" },
    Outro: { en: 'Skip credits', fr: 'Passer le générique' },
    Recap: { en: 'Skip recap', fr: 'Passer le résumé' },
    Preview: { en: 'Skip preview', fr: "Passer l'aperçu" },
    Commercial: { en: 'Skip commercial', fr: 'Passer la publicité' }
};

const SEGMENT_KEY_TEXT: Label = { en: ': Green key', fr: ' : touche verte' };

interface MediaSegment {
    Type: SegmentType;
    StartTicks: number;
    EndTicks: number;
}

// The segments of each item (normalized id), fetched once: empty while fetched, or when the server
// has none or failed
const segmentCache = new Map<string, MediaSegment[]>();

// The segment the message was shown for ('' outside a segment): shown again when entered again
let announcedSegment = '';

// The item of a stream of the server (/Videos/<id>/stream..., /videos/<id>/master.m3u8)
function getSegmentItemId(video: HTMLVideoElement): string | undefined {
    try {
        const id = /\/videos\/([^/]+)\//i.exec(new URL(video.currentSrc).pathname)?.[1];
        return id ? normalizeId(id) : undefined;
    } catch {
        return undefined;
    }
}

// The skippable segments of an answer of the server; anything else is left out (a segment that
// ends before it starts never contains the position)
function parseSegments(answer: unknown): MediaSegment[] {
    const items = (answer as { Items?: unknown } | null)?.Items;
    if (!Array.isArray(items)) return [];
    return items.filter((item: Partial<MediaSegment> | null): item is MediaSegment => !!item
        && typeof item.Type === 'string' && Object.hasOwn(SEGMENT_LABELS, item.Type)
        && Number.isFinite(item.StartTicks) && Number.isFinite(item.EndTicks));
}

// Asked once per item: GET /MediaSegments/<id>
function loadSegments(itemId: string): void {
    const api = window.ApiClient;
    // Signed out: asked again at the next position
    if (!api || segmentCache.has(itemId)) return;
    segmentCache.set(itemId, []);
    api.ajax({ type: 'GET', url: api.getUrl('MediaSegments/' + itemId), dataType: 'json' }).then((answer) => {
        const segments = parseSegments(answer);
        segmentCache.set(itemId, segments);
        debugLog('[tizen] segments of ' + itemId + ': ' + segments.map((segment) => segment.Type).join(', '));
    }, (error: unknown) => debugLog('[tizen] no segments for ' + itemId, error));
}

// The skippable segment the video of the player is in, when it has one
function getCurrentSegment(): { video: HTMLVideoElement; itemId: string; segment: MediaSegment } | undefined {
    const video = getPlayerVideo();
    const itemId = video && getSegmentItemId(video);
    if (!video || !itemId) return undefined;
    const ticks = video.currentTime * SEGMENT_TICKS_PER_SECOND;
    const segment = segmentCache.get(itemId)?.find((item) => ticks >= item.StartTicks && ticks < item.EndTicks);
    return segment ? { video, itemId, segment } : undefined;
}

/**
 * Skips the segment (intro, credits...) the video of the player is in: a seek to its end, capped
 * at the end of the video. Also for the voice control.
 * @returns true when there was one to skip
 */
function skipCurrentSegment(): boolean {
    const current = getCurrentSegment();
    if (!current) return false;
    debugLog('[tizen] skipping the segment ' + current.segment.Type);
    return seekTo(current.video, current.segment.EndTicks / SEGMENT_TICKS_PER_SECOND);
}

// "Skip intro: Green key"
const segmentMessage = (type: SegmentType): string => {
    const language = settingsLanguage();
    return SEGMENT_LABELS[type][language] + SEGMENT_KEY_TEXT[language];
};

// Each position of the player: the segments of a new item asked, the message of a segment shown
// as it starts
function onSegmentTimeUpdate(e: Event): void {
    const video = getPlayerVideo();
    if (!video || e.target !== video) return;
    const itemId = getSegmentItemId(video);
    if (itemId) loadSegments(itemId);
    const current = getCurrentSegment();
    const key = current ? current.itemId + ':' + current.segment.StartTicks : '';
    if (current && key !== announcedSegment) showToast(segmentMessage(current.segment.Type));
    announcedSegment = key;
}

// Green in a segment skips it, before the action of the Tizen settings (src/keys.ts); a dialog of
// jellyfin-web keeps the key
function onSegmentKeyDown(e: KeyboardEvent): void {
    if (!e.isTrusted || e.keyCode !== SEGMENT_SKIP_KEY || isDialogOpen()) return;
    if (!skipCurrentSegment()) return;
    e.preventDefault();
    e.stopImmediatePropagation();
}

function installSegments(): void {
    // Media events do not bubble: caught in the capture phase
    document.addEventListener('timeupdate', onSegmentTimeUpdate, true);
    window.addEventListener('keydown', onSegmentKeyDown, true);
}
