import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { UserError } from '../../scripts/errors.ts';
import { fetchWww, type Gh } from '../../scripts/fetch-www.ts';
import { makeZip } from '../helpers/zip.ts';

const ORIGIN = { web: 'v12.4', build: 'abc' };
const FILES: Record<string, string> = {
    'config.xml': '<widget/>',
    'www/index.html': '<script src="main.jellyfin.bundle.js"></script>',
    'www/main.jellyfin.bundle.js': 'const a = () => 1;',
    'www/build.json': JSON.stringify(ORIGIN),
    'www/a/b.js': 'b'
};

const artifact = (id: number, change: object = {}, run: object = {}): object =>
    ({ expired: false, workflow_run: { id, head_branch: 'master', head_sha: 'c' + id, repository_id: 1, head_repository_id: 1, ...run }, ...change });

/** A fake gh: the artifacts, and the WGT any of them holds */
function fakeGh(artifacts: object[], files = FILES, deflate = false): { gh: Gh; downloaded: string[] } {
    const downloaded: string[] = [];
    return { downloaded, gh: (args) => {
        if (args[0] === 'api') return JSON.stringify({ artifacts });
        downloaded.push(args[2]!);
        writeFileSync(path.join(args[args.indexOf('-D') + 1]!, 'Jellyfin.wgt'), makeZip(Object.keys(files), undefined, files, deflate));
        return '';
    } };
}

async function inWww(run: (www: string) => Promise<void>): Promise<void> {
    const root = mkdtempSync(path.join(tmpdir(), 'jellyfin-tizen-fetch-'));
    try {
        const www = path.join(root, 'www');
        mkdirSync(www);
        writeFileSync(path.join(www, 'old.js'), 'old');
        await run(www);
        assert.equal(existsSync(www + '.tmp'), false);
    } finally {
        rmSync(root, { recursive: true, force: true });
    }
}

test('www/ is replaced by the one of the latest build of master, stored or deflated', async () => {
    for (const deflate of [false, true]) {
        await inWww(async (www) => {
            const { gh, downloaded } = fakeGh([
                artifact(1, { expired: true }), artifact(2, {}, { head_branch: 'fix' }), artifact(3, {}, { head_repository_id: 2 }), artifact(4), artifact(5)
            ], FILES, deflate);
            assert.equal(await fetchWww(www, ORIGIN, gh), 'c4');
            assert.deepEqual(downloaded, ['4']);
            assert.equal(readFileSync(path.join(www, 'a', 'b.js'), 'utf8'), 'b');
            assert.equal(readFileSync(path.join(www, 'main.jellyfin.bundle.js'), 'utf8'), FILES['www/main.jellyfin.bundle.js']);
            assert.equal(existsSync(path.join(www, 'old.js')), false);
        });
    }
});

test('www/ is kept when there is no build of master, or one of another version', async () => {
    await inWww(async (www) => {
        await assert.rejects(fetchWww(www, ORIGIN, fakeGh([]).gh), (error) => error instanceof UserError && error.message.includes('No build of master'));
        await assert.rejects(fetchWww(www, { web: 'v12.5', build: 'abc' }, fakeGh([artifact(1)]).gh), /not the one of this checkout/);
        assert.equal(readFileSync(path.join(www, 'old.js'), 'utf8'), 'old');
    });
});
