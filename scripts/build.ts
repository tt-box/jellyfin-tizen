/**
 * Builds the www/ directory from a jellyfin-web dist:
 *  - copies the jellyfin-web assets (optionally without unused fonts),
 *  - injects the Tizen specific tags into index.html.
 *
 * src/tizen.ts is compiled into www/ by `tsc` afterwards (see package.json).
 *
 * Runs directly with Node.js (native TypeScript type stripping).
 */
import { existsSync } from 'node:fs';
import { cp, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { parseHTML } from 'linkedom';

// Allow overriding of jellyfin-web directory
const WEB_DIR = path.resolve(process.env.JELLYFIN_WEB_DIR || 'node_modules/jellyfin-web/dist');
const OUT_DIR = path.resolve('www');
const DISCARD_UNUSED_FONTS = !!process.env.DISCARD_UNUSED_FONTS;

// script-src stays open: the server URL is only known at runtime and server plugins load their own scripts.
// blob: is needed by the comics reader and the log download.
const CSP = "default-src * 'self' 'unsafe-inline' 'unsafe-eval' data: blob: file: ws: wss:; object-src 'none'; base-uri 'self'; form-action 'self' http: https:;";

console.info('Using jellyfin-web from', WEB_DIR);

if (!existsSync(path.join(WEB_DIR, 'index.html'))) {
    throw new Error(`No index.html found in ${WEB_DIR}. Build jellyfin-web first or set JELLYFIN_WEB_DIR.`);
}

// Search the main bundles for the fonts they use
async function findUsedFonts(): Promise<Set<string>> {
    const used = new Set<string>();
    const entries = await readdir(WEB_DIR);

    for (const entry of entries.filter((name) => /^main.*\.js$/.test(name))) {
        const content = await readFile(path.join(WEB_DIR, entry), 'utf8');

        for (const [match] of content.matchAll(/[a-z0-9._-]*\.woff2/gi)) {
            if (!used.has(match) && existsSync(path.join(WEB_DIR, match))) {
                console.debug(`Found font ${match}`);
                used.add(match);
            }
        }
    }

    return used;
}

// Copy unmodified assets
async function copyAssets(usedFonts: Set<string> | null): Promise<void> {
    const index = path.join(WEB_DIR, 'index.html');

    await cp(WEB_DIR, OUT_DIR, {
        recursive: true,
        filter: (src) => {
            if (src === index) return false;

            // Only top-level fonts are filtered, as the gulp build did
            if (usedFonts && path.dirname(src) === WEB_DIR && src.endsWith('.woff2')) {
                return usedFonts.has(path.basename(src));
            }

            return true;
        }
    });
}

// Add required tags to index.html
async function modifyIndex(): Promise<void> {
    const html = await readFile(path.join(WEB_DIR, 'index.html'), 'utf8');
    const { document } = parseHTML(html);

    // inject CSP meta tag
    const meta = document.createElement('meta');
    meta.setAttribute('http-equiv', 'Content-Security-Policy');
    meta.setAttribute('content', CSP);
    // as early as possible, so that it applies to every script of the page
    const charset = document.head.querySelector('meta[charset]');
    if (charset) {
        charset.after(meta);
    } else {
        document.head.prepend(meta);
    }

    // Service workers are not registered in the app (appMode): drop the script injected by webpack
    document.querySelector('script[src^="serviceworker"]')?.remove();

    // Search for injected main.bundle
    let apploader = document.querySelector('script[src^=main]');

    if (apploader) {
        console.debug('Found injected main.bundle');
        apploader.setAttribute('defer', '');
    } else {
        // Search for injected apploader
        apploader = document.body.querySelector('script[src*="apploader"]');

        if (apploader) {
            console.debug('Found injected apploader');
            apploader.setAttribute('defer', '');
        } else {
            console.debug('Inject apploader');

            // inject apploader.js
            apploader = document.createElement('script');
            apploader.setAttribute('src', 'scripts/apploader.js');
            apploader.setAttribute('defer', '');
            document.body.appendChild(apploader);
        }
    }

    const injectTarget = apploader.parentNode!;

    // inject webapis.js
    const webapis = document.createElement('script');
    webapis.setAttribute('src', '$WEBAPIS/webapis/webapis.js');
    injectTarget.insertBefore(webapis, apploader);

    // inject appMode script
    const appMode = document.createElement('script');
    appMode.textContent = "window.appMode='cordova';";
    injectTarget.insertBefore(appMode, apploader);

    // inject tizen.js (compiled from src/tizen.ts)
    const tizen = document.createElement('script');
    tizen.setAttribute('src', 'tizen.js');
    tizen.setAttribute('defer', '');
    injectTarget.insertBefore(tizen, apploader);

    await writeFile(path.join(OUT_DIR, 'index.html'), document.toString());
}

const start = performance.now();

await rm(OUT_DIR, { recursive: true, force: true });
await mkdir(OUT_DIR, { recursive: true });

const usedFonts = DISCARD_UNUSED_FONTS ? await findUsedFonts() : null;
await Promise.all([copyAssets(usedFonts), modifyIndex()]);

console.info(`www/ built in ${Math.round(performance.now() - start)} ms`);
