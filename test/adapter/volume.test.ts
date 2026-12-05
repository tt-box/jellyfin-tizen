/**
 * Volume commands of the Jellyfin remote control apps (src/volume.ts): GeneralCommand messages of
 * the server sockets applied to the TV with tizen.tvaudiocontrol, and the TV volume in the
 * playback reports.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FakeWebSocket, ITEM, loadAdapter, logged, plain, TIZEN_10 } from '../helpers/adapter.ts';
import type { Adapter, Page, PlaybackReport } from '../helpers/adapter.ts';

// The sockets of jellyfin-web: jellyfin-apiclient, then the SDK (same session, same messages)
const APICLIENT_SOCKET = 'ws://thor/jellyfin/socket?api_key=token&deviceId=dev';
const SDK_SOCKET = 'ws://thor/jellyfin/socket?api_key=token';

let messageIds = 0;
const command = (Name: unknown, Arguments?: unknown, MessageId: string | null = 'id' + ++messageIds): Record<string, unknown> =>
    ({ MessageType: 'GeneralCommand', Data: Arguments === undefined ? { Name } : { Name, Arguments }, ...(MessageId === null ? {} : { MessageId }) });

interface Tv { adapter: Adapter; socket: FakeWebSocket; seen: unknown[] }

/** A TV with the socket of jellyfin-web open: seen gets the messages jellyfin-web receives (listener and onmessage) */
function tv(page: Page = {}, url = APICLIENT_SOCKET): Tv {
    const adapter = loadAdapter(TIZEN_10, page);
    const socket = adapter.openSocket(url);
    const seen: unknown[] = [];
    socket.onmessage = (event) => seen.push(event.data);
    socket.addEventListener('message', () => seen.push('listener'));
    return { adapter, socket, seen };
}

// --- Commands -------------------------------------------------------------------------------------

test('SetVolume sets the TV volume, a numeric string or a number, clamped to 0-100 and rounded', () => {
    const { adapter, socket } = tv();
    for (const volume of ['40', 40, 0, '0', 100, -5, 150, '150', 40.6, ' 12 ']) socket.receive(command('SetVolume', { Volume: volume }));
    assert.deepEqual(adapter.calls.audio, ['setVolume 40', 'setVolume 40', 'setVolume 0', 'setVolume 0', 'setVolume 100', 'setVolume 0',
        'setVolume 100', 'setVolume 100', 'setVolume 41', 'setVolume 12']);
    assert.equal(adapter.audio.volume, 12);
});

test('a SetVolume without a volume is ignored, and left to jellyfin-web', () => {
    const { adapter, socket, seen } = tv();
    for (const volume of ['NaN', NaN, 'abc', '', '  ', null, true, {}, [], Infinity, '-Infinity']) socket.receive(command('SetVolume', { Volume: volume }));
    socket.receive(command('SetVolume', {}));
    socket.receive(command('SetVolume'));
    socket.receive(command('SetVolume', 'not an object'));
    assert.deepEqual(adapter.calls.audio, []);
    assert.equal(seen.length, 14 * 2);
    assert.deepEqual(adapter.calls.errors, []);
});

test('VolumeUp and VolumeDown move the TV volume by one step', () => {
    const { adapter, socket } = tv({ volume: 30 });
    socket.receive(command('VolumeUp'));
    socket.receive(command('VolumeUp'));
    socket.receive(command('VolumeDown'));
    assert.deepEqual(adapter.calls.audio, ['setVolumeUp', 'setVolumeUp', 'setVolumeDown']);
    assert.equal(adapter.audio.volume, 31);
});

test('Mute and Unmute set the TV mute', () => {
    const { adapter, socket } = tv();
    socket.receive(command('Mute'));
    assert.equal(adapter.audio.muted, true);
    socket.receive(command('Mute'));
    socket.receive(command('Unmute'));
    assert.equal(adapter.audio.muted, false);
    assert.deepEqual(adapter.calls.audio, ['setMute true', 'setMute true', 'setMute false']);
});

test('ToggleMute toggles the mute of the TV, whatever set it (the mute key of the remote)', () => {
    const { adapter, socket } = tv({ muted: true });
    socket.receive(command('ToggleMute'));
    assert.equal(adapter.audio.muted, false);
    socket.receive(command('ToggleMute'));
    assert.equal(adapter.audio.muted, true);
    adapter.audio.muted = false; // the remote of the TV
    socket.receive(command('ToggleMute'));
    assert.deepEqual(adapter.calls.audio, ['setMute false', 'setMute true', 'setMute true']);
});

