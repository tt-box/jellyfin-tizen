import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { background, FakeEvent, FakeMedia, flush, isPopoverOpen, loadAdapter, playback, staleAdapter, TIZEN_10 } from '../helpers/adapter.ts';

test('takeErrors returns the exceptions of listeners and timers, and clears them', async () => {
    const adapter = loadAdapter(TIZEN_10);
    adapter.document.addEventListener('ping', () => {
        throw new Error('listener');
    });
    adapter.document.dispatchEvent(new FakeEvent('ping'));
    (adapter.window.setTimeout as (callback: () => void, ms: number) => number)(() => {
        throw new Error('timer');
    }, 10);
    await adapter.advance(10);
    assert.deepEqual(adapter.takeErrors().map((error) => (error as Error).message), ['listener', 'timer']);
    assert.deepEqual(adapter.takeErrors(), []);
    assert.deepEqual(adapter.calls.errors, []);
});

test('a test that leaves an exception of the adapter unchecked fails', () => {
    const fixture = fileURLToPath(new URL('../fixtures/unchecked-error.ts', import.meta.url));
    // Without NODE_TEST_CONTEXT, a node --test started from a test runs its file
    const { NODE_TEST_CONTEXT: _, ...env } = process.env;
    const run = spawnSync(process.execPath, ['--test', '--test-reporter=tap', fixture], { encoding: 'utf8', env });
    assert.equal(run.status, 1, run.stdout + run.stderr);
    assert.match(run.stdout, /1 exception\(s\) of the adapter not taken by the test/);
    assert.match(run.stdout, /unchecked listener error/);
});

test('the media elements of the page HTML and of the parser are fakes, with their attributes and children', () => {
    const adapter = loadAdapter(TIZEN_10, { html: '<div id="player"><video id="page" class="htmlvideoplayer"><track kind="subtitles"></video></div>' });
    const { document } = adapter;
    document.body.insertAdjacentHTML('beforeend', '<audio id="adjacent"></audio>');
    const inner = document.createElement('div');
    document.body.append(inner);
    inner.innerHTML = '<video id="inner"></video>';
    const outer = document.createElement('div');
    inner.append(outer);
    (outer as unknown as { outerHTML: string }).outerHTML = '<audio id="outer"></audio>';

    for (const id of ['page', 'adjacent', 'inner', 'outer']) assert.ok(document.querySelector('#' + id) instanceof FakeMedia, id);
    const page = document.querySelector('#page')!;
    assert.equal(page.getAttribute('class'), 'htmlvideoplayer');
    assert.ok(page.querySelector('track'));
    assert.equal(page.closest('#player'), document.querySelector('#player'));
    assert.equal(document.querySelector('#adjacent')!.localName, 'audio');
});

test('the fake media: ready state, errors, and a source emptied without a pause event', async () => {
    const adapter = loadAdapter(TIZEN_10, { medias: 1 });
    const [media] = adapter.medias;
    const events: string[] = [];
    for (const type of ['pause', 'emptied', 'error']) adapter.document.addEventListener(type, () => events.push(type), true);
    assert.deepEqual([media!.readyState, media!.error], [0, null]);
    await media!.play();
    media!.setTime(12);
    assert.equal(media!.readyState, 4);

    media!.fail();
    assert.deepEqual(media!.error, { code: 3, message: 'MEDIA_ERR 3' });
    assert.equal(media!.paused, false); // the browsers do not pause on an error

    media!.currentSrc = 'http://thor/stream.mkv';
    assert.equal(media!.networkState, FakeMedia.NETWORK_IDLE);
    media!.empty();
    // As in Chromium, currentSrc keeps the last source: networkState tells there is none
    assert.deepEqual([media!.paused, media!.currentSrc, media!.networkState, media!.currentTime, media!.readyState, media!.error], [true, 'http://thor/stream.mkv', FakeMedia.NETWORK_EMPTY, 0, 0, null]);
    assert.deepEqual(events, ['error', 'emptied']);
    media!.currentSrc = 'http://thor/stream.mkv'; // loaded again
    assert.equal(media!.networkState, FakeMedia.NETWORK_IDLE);
    assert.throws(() => (media as unknown as { seekable: unknown }).seekable, /HTMLMediaElement.seekable is not faked/);
});

