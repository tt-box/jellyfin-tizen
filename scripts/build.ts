/**
 * Builds the www/ directory from a jellyfin-web dist:
 *  - copies the jellyfin-web assets, without the files the TV never loads,
 *  - injects the Tizen specific tags into index.html.
 *
 * The adapter (src/) is built into www/tizen.js afterwards by scripts/adapter.ts (see package.json).
 *
 * Runs directly with Node.js (native TypeScript type stripping).
 */
import { existsSync } from 'node:fs';
import { cp, mkdir, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { parseHTML } from 'linkedom';

// The server URL is only known at runtime: images, streams and API calls stay open (default-src).
// Scripts come from the app (file:), the server and its plugins (http: https:) or blob: workers,
// never from data: URLs. blob: is also needed by the comics reader and the log download.
export const CSP = "default-src * 'self' 'unsafe-inline' 'unsafe-eval' data: blob: file: ws: wss:; "
    + "script-src 'self' 'unsafe-inline' 'unsafe-eval' file: blob: http: https:; "
    + "object-src 'none'; base-uri 'self'; form-action 'self' http: https:;";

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
    const glues = (await readdir(outDir)).filter((file) => WORKER_GLUE.test(file));
    // Fail rather than ship the slow PGS renderer silently
    if (!glues.length) {
        throw new Error('No libbitsub worker glue (libbitsub.*.js) in the jellyfin-web dist: check WORKER_GLUE in scripts/build.ts');
    }

    for (const name of glues) {
        const file = path.join(outDir, name);
        const { code, count } = stripBareCoreJsImports(await readFile(file, 'utf8'));
        if (count) {
            await writeFile(file, code);
            console.info(`${name}: removed ${count} bare core-js imports`);
        } else {
            console.info(`${name}: no bare core-js import`);
        }
    }
}

/** Adds the Tizen tags to the jellyfin-web index.html */
export function transformIndex(html: string): string {
    const { document } = parseHTML(html);

    // An index.html of a built app (www/, WGT) would get the Tizen scripts twice
    if (document.querySelector('meta[http-equiv="Content-Security-Policy"]') || document.querySelector('script[src="tizen.js"]')) {
        throw new Error('index.html already has the Tizen tags: JELLYFIN_WEB_DIR must be a jellyfin-web dist, not a built app');
    }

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

    // The main bundle injected by webpack: the Tizen scripts go right before it
    const apploader = document.querySelector('script[src^=main]');
    if (!apploader?.parentNode) {
        throw new Error('No main bundle script in the jellyfin-web index.html: did jellyfin-web change its build?');
    }
    apploader.setAttribute('defer', '');

    const injectTarget = apploader.parentNode;

    // inject webapis.js
    const webapis = document.createElement('script');
    webapis.setAttribute('src', '$WEBAPIS/webapis/webapis.js');
    injectTarget.insertBefore(webapis, apploader);

    // inject appMode script
    const appMode = document.createElement('script');
    appMode.textContent = "window.appMode='cordova';";
    injectTarget.insertBefore(appMode, apploader);

    // inject tizen.js (the adapter built from src/)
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

/** Total size and file count of a directory */
export async function directorySize(dir: string): Promise<{ bytes: number; files: number }> {
    const entries = await readdir(dir, { recursive: true, withFileTypes: true });
    const sizes = await Promise.all(entries.filter((entry) => entry.isFile())
        .map((entry) => stat(path.join(entry.parentPath, entry.name)).then((stats) => stats.size)));
    return { bytes: sizes.reduce((total, size) => total + size, 0), files: sizes.length };
}

if (process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename) {
    // Allow overriding of jellyfin-web directory
    const webDir = path.resolve(process.env.JELLYFIN_WEB_DIR || 'node_modules/jellyfin-web/dist');
    const start = performance.now();

    console.info('Using jellyfin-web from', webDir);
    await build(webDir, path.resolve('www'));
    // Watch it across jellyfin-web updates: the app is installed on the TV storage
    const { bytes, files } = await directorySize(path.resolve('www'));
    console.info(`www/ built in ${Math.round(performance.now() - start)} ms: ${files} files, ${(bytes / 1048576).toFixed(1)} MiB`);
}