test('an applied command does not reach jellyfin-web (it would mute its player too), the other messages do', () => {
    const { adapter, socket, seen } = tv();
    for (const name of ['SetVolume', 'VolumeUp', 'VolumeDown', 'Mute', 'Unmute', 'ToggleMute']) {
        const event = socket.receive(command(name, { Volume: '40' }));
        assert.equal(event._stopImmediatePropagationFlag, true, name);
    }
    assert.deepEqual(seen, []);
    assert.equal(adapter.calls.audio.length, 6);

    socket.receive(command('DisplayMessage', { Header: 'a', Text: 'b' }));
    socket.receive({ MessageType: 'Sessions', Data: [] });
    assert.equal(seen.length, 4);
});

test('a command on both sockets of the session (same MessageId) is applied once', () => {
    const { adapter, socket, seen } = tv();
    const sdk = adapter.openSocket(SDK_SOCKET);
    const sdkSeen: unknown[] = [];
    sdk.addEventListener('message', (event) => sdkSeen.push(event.data));

    const up = command('VolumeUp', undefined, 'same');
    socket.receive(up);
    sdk.receive(up);
    assert.deepEqual(adapter.calls.audio, ['setVolumeUp']);
    assert.deepEqual([seen, sdkSeen], [[], []]);

    // Other ids, or none: each one is applied
    sdk.receive(command('VolumeUp', undefined, 'other'));
    socket.receive(command('VolumeUp', undefined, null));
    sdk.receive(command('VolumeUp', undefined, null));
    socket.receive({ ...command('VolumeUp'), MessageId: 42 });
    assert.equal(adapter.calls.audio.length, 5);
});

test('the ids of the last 20 applied commands are kept, not 21', () => {
    const { adapter, socket } = tv();
    const first = command('VolumeUp', undefined, 'first');
    socket.receive(first);
    for (let i = 0; i < 19; i++) socket.receive(command('VolumeDown'));
    socket.receive(first);
    assert.equal(adapter.calls.audio.length, 20);

    socket.receive(command('VolumeDown'));
    socket.receive(first);
    assert.equal(adapter.calls.audio.length, 22);
    assert.equal(adapter.calls.audio[21], 'setVolumeUp');
});

test('a command not applied (ignored or failed) is not kept: its copy on the other socket is tried again', () => {
    const { adapter, socket, seen } = tv();
    const sdk = adapter.openSocket(SDK_SOCKET);
    const bad = command('SetVolume', { Volume: 'x' }, 'bad');
    socket.receive(bad);
    const event = sdk.receive(bad);
    assert.equal(event._stopImmediatePropagationFlag, false);
    assert.equal(seen.length, 2);
    assert.deepEqual(adapter.calls.audio, []);
});

// --- Messages and sockets that are not volume commands --------------------------------------------

test('only the sockets to the server /socket endpoint are listened to', () => {
    const adapter = loadAdapter(TIZEN_10);
    for (const url of ['ws://thor/other', 'ws://thor/socket/x', 'ws://thor/websocket', 'wss://thor/jellyfin/socketx', 'ws://socket/', 'ws://thor/embywebsocket?api_key=a']) {
        adapter.openSocket(url).receive(command('VolumeUp'));
    }
    assert.deepEqual(adapter.calls.audio, []);

    for (const url of ['ws://thor/socket', 'wss://thor:8920/jellyfin/Socket?api_key=a', 'ws://192.168.1.2:8096/socket?api_key=a&deviceId=b']) {
        adapter.openSocket(url).receive(command('VolumeUp'));
    }
    assert.equal(adapter.calls.audio.length, 3);

    // A URL object, as the SDK could give
    const socket = adapter.evaluate('new WebSocket(new URL("ws://thor/socket"))') as FakeWebSocket;
    socket.receive(command('VolumeDown'));
    assert.equal(adapter.calls.audio.length, 4);
});

test('malformed or other messages are left to jellyfin-web, without an error', () => {
    const { adapter, socket, seen } = tv({ storage: { tizenDebug: 'true' } });
    const messages: unknown[] = [
        '{"MessageType":"GeneralCommand",', 'GeneralCommand', '"GeneralCommand"', 'null', '["GeneralCommand"]', '',
        new Uint8Array([1, 2]), 42, null,
        { MessageType: 'Play', Data: { Name: 'VolumeUp' } },
        { MessageType: 'GeneralCommand' },
        { MessageType: 'GeneralCommand', Data: 'VolumeUp' },
        { MessageType: 'GeneralCommand', Data: null },
        { MessageType: 'GeneralCommand', Data: { Name: 42 } },
        { MessageType: 'GeneralCommand', Data: { Name: 'volumeup' } },
        { MessageType: 'GeneralCommand', Data: { Name: 'DisplayMessage', Arguments: { Volume: 40 } } },
        { MessageType: 'generalcommand', Data: { Name: 'VolumeUp' } },
        // Another message that names a GeneralCommand
        { MessageType: 'GeneralCommandResult', Data: { Name: 'VolumeUp' } },
        { MessageType: 'Play', Data: { Name: 'VolumeUp', Comment: 'GeneralCommand' } }
    ];
    for (const message of messages) socket.receive(message);
    assert.deepEqual(adapter.calls.audio, []);
    assert.equal(seen.length, messages.length * 2);
    assert.deepEqual(adapter.calls.errors, []);
    // The malformed JSON: a debug log
    assert.ok(logged(adapter, 'log').includes('[tizen] volume: message ignored'));
});