test('focus() only takes a focusable element that is enabled and shown; body.focus() changes nothing', () => {
    const { document } = loadAdapter(TIZEN_10, { html: '<button id="a"></button><a id="link" href="#"></a><div id="tab" tabindex="-1"></div>'
        + '<div id="div"></div><a id="anchor"></a><button id="off" disabled></button><input id="secret" type="hidden">'
        + '<div class="hide"><button id="b"></button></div><div hidden><button id="c"></button></div><dialog><button id="d"></button></dialog>' });
    const element = (id: string) => document.querySelector('#' + id)!;
    for (const id of ['link', 'tab', 'a']) {
        element(id).focus();
        assert.equal(document.activeElement, element(id), id);
    }
    let focuses = 0;
    element('a').addEventListener('focus', () => focuses++);
    for (const id of ['a', 'div', 'anchor', 'off', 'secret', 'b', 'c', 'd']) {
        element(id).focus();
        assert.equal(document.activeElement, element('a'), id);
    }
    document.body.focus();
    (document.createElement('button')).focus(); // not in the document
    assert.equal(document.activeElement, element('a'));
    assert.equal(focuses, 0); // it had the focus already
});

test('showPopover: an open popover stays open without an error, another element or a removed one throws', () => {
    const { document } = loadAdapter(TIZEN_10, { html: '<div id="popover" popover="manual"></div><div id="div"></div>' });
    const popover = document.querySelector('#popover') as unknown as { showPopover(): void; remove(): void };
    popover.showPopover();
    assert.doesNotThrow(() => popover.showPopover());
    assert.equal(isPopoverOpen(popover), true);
    assert.throws(() => (document.querySelector('#div') as unknown as { showPopover(): void }).showPopover(), /InvalidStateError/);
    popover.remove();
    assert.throws(() => popover.showPopover(), /InvalidStateError/);
});

test('background(): Tizen plays the media it paused again before the app is visible, not one of the user', async () => {
    const seen: [boolean, boolean][] = [];
    const watch = async (pausedBeforeHideMs?: number): Promise<FakeMedia> => {
        const { adapter, media } = playback();
        adapter.document.addEventListener('visibilitychange', () => seen.push([adapter.document.hidden, media.paused]), true);
        await background(adapter, media, 1000, { pausedBeforeHideMs });
        return media;
    };
    assert.equal((await watch()).plays, 1); // the one of the playback: the platform does not call play()
    await watch(5000);
    assert.deepEqual(seen, [[true, true], [false, false], [true, true], [false, true]]);
});

test('asyncEvents queues the media events as tasks', async () => {
    const adapter = loadAdapter(TIZEN_10, { medias: 1, asyncEvents: true });
    const [media] = adapter.medias;
    const events: string[] = [];
    for (const type of ['play', 'playing', 'pause']) adapter.document.addEventListener(type, () => events.push(type), true);
    await media!.play();
    media!.pause();
    assert.deepEqual([events, media!.paused], [[], true]);
    await flush();
    assert.deepEqual(events, ['play', 'playing', 'pause']);
});

test('crypto.subtle.digest is a real SHA-256, resolved in a microtask of the adapter realm', async () => {
    const adapter = loadAdapter(TIZEN_10);
    const digest = adapter.evaluate('crypto.subtle.digest("SHA-256", new TextEncoder().encode("jellyfin"))') as Promise<ArrayBuffer>;
    assert.equal(adapter.evaluate('Promise'), Object.getPrototypeOf(digest).constructor);
    let resolved = false;
    void digest.then(() => { resolved = true; });
    await Promise.resolve();
    await Promise.resolve();
    assert.equal(resolved, true); // no timer, no I/O
    assert.equal(Buffer.from(await digest).toString('hex'), createHash('sha256').update('jellyfin').digest('hex'));
    // The same bytes through a view on part of a buffer, a buffer, and a DataView
    const parts = adapter.evaluate(`Promise.all([
        crypto.subtle.digest({ name: 'sha-256' }, new Uint8Array([0, 1, 2, 3]).subarray(1, 3)),
        crypto.subtle.digest('SHA-256', new Uint8Array([1, 2]).buffer),
        crypto.subtle.digest('SHA-256', new DataView(new Uint8Array([9, 1, 2]).buffer, 1))
    ])`) as Promise<ArrayBuffer[]>;
    const expected = createHash('sha256').update(Buffer.from([1, 2])).digest('hex');
    assert.deepEqual(Array.from(await parts, (buffer) => Buffer.from(buffer).toString('hex')), [expected, expected, expected]);
    await assert.rejects(adapter.evaluate('crypto.subtle.digest("SHA-1", new Uint8Array(1))') as Promise<unknown>, /SHA-1 is not faked/);
});

