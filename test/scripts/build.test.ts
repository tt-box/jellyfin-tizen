import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseHTML } from 'linkedom';
import { CSP, isUnusedAsset, stripBareCoreJsImports, transformIndex } from '../../scripts/build.ts';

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
        'libraries\\subtitles-octopus-worker-legacy.js',
        'MaterialIcons-Regular.af9a28e7f261a412f581.eot',
        'MaterialIcons-Regular.698bd8550d863c20a3e1.ttf',
        'MaterialIcons-Regular.08cefa1bc6566a650da7.woff'
    ]) {
        assert.ok(isUnusedAsset(file.replace(/\\/g, process.platform === 'win32' ? '\\' : '/')), file);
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
