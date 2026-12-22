import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { UserError } from '../../scripts/errors.ts';
import { signatureFiles, wgtEntries } from '../../scripts/wgt.ts';
import { REPO, stepScript } from '../helpers/bash.ts';
import { makeZip } from '../helpers/zip.ts';

const APP = ['config.xml', 'icon.png', 'www/', 'www/index.html'];
const SIGNED = ['author-signature.xml', 'signature1.xml', 'www/signature.xml', 'SIGNATURE12.XML', 'distributor.p12', 'www/a.pem'];
const UNSIGNED = [...APP, 'www/signature.js', 'www/signature1.xml.js', 'www/my-signature1.xml', 'www/keyboard.js'];

const refused = (message: RegExp) => (error: unknown): boolean => error instanceof UserError && message.test(error.message);

test('the names of a WGT are read, with or without a zip comment', () => {
    const zip = makeZip(APP);
    assert.deepEqual(wgtEntries(zip), APP);
    assert.deepEqual(wgtEntries(Buffer.concat([zip, Buffer.alloc(65535)])), APP);
    assert.throws(() => wgtEntries(Buffer.concat([zip, Buffer.alloc(65536)])), refused(/no zip directory/));
});

test('a file that is not a WGT is refused', () => {
    assert.throws(() => wgtEntries(Buffer.from('')), refused(/^Not a valid WGT/));
    assert.throws(() => wgtEntries(Buffer.from('<html>not found</html>, long enough for a zip')), refused(/no zip directory/));
    assert.throws(() => wgtEntries(makeZip(APP).subarray(40)), refused(/^Not a valid WGT/));
    assert.throws(() => wgtEntries(makeZip(['www/index.html'])), refused(/no config\.xml/));
});

test('a name that would be unzipped outside the directory is refused', () => {
    for (const name of ['../evil', 'www/../../evil', 'www/..', '/etc/evil', 'C:/evil', String.raw`www\..\evil`, 'a\0b']) {
        assert.throws(() => wgtEntries(makeZip([...APP, name])), refused(/^Unsafe path/), name);
        // The other name an unzip may read
        assert.throws(() => wgtEntries(makeZip([...APP, 'www/a'], [...APP, name])), refused(/two names/), name);
    }
    const dots = [...APP, 'www/..a', 'www/a..', 'www/a..b', '.well-known/x'];
    assert.deepEqual(wgtEntries(makeZip(dots)), dots);
});

test('signature and certificate files are found, wherever they are', () => {
    assert.deepEqual(signatureFiles([...UNSIGNED, ...SIGNED]), SIGNED);
});

test('the release job refuses the same files as scripts/wgt.ts', () => {
    const inScript = /const SIGNATURE = \/(.+)\/i;/.exec(readFileSync(path.join(REPO, 'scripts/wgt.ts'), 'utf8'))?.[1];
    const inJob = /grep -iE '([^']+)'/.exec(stepScript('maintain.yml', 'Check that the WGT is unsigned'))?.[1];
    assert.ok(inJob);
    assert.equal(inJob, inScript?.replaceAll(String.raw`\/`, '/'));
});

test('the command line fails on a signed WGT, in one line', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'jellyfin-tizen-wgt-'));
    const check = (names: string[]): ReturnType<typeof spawnSync> => {
        const wgt = path.join(dir, 'Jellyfin.wgt');
        writeFileSync(wgt, makeZip(names));
        return spawnSync(process.execPath, [path.join(REPO, 'scripts/wgt.ts'), wgt], { encoding: 'utf8' });
    };
    try {
        assert.equal(check(APP).status, 0);
        const signed = check([...APP, 'author-signature.xml', 'signature1.xml']);
        assert.equal(signed.status, 1);
        assert.match(String(signed.stderr), /^.*must be unsigned, it holds author-signature\.xml, signature1\.xml\n$/);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});
