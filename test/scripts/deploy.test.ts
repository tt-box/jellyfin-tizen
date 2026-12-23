import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { downloadRelease, failed, formatConsoleMessage, keepInstalled, parseArgs, previousWgt, signedWgt, subcommand, type Tool } from '../../scripts/deploy.ts';
import { UserError } from '../../scripts/errors.ts';
import { makeZip } from '../helpers/zip.ts';

test('a failure names the real subcommand, not an option', () => {
    assert.equal(subcommand(['package', '-t', 'wgt', '-s', 'Jellyfin', '-o', '/out', '--', '/staged']), 'package');
    assert.equal(subcommand(['connect', '192.168.1.50:26101']), 'connect');
    assert.equal(subcommand(['install', '-n', 'Jellyfin.wgt', '-s', 'tv', '--', '/dir']), 'install');
    assert.equal(subcommand(['-s', '192.168.1.50:26101', 'shell', '0 debug AprZAARz4r.Jellyfin']), 'shell');
    assert.equal(subcommand(['-s', 'tv', 'forward', 'tcp:1', 'tcp:1']), 'forward');
    assert.equal(subcommand([]), '');
});

test('a tool run fails on its exit code or an error in its output', () => {
    assert.equal(failed(0, 'Package File Location: /out/Jellyfin.wgt'), false);
    assert.equal(failed(1, ''), true);
    assert.equal(failed(null, ''), true);
    assert.equal(failed(0, 'Install failed'), true);
    assert.equal(failed(0, '[ERROR] no profile'), true);
});

test('the options: a WGT, --debug, --logs (debug too), --release with or without a tag', () => {
    assert.deepEqual(parseArgs([]), { debug: false, logs: false });
    assert.deepEqual(parseArgs(['--debug', 'app.wgt']), { debug: true, logs: false, wgt: 'app.wgt' });
    assert.deepEqual(parseArgs(['--logs']), { debug: true, logs: true });
    assert.deepEqual(parseArgs(['--release']), { debug: false, logs: false, release: 'latest' });
    assert.deepEqual(parseArgs(['--release=v12.4.3', '--logs']), { debug: true, logs: true, release: 'v12.4.3' });
    assert.throws(() => parseArgs(['--release', 'app.wgt']), /give no WGT/);
    assert.deepEqual(parseArgs(['--previous']), { debug: false, logs: false, previous: true });
    assert.throws(() => parseArgs(['--previous', 'app.wgt']), /give no other one/);
    assert.throws(() => parseArgs(['--previous', '--release']), /give no other one/);
    assert.throws(() => parseArgs(['--verbose']), /Unknown option --verbose/);
});

test('the console of the app: its calls and exceptions, one line each', () => {
    assert.equal(formatConsoleMessage({ method: 'Runtime.consoleAPICalled', params: { type: 'warn', args: [
        { type: 'string', value: 'Cannot read' }, { type: 'number', value: 2 }, { type: 'object', value: { a: 1 } },
        { type: 'number', unserializableValue: 'NaN' }, { type: 'object', description: 'Error: x' }, { type: 'undefined' }
    ] } }), '[warn] Cannot read 2 {"a":1} NaN Error: x undefined');
    assert.equal(formatConsoleMessage({ method: 'Runtime.exceptionThrown', params: { exceptionDetails: { text: 'Uncaught', exception: { type: 'object', description: 'TypeError: y' } } } }),
        '[exception] TypeError: y');
    assert.equal(formatConsoleMessage({ method: 'Runtime.exceptionThrown', params: { exceptionDetails: { text: 'Uncaught' } } }), '[exception] Uncaught');
    assert.equal(formatConsoleMessage({ method: 'Runtime.executionContextCreated', params: {} }), undefined);
    assert.equal(formatConsoleMessage({ id: 1 } as never), undefined);
});

// --- Signing: a fake gh and tizen, which write what the real ones do

const APP = ['config.xml', 'www/index.html'];
const SIGNATURES = ['author-signature.xml', 'signature1.xml'];

/** The calls of the tools by their subcommands, for a release WGT with these files */
function fakeTools({ release = APP, signature = SIGNATURES, attested = true } = {}): { tool: Tool; calls: string[] } {
    const calls: string[] = [];
    const after = (args: string[], option: string): string => args[args.indexOf(option) + 1] ?? '';
    const tool: Tool = async (_command, args) => {
        calls.push(args.slice(0, 2).join(' '));
        if (args[0] === 'release') writeFileSync(path.join(after(args, '-D'), 'Jellyfin.wgt'), makeZip(release));
        if (args[0] === 'attestation' && !attested) throw new UserError('gh attestation failed');
        if (args[0] === 'package') {
            writeFileSync(path.join(after(args, '-o'), path.basename(after(args, '--'))), makeZip([...release, ...signature]));
        }
        return '';
    };
    return { tool, calls };
}

