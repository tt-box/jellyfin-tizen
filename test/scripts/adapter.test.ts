import assert from 'node:assert/strict';
import { test } from 'node:test';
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