test('without tizen.tvaudiocontrol, WebSocket is the one of the browser and the commands go to jellyfin-web', () => {
    const native = loadAdapter(TIZEN_10, { tvaudiocontrol: false, storage: { tizenDebug: 'true' } });
    assert.equal(native.evaluate('WebSocket.name'), 'WebSocket');
    assert.equal(Object.getPrototypeOf(native.evaluate('WebSocket')), FakeWebSocket);

    const { adapter, socket, seen } = tv({ tvaudiocontrol: false });
    socket.receive(command('VolumeUp'));
    socket.receive(command('SetVolume', { Volume: 40 }));
    assert.equal(seen.length, 4);
    assert.deepEqual(adapter.calls.errors, []);
    assert.deepEqual(logged(adapter, 'error'), []);
    assert.ok(logged(native, 'log').includes('[tizen] volume: no tizen.tvaudiocontrol for install'));
});

test('a tvaudiocontrol that throws: the command goes to jellyfin-web, nothing breaks', () => {
    const { adapter, socket, seen } = tv({ tvaudiocontrol: 'throw', storage: { tizenDebug: 'true' } });
    for (const name of ['SetVolume', 'VolumeUp', 'VolumeDown', 'Mute', 'Unmute', 'ToggleMute']) socket.receive(command(name, { Volume: 40 }));
    assert.equal(seen.length, 12);
    assert.deepEqual(adapter.calls.errors, []);
    assert.deepEqual(logged(adapter, 'error'), []);
    assert.ok(logged(adapter, 'log').includes('[tizen] volume: VolumeUp failed'));
});

test('the API gone after the startup: the commands go to jellyfin-web', () => {
    const { adapter, socket, seen } = tv({ storage: { tizenDebug: 'true' } });
    (adapter.window.tizen as Record<string, unknown>).tvaudiocontrol = undefined;
    socket.receive(command('Mute'));
    assert.equal(seen.length, 2);
    assert.ok(logged(adapter, 'log').includes('[tizen] volume: no tizen.tvaudiocontrol for Mute'));
});

test('an applied command is logged with the debug logs only', () => {
    const quiet = tv();
    quiet.socket.receive(command('VolumeUp'));
    assert.deepEqual(logged(quiet.adapter, 'log').filter((message) => message.includes('volume')), []);

    const debug = tv({ storage: { tizenDebug: 'true' } });
    debug.socket.receive(command('SetVolume', { Volume: '40' }));
    assert.deepEqual(logged(debug.adapter, 'log').filter((message) => message.includes('volume')), ['[tizen] volume: SetVolume']);
});

// --- The WebSocket of the page --------------------------------------------------------------------

test('the WebSocket of the page keeps the semantics of WebSocket', () => {
    const adapter = loadAdapter(TIZEN_10);
    const check = (code: string): unknown => adapter.evaluate(code);

    // A subclass of the WebSocket of the browser
    assert.notEqual(check('WebSocket'), FakeWebSocket);
    assert.equal(Object.getPrototypeOf(Object.getPrototypeOf(check('WebSocket'))), FakeWebSocket);
    assert.deepEqual(plain(check('[WebSocket.CONNECTING, WebSocket.OPEN, WebSocket.CLOSING, WebSocket.CLOSED]')), [0, 1, 2, 3]);
    assert.equal(check('WebSocket.prototype instanceof Object.getPrototypeOf(WebSocket)'), true);

    const socket = adapter.openSocket(APICLIENT_SOCKET);
    assert.ok(socket instanceof FakeWebSocket);
    assert.equal((check('(socket) => socket instanceof WebSocket') as (socket: unknown) => boolean)(socket), true);
    assert.deepEqual([socket.OPEN, socket.CLOSED, socket.readyState], [1, 3, 1]);
    assert.equal(socket.url, APICLIENT_SOCKET);

    socket.send('{"MessageType":"KeepAlive"}');
    assert.deepEqual(socket.sent, ['{"MessageType":"KeepAlive"}']);
    assert.deepEqual(adapter.sockets, [socket]);

    // Protocols, and the errors of the browser
    const withProtocols = check('new WebSocket("ws://thor/socket", ["a", "b"])') as FakeWebSocket;
    assert.deepEqual(plain(withProtocols.protocols), ['a', 'b']);
    assert.throws(() => check('new WebSocket("ws://thor/socket").send("x")'), /CONNECTING/);
    assert.throws(() => check('new WebSocket("http://thor/socket")'), /scheme/);
    assert.throws(() => check('WebSocket("ws://thor/socket")'), /without 'new'/);

    // A URL that cannot be read again (a toString that changes): the socket opens, not listened to
    const odd = check('new WebSocket({ calls: 0, toString() { return this.calls++ ? "ws://[" : "ws://thor/socket"; } })') as FakeWebSocket;
    odd.open();
    odd.receive(command('VolumeUp'));
    assert.deepEqual(adapter.calls.audio, []);
});