test('input.type is the one of the browsers: lowercase, text when missing or unknown', () => {
    const { document } = loadAdapter(TIZEN_10, { html: '<input id="a"><input id="b" type="Search"><input id="c" type="date-time"><input id="d" type="CHECKBOX">' });
    const type = (id: string): unknown => (document.querySelector('#' + id) as unknown as { type: string }).type;
    assert.deepEqual(['a', 'b', 'c', 'd'].map(type), ['text', 'search', 'text', 'checkbox']);
    const input = document.querySelector('#a') as unknown as { type: string } & ReturnType<typeof document.createElement>;
    input.type = 'RADIO';
    assert.deepEqual([input.type, input.getAttribute('type')], ['radio', 'RADIO']);
});

test('storageError: every localStorage member throws, as a disabled storage', () => {
    const adapter = loadAdapter(TIZEN_10, { storageError: true, storage: { a: '1' } });
    for (const call of ['getItem("a")', 'setItem("a", "2")', 'removeItem("a")', 'clear()', 'key(0)', 'length']) {
        assert.throws(() => adapter.evaluate('localStorage.' + call), /SecurityError/, call);
    }
    assert.deepEqual(Object.fromEntries(adapter.store), { a: '1' });

    const working = loadAdapter(TIZEN_10, { storage: { a: '1', b: '2' } }); // and subtitlerenderpgs, written at load
    assert.deepEqual(working.evaluate('[localStorage.length, localStorage.key(1), localStorage.removeItem("a"), localStorage.length, localStorage.clear(), localStorage.length].join()'), '3,b,,2,,0');
});

test("storageError 'write': only setItem throws, as a full storage", () => {
    const adapter = loadAdapter(TIZEN_10, { storageError: 'write', storage: { a: '1', b: '2' } });
    assert.throws(() => adapter.evaluate('localStorage.setItem("a", "2")'), /QuotaExceededError/);
    assert.equal(adapter.evaluate('[localStorage.getItem("a"), localStorage.removeItem("b"), localStorage.length].join()'), '1,,1');
});

test('listenerCount and inRealm', () => {
    const adapter = loadAdapter(TIZEN_10);
    const listener = (): void => undefined;
    adapter.document.addEventListener('ping', listener);
    adapter.document.addEventListener('ping', listener, true);
    assert.equal(adapter.listenerCount(adapter.document, 'ping'), 2);
    adapter.document.removeEventListener('ping', listener);
    assert.equal(adapter.listenerCount(adapter.document, 'ping'), 1);
    assert.equal(adapter.listenerCount(adapter.document.body, 'ping'), 0);

    const copy = adapter.inRealm({ list: [1, { a: null }] });
    assert.equal(Object.getPrototypeOf(copy.list), adapter.evaluate('Array.prototype'));
    assert.deepEqual(JSON.parse(JSON.stringify(copy)), { list: [1, { a: null }] });
    assert.equal(adapter.inRealm(undefined), undefined);
});

test('a built adapter older than one of its sources, or missing, is stale', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'tizen-stale-'));
    try {
        const url = (name: string): URL => pathToFileURL(path.join(dir, name) + (name.endsWith('/') ? path.sep : ''));
        writeFileSync(path.join(dir, 'a.ts'), '');
        writeFileSync(path.join(dir, 'b.ts'), '');
        writeFileSync(path.join(dir, 'tizen.js'), '');
        const old = new Date(Date.now() - 60_000);
        utimesSync(path.join(dir, 'tizen.js'), old, old);
        utimesSync(path.join(dir, 'a.ts'), old, old);
        assert.match(staleAdapter(url('tizen.js'), url('./')), /tizen\.js is older than b\.ts$/);
        utimesSync(path.join(dir, 'b.ts'), old, old);
        assert.equal(staleAdapter(url('tizen.js'), url('./')), '');
        assert.match(staleAdapter(url('none.js'), url('./')), /none\.js is missing$/);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});
