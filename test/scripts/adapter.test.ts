import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { bundle, PARTS } from '../../scripts/adapter.ts';

const parts = (names: string[]): Map<string, string> => new Map(names.map((name) => [name, `"use strict";\nconst ${name}Part = 1;\n`]));

test('the parts are joined in PARTS order into one closure, strict once, with the load guard', () => {
    const code = bundle(parts([...PARTS].reverse()));
    const positions = PARTS.map((name) => code.indexOf(`const ${name}Part`));
    assert.deepEqual([...positions].sort((a, b) => a - b), positions);
    assert.equal(code.match(/use strict/g)?.length, 1);
    assert.match(code, /^\/\/ [^\n]*\n\(\(\) => \{\n'use strict';\n/);
    assert.match(code, /if \(window\.NativeShell\)/);
    assert.ok(code.trimEnd().endsWith('})();'));
});

test('a missing or unknown part fails the build', () => {
    assert.throws(() => bundle(parts(PARTS.slice(1))), /missing \[core\]/);
    assert.throws(() => bundle(parts([...PARTS, 'extra'])), /unknown \[extra\]/);
});

// --- node scripts/adapter.ts: reads .adapter/, writes www/tizen.js (in the current directory)

const SCRIPT = fileURLToPath(new URL('../../scripts/adapter.ts', import.meta.url));
const runAdapter = (cwd: string) => spawnSync(process.execPath, [SCRIPT], { cwd, encoding: 'utf8' });

function compiledParts(names: readonly string[]): string {
    const root = mkdtempSync(path.join(tmpdir(), 'jellyfin-tizen-adapter-'));
    mkdirSync(path.join(root, '.adapter'));
    for (const name of names) writeFileSync(path.join(root, '.adapter', name + '.js'), `"use strict";\nconst ${name}Part = 1;\n`);
    return root;
}

test('the command line reads only the PARTS of .adapter/ and creates www/', () => {
    const root = compiledParts([...PARTS, 'removed']); // a stale output of a removed part
    try {
        const result = runAdapter(root);
        assert.equal(result.status, 0, result.stderr);
        const code = readFileSync(path.join(root, 'www', 'tizen.js'), 'utf8');
        assert.equal(code, bundle(new Map(PARTS.map((name) => [name, `"use strict";\nconst ${name}Part = 1;\n`]))));
        assert.ok(!code.includes('removedPart'));
    } finally {
        rmSync(root, { recursive: true, force: true });
    }
});

test('a missing part on the command line is one line and exit code 1, nothing written', () => {
    const root = compiledParts(PARTS.filter((name) => name !== 'keys' && name !== 'main'));
    try {
        const result = runAdapter(root);
        assert.equal(result.status, 1);
        assert.equal(result.stderr.trim(), 'Adapter parts missing in .adapter/ (keys, main): run tsc first (npm run adapter)');
        assert.equal(existsSync(path.join(root, 'www')), false);
    } finally {
        rmSync(root, { recursive: true, force: true });
    }
});

test('main is the last part', () => {
    assert.equal(PARTS.at(-1), 'main');
});
