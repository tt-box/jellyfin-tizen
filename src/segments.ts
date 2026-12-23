// Media segments (Jellyfin 10.10+): the intro, the credits, the recap, the preview or the
// commercial the video is in is skipped with the Green key of the remote, and a short message says
// so when one starts. jellyfin-web shows a Skip button for them, which the remote often cannot reach.
// A server without segments (older, or not detected yet) changes nothing.

const SEGMENT_TICKS_PER_SECOND = 10_000_000;

// The key that skips: Green (its action of the Tizen settings applies outside a segment); the
// audio track menu it opens by default is also on MTS
const SEGMENT_SKIP_KEY = KEY_GREEN;

// The segment types the key skips ("Unknown" segments are not); the message calls them as the
// catalog says (src/i18n.ts)
type SegmentType = 'Intro' | 'Outro' | 'Recap' | 'Preview' | 'Commercial';

const SEGMENT_TYPES: readonly string[] = ['Intro', 'Outro', 'Recap', 'Preview', 'Commercial'] satisfies SegmentType[];

interface MediaSegment {
    Type: SegmentType;
    StartTicks: number;
    EndTicks: number;
}

// The segments of each item (normalized id), fetched once: empty while fetched, or when the
// server has none
const segmentCache = new Map<string, MediaSegment[]>();

// After a failure (network, server error), the segments of the item played are asked again after
// this delay, doubled at each failure up to the maximum
const SEGMENT_RETRY_DELAY = 10000;
const SEGMENT_MAX_RETRY_DELAY = 300000;
// The delay after the next failure of an item
const segmentRetryDelays = new Map<string, number>();

// The segment the message was shown for ('' outside a segment): shown again when entered again
let announcedSegment = '';

// The item of a stream of the server (/Videos/<id>/stream..., /videos/<id>/master.m3u8): the version
// played (its media source, the parameter in either case) of a movie that has several, as jellyfin-web
function getSegmentItemId(video: HTMLVideoElement): string | undefined {
    try {
        const url = new URL(video.currentSrc);
        const id = /\/videos\/([^/]+)\//i.exec(url.pathname)?.[1];
        if (!id) return undefined;
        const source = normalizeId(url.searchParams.get('MediaSourceId') ?? url.searchParams.get('mediaSourceId') ?? '');
        return ITEM_ID.test(source) ? source : normalizeId(id);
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
        && typeof item.Type === 'string' && SEGMENT_TYPES.includes(item.Type)
        && Number.isFinite(item.StartTicks) && Number.isFinite(item.EndTicks));
}

// The items the server has no segments for: forgotten at the next playback, it may have found some since
const itemsWithoutSegments = new Set<string>();

function onSegmentLoadStart(e: Event): void {
    if (!(e.target instanceof HTMLVideoElement)) return;
    for (const itemId of itemsWithoutSegments) segmentCache.delete(itemId);
    itemsWithoutSegments.clear();
}

// Asked once per item, again after a failure or at a later playback without any: GET /MediaSegments/<id>
function loadSegments(itemId: string): void {
    const api = window.ApiClient;
    // Signed out: asked again at the next position
    if (!api || segmentCache.has(itemId)) return;
    segmentCache.set(itemId, []);
    answerInTime(api.ajax({ type: 'GET', url: api.getUrl('MediaSegments/' + itemId), dataType: 'json' })).then((answer) => {
        const segments = parseSegments(answer);
        segmentCache.set(itemId, segments);
        if (segments.length === 0) itemsWithoutSegments.add(itemId);
        debugLog('[tizen] segments of ' + itemId + ': ' + segments.map((segment) => segment.Type).join(', '));
    }, (error: unknown) => {
        debugLog('[tizen] no segments for ' + itemId, error);
        // A server without segments, or without this item: not asked again during this playback
        if ((error as { status?: unknown } | null)?.status === 404) {
            itemsWithoutSegments.add(itemId);
            return;
        }
        const delay = segmentRetryDelays.get(itemId) ?? SEGMENT_RETRY_DELAY;
        segmentRetryDelays.set(itemId, Math.min(delay * 2, SEGMENT_MAX_RETRY_DELAY));
        // Asked again at the next position of the player after it
        setTimeout(() => segmentCache.delete(itemId), delay);
    });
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
    const text = texts().segments;
    return text.message(text.skip[type]);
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

// Green held since a skip: its repeats do nothing more (the next segment may follow)
let segmentKeyHeld = false;

// Green in a segment skips it, before the action of the Tizen settings (src/keys.ts); a dialog of
// jellyfin-web keeps the key
function onSegmentKeyDown(e: KeyboardEvent): void {
    if (!e.isTrusted || e.keyCode !== SEGMENT_SKIP_KEY || isDialogOpen()) return;
    if (!e.repeat) segmentKeyHeld = skipCurrentSegment();
    if (!segmentKeyHeld) return;
    e.preventDefault();
    e.stopImmediatePropagation();
}

function installSegments(): void {
    // Media events do not bubble: caught in the capture phase
    document.addEventListener('timeupdate', onSegmentTimeUpdate, true);
    document.addEventListener('loadstart', onSegmentLoadStart, true);
    window.addEventListener('keydown', onSegmentKeyDown, true);
}
