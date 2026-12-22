/**
 * What a Chromium version has, from the compatibility data of MDN (@mdn/browser-compat-data), and
 * the type check of the adapter against the DOM of that version: the DOM typings of TypeScript
 * without what is newer. By type, not by name: HTMLDialogElement.requestClose is Chromium 134,
 * CloseWatcher.requestClose is older.
 */
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import bcd from '@mdn/browser-compat-data' with { type: 'json' };

const ROOT = path.resolve(import.meta.dirname, '..', '..');

interface ChromeSupport { version_added?: string | boolean | null; flags?: unknown; prefix?: string; alternative_name?: string }
interface CompatNode { __compat?: { support: { chrome?: ChromeSupport | ChromeSupport[] } } }

/**
 * First Chromium version with a feature, by its path in the data (api.Element.moveBefore,
 * javascript.builtins.Error.isError): Infinity when none has it (or behind a flag, or under another
 * name), undefined when the data does not know it
 */
export function chromiumWith(feature: string): number | undefined {
    let node: unknown = bcd;
    for (const name of feature.split('.')) node = node && Object.hasOwn(node, name) ? (node as Record<string, unknown>)[name] : undefined;
    const chrome = (node as CompatNode | undefined)?.__compat?.support.chrome;
    if (!chrome) return undefined;
    return Math.min(...[chrome].flat().filter((support) => !support.flags && !support.prefix && !support.alternative_name)
        // '≤37' is at most 37; 'preview' and false are not released
        .map((support) => parseInt(String(support.version_added).replace('≤', ''), 10) || Infinity));
}

/** The members of an entry of the data (Error of javascript.builtins), without its symbols */
export const membersOf = (entry: object): string[] => Object.keys(entry).filter((name) => /^\w+$/.test(name) && name !== '__compat');

/** The JavaScript builtins of the data, by name */
export const BUILTINS: Readonly<Record<string, object>> = bcd.javascript.builtins as unknown as Record<string, object>;

/**
 * lib.dom.d.ts without the members and globals newer than a Chromium version: each has its MDN page
 * in its comment, which is its path in the data. The interfaces stay (types only), not their globals.
 */
export function domLib(lib: string, chromium: number): string {
    const kept: string[] = [];
    let page = '';
    let removed = ''; // the member being removed: its overloads have no comment of their own
    let end = ''; // the line that closes the declaration being removed
    for (const line of lib.split(/\r?\n/)) {
        if (end) {
            if (line === end) end = '';
            continue;
        }
        if (/^\s*(?:\/\*\*|\*)/.test(line)) {
            page = /\/docs\/Web\/API\/(\w+(?:\/\w+)?)\)/.exec(line)?.[1] ?? page;
            kept.push(line);
            continue;
        }
        const [, declaration = '', name = ''] = /^\s*((?:declare (?:var|function) |readonly |get |set )*)(\w+)/.exec(line) ?? [];
        const api = page || (declaration === 'declare var ' ? name : '');
        page = '';
        const isType = name === 'interface' || name === 'type';
        const later = !!api && !isType && (chromiumWith('api.' + api.replace('/', '.')) ?? 0) > chromium;
        if (later || (!api && !!name && name === removed)) {
            removed = name;
            if (line.endsWith('{')) end = '};'; // declare var X: {
            continue;
        }
        removed = '';
        kept.push(line);
    }
    return kept.join('\n');
}

/** The type errors of TypeScript files with the options of the adapter and the DOM of a Chromium version */
export function typeErrors(files: readonly string[], chromium: number): string[] {
    const typescript = createRequire(path.join(ROOT, 'node_modules', 'typescript', 'package.json'));
    const libDir = path.join(path.dirname(typescript.resolve(`@typescript/typescript-${process.platform}-${process.arch}/package.json`)), 'lib');
    const { compilerOptions } = JSON.parse(readFileSync(path.join(ROOT, 'tsconfig.json'), 'utf8')) as { compilerOptions: Record<string, unknown> & { lib: string[] } };
    const { rootDir: _, outDir: __, ...options } = compilerOptions;
    const dir = mkdtempSync(path.join(os.tmpdir(), 'tizen-dom-'));
    try {
        const dom = path.join(dir, 'dom.d.ts');
        writeFileSync(dom, domLib(readFileSync(path.join(libDir, 'lib.dom.d.ts'), 'utf8'), chromium));
        const project = path.join(dir, 'tsconfig.json');
        writeFileSync(project, JSON.stringify({ compilerOptions: { ...options, noEmit: true, lib: options.lib.filter((name) => !name.startsWith('dom')) }, files: [dom, ...files] }));
        const run = spawnSync(process.execPath, [path.join(ROOT, 'node_modules', 'typescript', 'bin', 'tsc'), '-p', project, '--pretty', 'false'], { encoding: 'utf8' });
        if (run.error) throw run.error;
        const errors = run.stdout.split(/\r?\n/).filter((line) => line.includes('error TS'));
        if (run.status !== 0 && errors.length === 0) throw new Error('tsc failed: ' + run.stdout + run.stderr);
        return errors;
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
}
