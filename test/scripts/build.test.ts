import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { parseHTML } from 'linkedom';
import { rename, rm } from 'node:fs/promises';
import { build, checkBuiltApp as checkOrigin, checkWebTarget, checkWebVersion, CSP, findWebVersion, isUnusedAsset, parseBuildSettings, replaceDir, stripBareCoreJsImports, type SwapOps, transformIndex, UserError, type WebOrigin, webOrigin } from '../../scripts/build.ts';

const ORIGIN: WebOrigin = { web: 'v12.4', build: 'abc' };
const checkBuiltApp = (dir: string, expected = ORIGIN): Promise<void> => checkOrigin(dir, expected);

const INDEX = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Jellyfin</title></head>
<body><script src="serviceworker.js"></script><script src="main.jellyfin.bundle.js"></script></body></html>`;

test('index.html gets the CSP first and the Tizen scripts before the bundle', () => {
    const { document } = parseHTML(transformIndex(INDEX));

    const head = [...document.head.children];
    assert.equal(head[0]?.getAttribute('charset'), 'utf-8');
    assert.equal(head[1]?.getAttribute('http-equiv'), 'Content-Security-Policy');
    assert.equal(head[1]?.getAttribute('content'), CSP);

    const scripts = [...document.querySelectorAll('script')].map((script) => script.getAttribute('src') ?? script.textContent);
    assert.deepEqual(scripts, [
        '$WEBAPIS/webapis/webapis.js',
        "window.appMode='cordova';",
        'tizen.js',
        'main.jellyfin.bundle.js'
    ]);
    assert.ok(document.querySelector('script[src="main.jellyfin.bundle.js"]')?.hasAttribute('defer'));
    assert.ok(document.querySelector('script[src="tizen.js"]')?.hasAttribute('defer'));
});

test('an index.html without the main bundle or already transformed is refused', () => {
    assert.throws(() => transformIndex('<html><head></head><body></body></html>'), /No main bundle/);
    assert.throws(() => transformIndex(transformIndex(INDEX)), /already has the Tizen tags/);
});

test('without a charset meta, the CSP is the first tag of the head', () => {
    const { document } = parseHTML(transformIndex('<html><head><title>x</title></head><body><script src="main.jellyfin.bundle.js"></script></body></html>'));
    assert.equal(document.head.firstElementChild?.getAttribute('http-equiv'), 'Content-Security-Policy');
});

test('the CSP allows no data: scripts', () => {
    const scriptSrc = /script-src ([^;]*);/.exec(CSP)?.[1] ?? '';
    assert.ok(scriptSrc.includes('file:') && scriptSrc.includes('https:'), scriptSrc);
    assert.ok(!scriptSrc.includes('data:') && !scriptSrc.includes('*'), scriptSrc);
    assert.match(CSP, /object-src 'none'/);
});

test('files the TV never loads are left out', () => {
    for (const file of [
        'index.html',
        'serviceworker.js',
        'libraries/subtitles-octopus-worker-legacy.js',
        String.raw`libraries\subtitles-octopus-worker-legacy.js`,
        'MaterialIcons-Regular.af9a28e7f261a412f581.eot',
        'MaterialIcons-Regular.698bd8550d863c20a3e1.ttf',
        'MaterialIcons-Regular.08cefa1bc6566a650da7.woff'
    ]) {
        assert.ok(isUnusedAsset(file.replaceAll('\\', process.platform === 'win32' ? '\\' : '/')), file);
    }

    for (const file of [
        'main.jellyfin.bundle.js',
        'MaterialIcons-Regular.2d8017489da689caedc1.woff2',
        'libraries/subtitles-octopus-worker.js',
        'libraries/subtitles-octopus-worker.wasm',
        'libraries/pdf.worker.js',
        'themes/dark/theme.css'
    ]) {
        assert.ok(!isUnusedAsset(file), file);
    }
});

test('bare core-js imports are removed from the libbitsub worker glue', () => {
    const glue = 'import"core-js/modules/es.typed-array.set.js";import "core-js/modules/esnext.symbol.dispose.js";var a=1;import("./x.js");';
    assert.deepEqual(stripBareCoreJsImports(glue), { code: 'var a=1;import("./x.js");', count: 2 });
    assert.deepEqual(stripBareCoreJsImports('var a=1;'), { code: 'var a=1;', count: 0 });
    assert.deepEqual(stripBareCoreJsImports(''), { code: '', count: 0 });
    // Only the bare imports: dynamic imports, other packages and strings stay
    const kept = 'import("core-js/a.js");import"./core-js/b.js";import"regenerator-runtime";var s="core-js/c.js";';
    assert.deepEqual(stripBareCoreJsImports(kept), { code: kept, count: 0 });
});

// --- build(): a whole dist in a temporary directory

const tmp = (): string => mkdtempSync(path.join(tmpdir(), 'jellyfin-tizen-build-'));
const MAIN_INDEX = '<!DOCTYPE html><html><head><meta charset="utf-8"></head><body><script src="serviceworker.js"></script><script src="main.jellyfin.bundle.js?v=1"></script></body></html>';

/** A minimal jellyfin-web dist: index.html, main bundle with its version, libbitsub glue, service worker */
function makeDist(root: string, { version = '12.4.0', glue = true }: { version?: string | null; glue?: boolean } = {}): string {
    const dist = path.join(root, 'dist');
    mkdirSync(dist, { recursive: true });
    writeFileSync(path.join(dist, 'index.html'), MAIN_INDEX);
    writeFileSync(path.join(dist, 'main.jellyfin.bundle.js'), version ? `n.AppHost.getDeviceProfile(a,"${version}");const f=()=>1;` : 'var x;');
    if (glue) writeFileSync(path.join(dist, 'libbitsub.abc.js'), 'import"core-js/modules/es.array.at.js";var glue=1;');
    writeFileSync(path.join(dist, 'serviceworker.js'), 'self.x=1;');
    return dist;
}

test('a dist is built into a temporary directory, then replaces the output', async () => {
    const root = tmp();
    try {
        const dist = makeDist(root);
        const out = path.join(root, 'www');
        mkdirSync(out);
        writeFileSync(path.join(out, 'stale.js'), 'old');
        await build(dist, out, { expectedVersion: 'v12.4' });

        assert.match(readFileSync(path.join(out, 'index.html'), 'utf8'), /<script defer src="tizen\.js">/);
        assert.equal(readFileSync(path.join(out, 'libbitsub.abc.js'), 'utf8'), 'var glue=1;');
        assert.deepEqual(readdirSync(out).sort(), ['index.html', 'libbitsub.abc.js', 'main.jellyfin.bundle.js']);
        assert.equal(existsSync(out + '.tmp'), false);
    } finally {
        rmSync(root, { recursive: true, force: true });
    }
});

test('a failing build leaves the previous output as it was, and no temporary directory', async () => {
    const root = tmp();
    try {
        const out = path.join(root, 'www');
        mkdirSync(out);
        writeFileSync(path.join(out, 'marker'), 'kept');

        // Fails after the copy: no libbitsub glue
        await assert.rejects(build(makeDist(root, { glue: false }), out), (error) => error instanceof UserError && error.message.includes('libbitsub'));
        assert.deepEqual(readdirSync(out), ['marker']);
        assert.equal(existsSync(out + '.tmp'), false);

        // Fails before writing anything: no index.html, or another jellyfin-web version
        await assert.rejects(build(path.join(root, 'nothing'), out), (error) => error instanceof UserError && error.message.includes('No index.html'));
        await assert.rejects(build(makeDist(root), out, { expectedVersion: 'v12.5' }), /JELLYFIN_WEB_SKIP_VERSION_CHECK/);
        assert.deepEqual(readdirSync(out), ['marker']);
        assert.equal(existsSync(out + '.tmp'), false);
    } finally {
        rmSync(root, { recursive: true, force: true });
    }
});

test('the version is only checked when one is expected, and a missing bundle is an error', async () => {
    const root = tmp();
    try {
        await build(makeDist(root, { version: '10.9.0' }), path.join(root, 'www'));
        assert.ok(existsSync(path.join(root, 'www', 'index.html')));

        const dist = makeDist(root);
        rmSync(path.join(dist, 'main.jellyfin.bundle.js'));
        await assert.rejects(build(dist, path.join(root, 'www'), { expectedVersion: 'v12.4' }), (error) => error instanceof UserError && error.message.includes('dist is incomplete'));
    } finally {
        rmSync(root, { recursive: true, force: true });
    }
});

test('the jellyfin-web version of a main bundle, compared with its patch', () => {
    assert.equal(findWebVersion(String.raw`console.info("[".concat("jellyfin-web","]\nversion: ").concat("12.4.0", "\n"))`), '12.4.0');
    assert.equal(findWebVersion('window.NativeShell.AppHost.getDeviceProfile(e,"12.4.1")'), '12.4.1');
    assert.equal(findWebVersion('x'), null);
    // The first pattern wins over the second
    assert.equal(findWebVersion(String.raw`"]\nversion: ").concat("12.4.2");getDeviceProfile(e,"12.4.1")`), '12.4.2');

    assert.equal(checkWebVersion('getDeviceProfile(a,"12.4.0")', 'v12.4\n'), '12.4.0');
    assert.equal(checkWebVersion('getDeviceProfile(a,"12.4.3")', 'v12.4.3'), '12.4.3');
    // Another patch is another app
    for (const [found, expected] of [['12.4.0', 'v12.4.1'], ['12.4.1', 'v12.4']]) {
        assert.throws(() => checkWebVersion(`getDeviceProfile(a,"${found}")`, expected!), UserError);
    }
    assert.throws(() => checkWebVersion('getDeviceProfile(a,"12.5.0")', 'v12.4'), (error) => error instanceof UserError && /12\.5\.0.*v12\.4.*JELLYFIN_WEB_SKIP_VERSION_CHECK/.test(error.message));
    assert.throws(() => checkWebVersion('x', 'v12.4'), /No jellyfin-web version.*JELLYFIN_WEB_SKIP_VERSION_CHECK/);
});

test('the adapter is written into the app before it replaces the output', async () => {
    const root = tmp();
    try {
        const out = path.join(root, 'www');
        await build(makeDist(root), out, { adapter: '// adapter' });
        assert.equal(readFileSync(path.join(out, 'tizen.js'), 'utf8'), '// adapter');
    } finally {
        rmSync(root, { recursive: true, force: true });
    }
});

// --- replaceDir(): www/ is renamed away before the new app takes its place

const fsError = (code: string): NodeJS.ErrnoException => Object.assign(new Error(`${code}: resource busy or locked`), { code });

/** Real file operations, with a failure for a rename to a given target */
function failingRename(target: string, code: string, calls: string[] = []): SwapOps {
    return {
        rename: async (from, to) => {
            calls.push(`rename ${path.basename(from)} ${path.basename(to)}`);
            if (to === target) throw fsError(code);
            await rename(from, to);
        },
        rm: async (dir, options) => {
            calls.push(`rm ${path.basename(dir)}`);
            await rm(dir, options);
        }
    };
}

function makeDirs(root: string): { out: string; next: string } {
    const out = path.join(root, 'www');
    const next = path.join(root, 'www.tmp');
    mkdirSync(out);
    mkdirSync(next);
    writeFileSync(path.join(out, 'old'), 'old');
    writeFileSync(path.join(next, 'new'), 'new');
    return { out, next };
}

test('the output is renamed away, replaced, then the old one deleted', async () => {
    const root = tmp();
    try {
        const { out, next } = makeDirs(root);
        const calls: string[] = [];
        await replaceDir(next, out, failingRename('', '', calls));
        assert.deepEqual(readdirSync(out), ['new']);
        assert.deepEqual(readdirSync(root), ['www']);
        assert.deepEqual(calls, ['rm www.old', 'rename www www.old', 'rename www.tmp www', 'rm www.old']);

        // No output yet
        rmSync(out, { recursive: true });
        mkdirSync(next);
        await replaceDir(next, out);
        assert.deepEqual(readdirSync(root), ['www']);
    } finally {
        rmSync(root, { recursive: true, force: true });
    }
});

test('a locked output is left whole, with a one-line error', async () => {
    const root = tmp();
    try {
        const { out, next } = makeDirs(root);
        for (const code of ['EBUSY', 'EPERM', 'EACCES']) {
            await assert.rejects(replaceDir(next, out, failingRename(out + '.old', code)),
                (error) => error instanceof UserError && error.message.includes('close what uses www/') && error.message.includes(code));
            assert.deepEqual(readdirSync(out), ['old']);
            assert.deepEqual(readdirSync(next), ['new']);
        }
        // Another error is not hidden
        await assert.rejects(replaceDir(next, out, failingRename(out + '.old', 'EIO')), (error) => !(error instanceof UserError) && String(error).includes('EIO'));
    } finally {
        rmSync(root, { recursive: true, force: true });
    }
});

test('when the new app cannot be moved in, the old output is put back', async () => {
    const root = tmp();
    try {
        const { out, next } = makeDirs(root);
        const calls: string[] = [];
        // The first rename to www (the new app) fails, the second (the restore) succeeds
        let failed = false;
        const ops = failingRename('', '', calls);
        const swap: SwapOps = {
            rm: ops.rm,
            rename: async (from, to) => {
                if (to === out && !failed) {
                    failed = true;
                    throw fsError('EPERM');
                }
                await ops.rename(from, to);
            }
        };
        await assert.rejects(replaceDir(next, out, swap), (error) => error instanceof UserError && error.message.includes('close what uses www/'));
        assert.deepEqual(readdirSync(out), ['old']);
        assert.equal(existsSync(out + '.old'), false);
    } finally {
        rmSync(root, { recursive: true, force: true });
    }
});

test('a failed swap in build() keeps the previous app and removes the temporary directory', async () => {
    const root = tmp();
    try {
        const out = path.join(root, 'www');
        mkdirSync(out);
        writeFileSync(path.join(out, 'marker'), 'kept');
        await assert.rejects(build(makeDist(root), out, { adapter: 'x', swapOps: failingRename(out + '.old', 'EBUSY') }), UserError);
        assert.deepEqual(readdirSync(out), ['marker']);
        assert.equal(existsSync(out + '.tmp'), false);
    } finally {
        rmSync(root, { recursive: true, force: true });
    }
});

test('a www.old that cannot be deleted after the swap is only a warning', async () => {
    const root = tmp();
    try {
        const { out, next } = makeDirs(root);
        const ops = failingRename('', '');
        let rms = 0;
        await replaceDir(next, out, {
            rename: ops.rename,
            rm: async (dir, options) => {
                if (++rms === 2) throw fsError('EBUSY');
                await ops.rm(dir, options);
            }
        });
        assert.deepEqual(readdirSync(out), ['new']);
        // The next swap deletes it first
        mkdirSync(next);
        await replaceDir(next, out);
        assert.deepEqual(readdirSync(root), ['www']);
    } finally {
        rmSync(root, { recursive: true, force: true });
    }
});

test('jellyfin-web.build.json is checked', () => {
    assert.deepEqual(parseBuildSettings('{"browserslist": "chrome >= 94", "useSystemFonts": true}'), { browserslist: 'chrome >= 94', useSystemFonts: true });
    assert.deepEqual(parseBuildSettings(readFileSync(new URL('../../jellyfin-web.build.json', import.meta.url), 'utf8')).useSystemFonts, true);
    for (const [text, message] of [
        ['{', /not valid JSON/],
        ['null', /browserslist/],
        ['{"useSystemFonts": true}', /browserslist/],
        ['{"browserslist": " ", "useSystemFonts": true}', /browserslist/],
        ['{"browserslist": ["chrome 94"], "useSystemFonts": true}', /browserslist/],
        ['{"browserslist": "chrome >= 94"}', /useSystemFonts/],
        ['{"browserslist": "chrome >= 94", "useSystemFonts": 1}', /useSystemFonts/]
    ] as const) {
        assert.throws(() => parseBuildSettings(text), (error) => error instanceof UserError && message.test(error.message), text);
    }
});

test('a jellyfin-web built for old browsers is refused, by the build and in a www/ built before', async () => {
    checkWebTarget('const f=()=>1;');
    const old = (error: unknown): boolean => error instanceof UserError && error.message.includes('BROWSERSLIST');
    assert.throws(() => checkWebTarget('var f=function(){return 1};'), old);
    const root = tmp();
    try {
        const dist = makeDist(root);
        const out = path.join(root, 'www');
        await assert.rejects(checkBuiltApp(out), (error) => error instanceof UserError && error.message.includes('www/ is not built'));
        await build(dist, out, { expectedVersion: 'v12.4', origin: ORIGIN });
        await checkBuiltApp(out);
        for (const other of [{ web: 'v12.5', build: 'abc' }, { web: 'v12.4', build: 'def' }]) {
            await assert.rejects(checkBuiltApp(out, other), (error) => error instanceof UserError && error.message.includes('not the one of this checkout'));
        }
        for (const dir of [dist, out]) writeFileSync(path.join(dir, 'main.jellyfin.bundle.js'), 'n.AppHost.getDeviceProfile(a,"12.4.0");');
        await assert.rejects(checkBuiltApp(out), old);
        await assert.rejects(build(dist, out, { expectedVersion: 'v12.4' }), old);
    } finally {
        rmSync(root, { recursive: true, force: true });
    }
});

test('a www/ built without the version check says what it holds, and is only deployed without it', async () => {
    const root = tmp();
    try {
        const out = path.join(root, 'www');
        await build(makeDist(root), out, { origin: ORIGIN });
        assert.deepEqual(JSON.parse(readFileSync(path.join(out, 'build.json'), 'utf8')), { web: '12.4.0 (not checked)', build: ORIGIN.build });
        await assert.rejects(checkBuiltApp(out), /Jellyfin Web 12\.4\.0 \(not checked\)/);
        await checkOrigin(out, { build: ORIGIN.build });
        await assert.rejects(checkOrigin(out, { build: 'def' }), /expected any, def/);
    } finally {
        rmSync(root, { recursive: true, force: true });
    }
});

test('the origin of www/: the Jellyfin Web version and a hash of the build, whatever the line ends; one without it is refused', async () => {
    const root = tmp();
    try {
        mkdirSync(path.join(root, 'scripts'));
        const files = { '.jellyfin-web-version': 'v12.4\n', 'scripts/build.ts': 'a\nb\n', 'jellyfin-web.build.json': '{}\n' };
        const origin = (ends: string): Promise<WebOrigin> => {
            for (const [name, text] of Object.entries(files)) writeFileSync(path.join(root, name), text.replaceAll('\n', ends));
            return webOrigin(root);
        };
        const lf = await origin('\n');
        assert.equal(lf.web, 'v12.4');
        assert.deepEqual(await origin('\r\n'), lf);
        files['scripts/build.ts'] += 'c';
        assert.notEqual((await origin('\n')).build, lf.build);

        const out = path.join(root, 'www');
        await build(makeDist(root), out, { expectedVersion: 'v12.4' });
        await assert.rejects(checkBuiltApp(out), /not the one of this checkout/);
    } finally {
        rmSync(root, { recursive: true, force: true });
    }
});
