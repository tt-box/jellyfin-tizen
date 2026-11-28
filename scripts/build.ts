/**
 * Builds the www/ directory from a jellyfin-web dist:
 *  - copies the jellyfin-web assets, without the files the TV never loads,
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

// script-src stays open: the server URL is only known at runtime and server plugins load their own scripts.
// blob: is needed by the comics reader and the log download.
export const CSP = "default-src * 'self' 'unsafe-inline' 'unsafe-eval' data: blob: file: ws: wss:; object-src 'none'; base-uri 'self'; form-action 'self' http: https:;";

// Files of the jellyfin-web dist that the TV (Chromium 94+) never loads, relative to the dist
const UNUSED_ASSETS = [
    // Subtitle renderer for browsers without WebAssembly
    /^libraries\/subtitles-octopus-worker-legacy\./,
    // Icon font fallbacks: the CSS lists woff2 first
    /^MaterialIcons-Regular\.[^/]*\.(eot|ttf|woff)$/,
    // Service workers are not used in the app (appMode)
    /^serviceworker\.js$/
];

/** Whether a dist file (path relative to the dist, any separator) is left out of the app */
export function isUnusedAsset(relativePath: string): boolean {
    const file = relativePath.split(path.sep).join('/');
    return file === 'index.html' || UNUSED_ASSETS.some((pattern) => pattern.test(file));
}

// jellyfin-web 12.4 runs the libbitsub (PGS subtitles) worker glue through babel, which adds bare
// core-js imports that a worker cannot resolve: the worker fails and a slower renderer is used.
// Chromium 94+ has these features natively.
const BARE_CORE_JS_IMPORT = /import\s*"core-js\/[^"]+";/g;
const WORKER_GLUE = /^libbitsub\..+\.js$/;

/** Removes the bare core-js imports of a script, returns the new code and their count */
export function stripBareCoreJsImports(code: string): { code: string; count: number } {
    let count = 0;
    const stripped = code.replace(BARE_CORE_JS_IMPORT, () => {
        count++;
        return '';
    });
    return { code: stripped, count };
}

async function fixWorkerGlue(outDir: string): Promise<void> {
    for (const name of (await readdir(outDir)).filter((file) => WORKER_GLUE.test(file))) {
        const file = path.join(outDir, name);
        const { code, count } = stripBareCoreJsImports(await readFile(file, 'utf8'));
        if (count) {
            await writeFile(file, code);
            console.info(`${name}: removed ${count} bare core-js imports`);
        }
    }
}

/** Adds the Tizen tags to the jellyfin-web index.html */
export function transformIndex(html: string): string {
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

    return document.toString();
}

export async function build(webDir: string, outDir: string): Promise<void> {
    if (!existsSync(path.join(webDir, 'index.html'))) {
        throw new Error(`No index.html found in ${webDir}. Build jellyfin-web first or set JELLYFIN_WEB_DIR.`);
    }

    await rm(outDir, { recursive: true, force: true });
    await mkdir(outDir, { recursive: true });

    await Promise.all([
        cp(webDir, outDir, {
            recursive: true,
            filter: (src) => src === webDir || !isUnusedAsset(path.relative(webDir, src))
        }),
        readFile(path.join(webDir, 'index.html'), 'utf8')
            .then((html) => writeFile(path.join(outDir, 'index.html'), transformIndex(html)))
    ]);

    await fixWorkerGlue(outDir);
}

if (process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename) {
    // Allow overriding of jellyfin-web directory
    const webDir = path.resolve(process.env.JELLYFIN_WEB_DIR || 'node_modules/jellyfin-web/dist');
    const start = performance.now();

    console.info('Using jellyfin-web from', webDir);
    await build(webDir, path.resolve('www'));
    console.info(`www/ built in ${Math.round(performance.now() - start)} ms`);
}