async function inDir(run: (dir: string) => Promise<void>): Promise<void> {
    const dir = mkdtempSync(path.join(tmpdir(), 'jellyfin-tizen-deploy-'));
    try {
        await run(dir);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
}

test('a release is downloaded, its provenance checked, then signed here', () => inDir(async (dir) => {
    const { tool, calls } = fakeTools();
    assert.equal(await downloadRelease('v12.4.4', dir, tool), path.join(dir, 'signed', 'Jellyfin.wgt'));
    assert.deepEqual(calls, ['release download', 'attestation verify', 'package -t']);
}));

test('a release without a valid provenance, or with an unsafe path, is not given to tizen', async () => {
    await inDir(async (dir) => {
        const { tool, calls } = fakeTools({ attested: false });
        await assert.rejects(downloadRelease('latest', dir, tool), /gh attestation failed/);
        assert.deepEqual(calls, ['release download', 'attestation verify']);
    });
    await inDir(async (dir) => {
        const { tool, calls } = fakeTools({ release: [...APP, '../evil'] });
        await assert.rejects(downloadRelease('latest', dir, tool), /Unsafe path/);
        assert.deepEqual(calls, ['release download', 'attestation verify']);
    });
});

test('a given WGT is signed only when it is not', () => inDir(async (dir) => {
    const wgt = path.join(dir, 'Jellyfin.wgt');
    writeFileSync(wgt, makeZip([...APP, ...SIGNATURES]));
    const signed = fakeTools();
    assert.equal(await signedWgt(wgt, dir, signed.tool), wgt);
    assert.deepEqual(signed.calls, []);

    writeFileSync(wgt, makeZip(APP));
    const unsigned = fakeTools();
    assert.equal(await signedWgt(wgt, dir, unsigned.tool), path.join(dir, 'signed', 'Jellyfin.wgt'));
    assert.deepEqual(unsigned.calls, ['package -t']);
}));

test('a WGT that tizen left unsigned is not installed', () => inDir(async (dir) => {
    const wgt = path.join(dir, 'Jellyfin.wgt');
    writeFileSync(wgt, makeZip(APP));
    await assert.rejects(signedWgt(wgt, dir, fakeTools({ signature: [] }).tool), /no signed/);
}));

test('the app installed before is kept, and put back by --previous, again and again', () => inDir(async (root) => {
    const names = ['config.xml', 'www/tizen.js', 'author-signature.xml'];
    const wgt = (code: string, signature = 'a'): string => {
        const file = path.join(root, 'Jellyfin.wgt');
        writeFileSync(file, makeZip(names, undefined, { 'config.xml': 'x', 'www/tizen.js': code, 'author-signature.xml': signature }));
        return file;
    };
    const kept = (name: string): string => readFileSync(path.join(root, name)).toString('latin1');
    await keepInstalled(wgt('one'), root);
    assert.equal(existsSync(path.join(root, 'Jellyfin.previous.wgt')), false);
    await assert.rejects(previousWgt(root, root), (error) => error instanceof UserError && error.message.includes('gh run download'));

    await keepInstalled(wgt('two'), root);
    // The same app, signed again: not the previous one
    await keepInstalled(wgt('two', 'b'), root);
    assert.ok(kept('Jellyfin.previous.wgt').includes('one'));
    assert.ok(kept('Jellyfin.installed.wgt').includes('two'));

    await inDir(async (dir) => keepInstalled(await previousWgt(dir, root), root));
    assert.ok(kept('Jellyfin.previous.wgt').includes('two'));
    assert.ok(kept('Jellyfin.installed.wgt').includes('one'));

    // A copy cut short does not block the next ones, nor becomes the app to go back to
    writeFileSync(path.join(root, 'Jellyfin.installed.wgt'), 'cut');
    await keepInstalled(wgt('three'), root);
    assert.ok(kept('Jellyfin.previous.wgt').includes('two'));
    await keepInstalled(wgt('four'), root);
    assert.ok(kept('Jellyfin.previous.wgt').includes('three'));
    assert.ok(kept('Jellyfin.installed.wgt').includes('four'));
    assert.equal(existsSync(path.join(root, 'Jellyfin.new.wgt')), false);
}));
