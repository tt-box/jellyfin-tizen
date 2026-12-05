import assert from 'node:assert/strict';
import { test } from 'node:test';
import { failed, formatConsoleMessage, parseArgs, subcommand } from '../../scripts/deploy.ts';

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
