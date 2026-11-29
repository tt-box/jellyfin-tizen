import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { stage, STAGED_FILES } from '../../scripts/stage.ts';

/** A repository with the app files and a built www/ */
function makeRoot({ built = true } = {}): string {
    const root = mkdtempSync(path.join(tmpdir(), 'jellyfin-tizen-stage-'));
    for (const name of ['config.xml', 'icon.png', 'index.html', 'package.json']) writeFileSync(path.join(root, name), name);
    mkdirSync(path.join(root, 'www', 'assets'), { recursive: true });
    writeFileSync(path.join(root, 'www', 'index.html'), 'app');
    writeFileSync(path.join(root, 'www', 'assets', 'a.js'), 'a');
    if (built) writeFileSync(path.join(root, 'www', 'tizen.js'), 'adapter');
    return root;
}

test('the WGT files, and only them, are copied into a fresh directory', async () => {
    const root = makeRoot();
    try {
        const out = path.join(root, '.buildResult');
        assert.equal(await stage(out, root), out);
        assert.deepEqual(readdirSync(out).sort(), [...STAGED_FILES].sort());
        assert.equal(readFileSync(path.join(out, 'www', 'assets', 'a.js'), 'utf8'), 'a');

        // Staged again: the files of the previous staging are gone
        writeFileSync(path.join(out, 'stale.txt'), 'x');
        rmSync(path.join(root, 'www', 'assets'), { recursive: true });
        await stage(out, root);
        assert.equal(existsSync(path.join(out, 'stale.txt')), false);
        assert.equal(existsSync(path.join(out, 'www', 'assets')), false);
        assert.deepEqual(readdirSync(path.join(out, 'www')).sort(), ['index.html', 'tizen.js']);
    } finally {
        rmSync(root, { recursive: true, force: true });
    }
});

test('a www/ without the adapter is not staged', async () => {
    const root = makeRoot({ built: false });
    try {
        await assert.rejects(stage(path.join(root, 'out'), root), /not built/);
        assert.equal(existsSync(path.join(root, 'out')), false);
    } finally {
        rmSync(root, { recursive: true, force: true });
    }
});

test('the repository, a directory holding it or a staged file are never the staging directory', async () => {
    const root = makeRoot();
    try {
        for (const out of [root, path.dirname(root), path.join(root, 'www'), path.join(root, 'www', 'sub'), path.join(root, 'index.html')]) {
            await assert.rejects(stage(out, root), /Cannot stage into/, out);
        }
        assert.equal(readFileSync(path.join(root, 'www', 'tizen.js'), 'utf8'), 'adapter');
        // A sibling whose name starts like a staged file is fine
        await stage(path.join(root, 'www2'), root);
        assert.ok(existsSync(path.join(root, 'www2', 'www', 'tizen.js')));
    } finally {
        rmSync(root, { recursive: true, force: true });
    }
});
