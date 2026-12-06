// Blurhash placeholders: jellyfin-web draws the blurred preview of each card image in a
// <canvas class="blurhash-canvas"> inserted just before the image, and only hides it (lazy-hidden)
// once the image has faded in: the canvases of the home page (~220) stay in the page for good. The
// canvas is useless once its image is shown: removed then. The blurred preview while an image loads
// is kept (turning off the blurhash setting of jellyfin-web, Settings > Display, would lose it).

const BLURHASH_CANVAS_CLASS = 'blurhash-canvas';
// The fade-in of a loaded image (lazy loader of jellyfin-web): its class stays while the image is shown
const IMAGE_FADEIN_CLASSES: readonly string[] = ['lazy-image-fadein', 'lazy-image-fadein-fast'];

// Canvases removed since the start: shown in the diagnostics, with the ones still in the page
let blurhashRemoved = 0;

const isBlurhashCanvas = (node: Node | null): node is Element => node instanceof Element && node.classList.contains(BLURHASH_CANVAS_CLASS);

// Loaded: the lazy loader moved data-src to src (or to the background image) and faded it in
function isShownImage(element: Element): boolean {
    return !element.hasAttribute('data-src') && IMAGE_FADEIN_CLASSES.some((name) => element.classList.contains(name));
}

// The fade-in is over: no running animation (getAnimations feature-detected)
function hasFadedIn(element: Element): boolean {
    return !element.getAnimations?.().some((animation) => animation.playState === 'running');
}

function removeBlurhashCanvas(image: Element): void {
    // jellyfin-web inserts the canvas before the image and finds it again as its previous sibling
    const canvas = image.previousSibling;
    if (!isBlurhashCanvas(canvas)) return;
    canvas.remove();
    blurhashRemoved++;
}

// The fade-in of a loaded image ended: the image covers its canvas
function onImageFadedIn(e: Event): void {
    const image = e.target;
    if (image instanceof Element && isShownImage(image)) removeBlurhashCanvas(image);
}

// A canvas that comes after its image was shown (the worker of jellyfin-web answered late): the
// fade-in that would remove it is over already
function onBlurhashAdded(records: MutationRecord[]): void {
    for (const record of records) {
        for (const node of Array.from(record.addedNodes)) {
            const image = isBlurhashCanvas(node) ? node.nextElementSibling : null;
            if (image && isShownImage(image) && hasFadedIn(image)) removeBlurhashCanvas(image);
        }
    }
}

// What the diagnostics show (About, diagnostic log): elements of the page, blurhash canvases still
// in it and removed ones, to see the gain on the TV
function pageStats(lang: SettingsLanguage): string {
    const elements = document.querySelectorAll('*').length;
    const canvases = document.getElementsByClassName(BLURHASH_CANVAS_CLASS).length;
    return lang === 'fr'
        ? `${elements} éléments, ${canvases} canevas blurhash (${blurhashRemoved} retirés)`
        : `${elements} elements, ${canvases} blurhash canvases (${blurhashRemoved} removed)`;
}

function installBlurhash(): void {
    // Capture: before the listener of jellyfin-web on the image, whatever stops the event
    document.addEventListener('animationend', onImageFadedIn, true);
    if (typeof MutationObserver !== 'function') {
        debugLog('[tizen] no MutationObserver: late blurhash canvases are kept');
        return;
    }
    new MutationObserver(onBlurhashAdded).observe(document, { childList: true, subtree: true });
}
