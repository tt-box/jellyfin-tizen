/**
 * Bundles the Tizen adapter into www/tizen.js.
 *
 * The parts in src/ are global scripts (no import/export): tsc checks them as one scope and
 * compiles each to .adapter/. They are concatenated here, in PARTS order, into a single closure:
 * nothing leaks into the page, and it runs once, before jellyfin-web.
 *
 * Usage: tsc -p tsconfig.json && node scripts/adapter.ts (npm run adapter)
 */
import { readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

/** Run order of the parts: a part may call the functions of a later one, but not use its values at load */
export const PARTS = ['core', 'device', 'display', 'profile', 'links', 'shell', 'keys', 'screensaver', 'background'];

const USE_STRICT = /^\s*"use strict";\s*/;

/** Concatenates the compiled parts (name → code) into the adapter script */
export function bundle(parts: Map<string, string>): string {
    const names = [...parts.keys()];
    const missing = PARTS.filter((name) => !parts.has(name));
    const unknown = names.filter((name) => !PARTS.includes(name));
    if (missing.length || unknown.length) {
        throw new Error(`Adapter parts do not match PARTS in scripts/adapter.ts: missing [${missing.join(', ')}], unknown [${unknown.join(', ')}]`);
    }

    const body = PARTS.map((name) => `// ---- src/${name}.ts\n${(parts.get(name) ?? '').replace(USE_STRICT, '').trimEnd()}\n`).join('\n');

    return `// Jellyfin Tizen adapter, built from src/ by scripts/adapter.ts
(() => {
'use strict';

// Loaded once: a second copy would handle every key and visibility change twice
if (window.NativeShell) {
    console.warn('Tizen adapter already loaded');
    return;
}

${body}
})();
`;
}

if (process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename) {
    const compiled = path.resolve('.adapter');
    const parts = new Map<string, string>();
    for (const file of (await readdir(compiled)).filter((name) => name.endsWith('.js'))) {
        parts.set(path.basename(file, '.js'), await readFile(path.join(compiled, file), 'utf8'));
    }

    await writeFile(path.resolve('www', 'tizen.js'), bundle(parts));
    console.info(`www/tizen.js: ${PARTS.length} parts`);
}