// --- Playback reports -----------------------------------------------------------------------------

/** A playback whose reports jellyfin-web sends through ApiClient: returns what the server gets */
function reports(page: Page = {}): { adapter: Adapter; sent: PlaybackReport[] } {
    const adapter = loadAdapter(TIZEN_10, { medias: 1, ...page });
    const sent: PlaybackReport[] = [];
    adapter.ApiClient = {
        reportPlaybackStart: (info) => sent.push(plain(info)),
        reportPlaybackProgress: (info) => sent.push(plain(info))
    };
    void adapter.medias[0]!.play();
    return { adapter, sent };
}

// What jellyfin-web reports with physicalvolumecontrol
const JELLYFIN_REPORT = { ItemId: ITEM, VolumeLevel: 100, IsMuted: false, IsPaused: false };

test('the playback reports carry the volume and mute of the TV', () => {
    const { adapter, sent } = reports({ volume: 35, muted: true });
    adapter.ApiClient!.reportPlaybackStart!(adapter.inRealm(JELLYFIN_REPORT));
    adapter.openSocket(APICLIENT_SOCKET).receive(command('SetVolume', { Volume: '60' }));
    adapter.ApiClient!.reportPlaybackProgress!(adapter.inRealm(JELLYFIN_REPORT));
    assert.deepEqual(sent, [
        { ...JELLYFIN_REPORT, VolumeLevel: 35, IsMuted: true },
        { ...JELLYFIN_REPORT, VolumeLevel: 60, IsMuted: true }
    ]);
});

test('without the API, or when it throws, the reports are the ones of jellyfin-web', () => {
    for (const tvaudiocontrol of [false, 'throw'] as const) {
        const { adapter, sent } = reports({ tvaudiocontrol });
        adapter.ApiClient!.reportPlaybackProgress!(adapter.inRealm(JELLYFIN_REPORT));
        assert.deepEqual(sent, [JELLYFIN_REPORT], String(tvaudiocontrol));
        assert.deepEqual(adapter.calls.errors, []);
    }
});

test('a report without info goes to the server as it is', () => {
    const { adapter } = reports();
    const got: unknown[] = [];
    adapter.ApiClient = { reportPlaybackProgress: (info) => got.push(info) };
    void adapter.addMedia().play();
    adapter.ApiClient.reportPlaybackProgress!(undefined as unknown as PlaybackReport);
    adapter.ApiClient.reportPlaybackProgress!('text' as unknown as PlaybackReport);
    assert.deepEqual(got, [undefined, 'text']);
});

// --- The volume set on the TV ---------------------------------------------------------------------

test('a volume set on the TV (remote, phone) is reported 300 ms after its last change, by the playing medias', async () => {
    const adapter = loadAdapter(TIZEN_10);
    const [playing, paused] = [adapter.addMedia(), adapter.addMedia('audio')];
    await playing.play();
    const events: string[] = [];
    playing.addEventListener('volumechange', () => events.push('playing ' + adapter.audio.volume), false);
    paused.addEventListener('volumechange', () => events.push('paused'), false);
    adapter.changeTvVolume(21);
    await adapter.advance(200);
    adapter.changeTvVolume(22);
    await adapter.advance(299);
    assert.deepEqual(events, []);
    await adapter.advance(1);
    assert.deepEqual(events, ['playing 22']);
    await adapter.advance(1_000);
    assert.deepEqual(events, ['playing 22']);
});

test('without the volume listener of the TV, or when it throws, nothing breaks', () => {
    for (const tvaudiocontrol of [false, 'throw'] as const) {
        const adapter = loadAdapter(TIZEN_10, { tvaudiocontrol });
        adapter.changeTvVolume(30);
        assert.deepEqual(adapter.calls.errors, [], String(tvaudiocontrol));
    }
});
