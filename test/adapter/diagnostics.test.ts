import assert from 'node:assert/strict';
import { test } from 'node:test';
import { type Adapter, type AjaxRequest, BUILD_COMMIT, type DomElement, type DomTarget, EPOCH, FakeEvent, flush, loadAdapter, logged, type Page, SERVER, TIZEN_10 } from '../helpers/adapter.ts';

// The Settings page of jellyfin-web, with its list of preferences (see settings.test.ts)
const MENU = '<div id="myPreferencesMenuPage"><div class="verticalSection">'
    + '<a class="emby-button listItem-border" href="#/mypreferencesdisplay"><div class="listItem">Display</div></a></div></div>';

const KEY_DOWN = 40;
const KEY_ENTER = 13;
const KEY_SPACE = 32;
const SEND_LOG = '.tizenSettingsSendLog';
const TOKEN = 'a1b2c3d4e5f6token';

const isSendLog = (element: DomElement | null): boolean => !!element?.classList.contains('tizenSettingsSendLog');
/** An event of the window (error, unhandledrejection) */
const fire = (adapter: Adapter, type: string, fields: Record<string, unknown>): boolean =>
    (adapter.window as unknown as DomTarget).dispatchEvent(Object.assign(new FakeEvent(type), fields));
const text = (adapter: Adapter, selector: string): string =>
    (adapter.document.querySelector(selector) as unknown as { textContent: string } | null)?.textContent ?? '';

interface Server {
    requests: AjaxRequest[];
    /** Answer of the next requests: a value, or a rejection */
    answer: () => Promise<unknown>;
}

/** window.ApiClient of a signed-in user (token null: signed out) */
function signIn(adapter: Adapter, token: string | null = TOKEN): Server {
    const server: Server = { requests: [], answer: async () => ({ FileName: 'upload_Jellyfin for Tizen_12.4.3_20260115200000_abc.log' }) };
    adapter.ApiClient = {
        accessToken: () => token,
        getUrl: (name) => SERVER + '/' + name,
        ajax: (request) => {
            server.requests.push(request);
            return server.answer();
        }
    };
    return server;
}

/** The dialog of the Tizen settings, opened from the Settings page */
function openDialog(adapter: Adapter): void {
    adapter.document.querySelector('#myPreferencesMenuPage')!.dispatchEvent(new FakeEvent('viewshow', { bubbles: true }));
    adapter.click(adapter.document.querySelector('.lnkTizenSettings')!);
    assert.ok(adapter.document.querySelector('.tizenSettingsDialog'));
}

/** Down until the button of the diagnostic log has the focus */
function focusSendLog(adapter: Adapter): void {
    for (let i = 0; i < 20 && !isSendLog(adapter.document.activeElement); i++) adapter.press(KEY_DOWN);
    assert.ok(isSendLog(adapter.document.activeElement));
}

function load(page: Page = {}): Adapter {
    return loadAdapter(TIZEN_10, { html: MENU, model: 'QE75QN90F', firmware: 'T-PTMFDEUC-1234.5', ...page });
}

/** Sends the log from the dialog with OK of the remote: the document the server got */
async function send(adapter: Adapter, server: Server, key = KEY_ENTER): Promise<string> {
    openDialog(adapter);
    focusSendLog(adapter);
    assert.ok(adapter.press(key).defaultPrevented);
    await flush();
    assert.equal(server.requests.length, 1);
    return server.requests[0]!.data!;
}

/** The lines of the log, without the header: each from its time (a stack takes several lines of text) */
const lines = (document: string): string[] => document.slice(document.indexOf('\n\n') + 2).trimEnd().split(/\n(?=\d{4}-\d\d-\d\dT)/);

// --- Capture ----------------------------------------------------------------------------------------

test('the warnings and errors are kept with their time, the console shows the same; logs and infos are not kept', async () => {
    const adapter = load();
    const server = signIn(adapter);
    adapter.evaluate("console.warn('Cannot read', { key: 'x' }); console.error(new Error('boom', { cause: 'disk' })); console.log('quiet'); console.info('info')");
    // What the console shows: the same arguments, at the same level
    const shown = adapter.calls.logs.filter(([level]) => level === 'warn' || level === 'error');
    assert.deepEqual(shown.map(([level, first]) => [level, String(first)]).slice(-2), [['warn', 'Cannot read'], ['error', 'Error: boom']]);
    assert.deepEqual(JSON.parse(JSON.stringify(shown.at(-2)![2])), { key: 'x' });

    const kept = lines(await send(adapter, server));
    const time = new Date(EPOCH).toISOString();
    assert.equal(kept[0], time + ' warn Cannot read {"key":"x"}');
    assert.ok(kept[1]!.startsWith(time + ' error Error: boom\n    at '), kept[1]);
    assert.match(kept[1]!, /\nCaused by: disk$/);
    assert.ok(!kept.some((line) => line.includes('quiet') || line.includes(' info')));
});

test('the header gives the app, the TV and its versions, and the number of lines', async () => {
    const adapter = load();
    const server = signIn(adapter);
    adapter.evaluate("console.warn('one')");
    const [header] = (await send(adapter, server)).split('\n\n');
    assert.deepEqual(header!.split('\n'), [
        `Jellyfin for Tizen 12.4.3 (${BUILD_COMMIT}): diagnostic log`,
        'Sent: ' + new Date(EPOCH).toISOString(),
        'TV model: QE75QN90F, firmware: T-PTMFDEUC-1234.5',
        'Tizen 10.0, Chromium 130.0.6723.58',
        'APIs of the TV missing: network, tvinfo, voiceinteraction',
        // The elements when the log was sent: the dialog is open
        `Page: ${adapter.document.querySelectorAll('*').length} elements, 0 blurhash canvases (0 removed)`,
        'Keys over 16 ms: none, long animation frames: 0, JS heap: ?',
        'Lines: 1'
    ]);
});

test('a TV that cannot tell its model or firmware: question marks', async () => {
    const adapter = loadAdapter('Mozilla/5.0 (SMART-TV; LINUX; Tizen 10.0) AppleWebKit/537.36 (KHTML, like Gecko) 130.0.6723.58/10.0 TV Safari/537.36', { html: MENU, productinfo: false });
    const server = signIn(adapter);
    const document = await send(adapter, server);
    assert.match(document, /\nTV model: \?, firmware: \?\n/);
    assert.match(document, /\nAPIs of the TV missing: network, productinfo, tvinfo, voiceinteraction\n/);
});

test('the APIs an update of the TV removed are in the header', async () => {
    const adapter = loadAdapter(TIZEN_10, { html: MENU, tvaudiocontrol: false, appcommon: false });
    const server = signIn(adapter);
    assert.match(await send(adapter, server), /\nAPIs of the TV missing: appcommon, network, tvinfo, voiceinteraction, tvaudiocontrol\n/);
});

test('a huge message is cut before the search for secrets: it does not freeze the app', async () => {
    const adapter = load();
    const server = signIn(adapter);
    adapter.evaluate("console.warn('a.'.repeat(80000)); console.warn('x'.repeat(9000) + ' token=abcdef ' + 'y'.repeat(9000))");
    const kept = lines(await send(adapter, server));
    assert.deepEqual(kept.map((line) => line.length), [2031, 2031].map(() => kept[0]!.length));
    assert.ok(kept[0]!.length < 2100);
});

test('the uncaught errors and the unhandled rejections are kept, a failed response by its status', async () => {
    const adapter = load();
    const server = signIn(adapter);
    const error = adapter.evaluate("new TypeError('x is undefined')");
    fire(adapter, 'error', { error, message: 'Uncaught TypeError: x is undefined', filename: 'file:///www/main.js', lineno: 12, colno: 34 });
    // An error event without error object (a script of another origin): its message
    fire(adapter, 'error', { error: null, message: 'Script error.', filename: '', lineno: 0, colno: 0 });
    fire(adapter, 'unhandledrejection', { reason: { status: 500, url: SERVER + '/Items?api_key=' + TOKEN } });
    fire(adapter, 'unhandledrejection', { reason: undefined });

    const kept = lines(await send(adapter, server)).map((line) => line.slice(25));
    assert.match(kept[0]!, /^uncaught TypeError: x is undefined\n {4}at [^]* \(file:\/\/\/www\/main\.js:12:34\)$/);
    assert.equal(kept[1], 'uncaught Script error.');
    assert.equal(kept[2], 'unhandled rejection HTTP 500 ' + SERVER + '/Items?…');
    assert.equal(kept[3], 'unhandled rejection undefined');
});

test('the errors of a failing install at the startup are kept', async () => {
    const adapter = loadAdapter(TIZEN_10, { html: MENU, failingListener: 'click' });
    assert.ok(logged(adapter, 'error').some((message) => message.includes('failed')));
    const server = signIn(adapter);
    const kept = lines(await send(adapter, server));
    assert.match(kept[0]!, /^\S+ error \[tizen\] links failed Error: addEventListener click/);
});

test('the log keeps the last 300 lines, a very long line is cut', async () => {
    const adapter = load();
    const server = signIn(adapter);
    adapter.evaluate("for (let i = 1; i <= 350; i++) console.warn('line ' + i); console.error('x'.repeat(5000))");
    const document = await send(adapter, server);
    assert.match(document, /\nLines: 300, 51 older ones dropped\n/);
    const kept = lines(document);
    assert.equal(kept.length, 300);
    assert.match(kept[0]!, / warn line 52$/);
    assert.match(kept[298]!, / warn line 350$/);
    assert.equal(kept[299]!.length, 25 + 'error '.length + 2000 + 1);
    assert.ok(kept[299]!.endsWith('x…'));
});

test('no private data: the queries of the URLs and the tokens are left out', async () => {
    const adapter = load();
    const server = signIn(adapter);
    adapter.evaluate(`console.warn('Cannot play http://thor/jellyfin/videos/1/master.m3u8?MediaSourceId=abc&api_key=${TOKEN}#t=5 now');
        console.error('Request', { url: 'https://thor:8920/Users/1/Items?ApiKey=${TOKEN}', headers: { Authorization: 'MediaBrowser Client="Jellyfin", Token="${TOKEN}"' } });
        console.warn('ws token=${TOKEN}; access_token: ${TOKEN}')`);
    const document = await send(adapter, server);
    assert.ok(!document.includes(TOKEN), document);
    const kept = lines(document).map((line) => line.slice(25));
    assert.equal(kept[0], 'warn Cannot play http://thor/jellyfin/videos/1/master.m3u8?…#t=5 now');
    assert.equal(kept[1], String.raw`error Request {"url":"https://thor:8920/Users/1/Items?…","headers":{"Authorization":"MediaBrowser Client=\"Jellyfin\", Token=\"…\""}}`);
    assert.equal(kept[2], 'warn ws token=…; access_token: …');
});

test('no private data: the tokens and passwords of a JSON text, escaped or not, and of the headers', async () => {
    const adapter = load();
    const server = signIn(adapter);
    const credentials = { Servers: [{ Name: 'thor', AccessToken: TOKEN, UserId: 'u1' }] };
    const secrets = { 'X-Emby-Token': TOKEN, api_key: TOKEN, ApiKey: TOKEN, Pw: `a "${TOKEN}", b\\`, CurrentPassword: 'x ' + TOKEN, Name: 'thor' };
    const texts = [
        'Stored JSON credentials: ' + JSON.stringify(credentials),
        JSON.stringify(secrets),
        JSON.stringify({ body: JSON.stringify(secrets) }),
        JSON.stringify({ body: JSON.stringify({ body: JSON.stringify(secrets) }) }),
        `Authorization: Bearer ${TOKEN}, next`,
        JSON.stringify({ Authorization: 'Bearer ' + TOKEN, Name: 'thor' }),
        `X-Emby-Token: Bearer ${TOKEN}`,
        `Authorization: Basic ${TOKEN}`,
        `{ 'token': '${TOKEN}' }`,
        // Cut before its end
        `{"Pw":"a b ${TOKEN}`
    ];
    adapter.evaluate(texts.map((value) => `console.warn(${JSON.stringify(value)});`).join('') + `console.error('object', ${JSON.stringify(credentials)})`);
    const document = await send(adapter, server);
    assert.ok(!document.includes(TOKEN), document);
    const kept = lines(document).map((line) => line.slice(25));
    assert.equal(kept[0], 'warn Stored JSON credentials: {"Servers":[{"Name":"thor","AccessToken":"…","UserId":"u1"}]}');
    // A password that ends with a backslash hides a little more, never less
    assert.equal(kept[1], 'warn {"X-Emby-Token":"…","api_key":"…","ApiKey":"…","Pw":"…"CurrentPassword":"…","Name":"thor"}');
    assert.equal(kept[4], 'warn Authorization: Bearer …, next');
    assert.equal(kept[5], 'warn {"Authorization":"Bearer …","Name":"thor"}');
    assert.equal(kept[7], 'warn Authorization: Basic …');
    assert.equal(kept[8], "warn { 'token': '…' }");
    assert.equal(kept[10], 'error object {"Servers":[{"Name":"thor","AccessToken":"…","UserId":"u1"}]}');
});

test('a console call made while a line is kept is shown, not kept: no endless loop; an object that cannot be read is named', async () => {
    const adapter = load();
    const server = signIn(adapter);
    adapter.evaluate(`console.error('outer', { toJSON() { console.warn('inner'); return 'value'; } });
        const cycle = {}; cycle.self = cycle;
        console.warn('cycle', cycle);
        console.warn('unreadable', { get status() { throw new Error('getter'); } });`);
    // Shown, though it cannot be kept
    assert.ok(logged(adapter, 'warn').includes('unreadable'));
    assert.ok(logged(adapter, 'warn').includes('inner'));
    assert.ok(logged(adapter, 'error').includes('outer'));
    const kept = lines(await send(adapter, server)).map((line) => line.slice(25));
    assert.deepEqual(kept, ['error outer "value"', 'warn cycle [object Object]']);
});

// --- Sending ----------------------------------------------------------------------------------------

test('the button of the Advanced section sends the log as text to /ClientLog/Document, the file name of the server is shown and announced', async () => {
    const adapter = load();
    const server = signIn(adapter);
    openDialog(adapter);
    const button = adapter.document.querySelector(SEND_LOG)!;
    assert.equal(button.localName, 'button');
    assert.equal(button.getAttribute('type'), 'button');
    assert.equal(text(adapter, SEND_LOG), 'Send the diagnostic log to the server');
    // In the Advanced section, after the debug logs, before About
    const order = [...adapter.document.querySelectorAll('.tizenSettingsDialog .sectionTitle, .tizenSettingsDialog [data-setting="debug"], ' + SEND_LOG)]
        .map((element) => element.getAttribute('data-setting') ?? (element as unknown as { textContent: string }).textContent);
    assert.deepEqual(order.slice(-4), ['Advanced', 'debug', 'Send the diagnostic log to the server', 'About']);
    // Described by the element that shows the result
    const result = adapter.document.getElementById(button.getAttribute('aria-describedby')!)!;
    assert.match(text(adapter, '#' + result.getAttribute('id')), /^The last warnings and errors of the app/);

    focusSendLog(adapter);
    adapter.press(KEY_ENTER);
    assert.equal(text(adapter, '#' + result.getAttribute('id')), 'Sending the diagnostic log…');
    assert.equal(text(adapter, '.tizenSettingsStatus'), 'Sending the diagnostic log…');
    await flush();
    assert.deepEqual(server.requests.map(({ type, url, contentType, dataType }) => ({ type, url, contentType, dataType })),
        [{ type: 'POST', url: SERVER + '/ClientLog/Document', contentType: 'text/plain', dataType: 'json' }]);
    assert.match(server.requests[0]!.data!, /\nPage: \d+ elements, 0 blurhash canvases \(0 removed\)\n/);
    const sent = 'Diagnostic log sent to the server: upload_Jellyfin for Tizen_12.4.3_20260115200000_abc.log';
    assert.equal(text(adapter, '#' + result.getAttribute('id')), sent);
    assert.equal(text(adapter, '.tizenSettingsStatus'), sent);
    // The dialog stays open, the focus on the button
    assert.ok(isSendLog(adapter.document.activeElement));
});

test('OK of the remote as Space, and a pointer click, send the log too', async () => {
    const adapter = load();
    const server = signIn(adapter);
    await send(adapter, server, KEY_SPACE);
    adapter.click(adapter.document.querySelector(SEND_LOG)!);
    await flush();
    assert.equal(server.requests.length, 2);
    assert.ok(adapter.document.querySelector('.tizenSettingsDialog'));
});

test('OK pressed again while the log is sent sends it once', async () => {
    const adapter = load();
    const server = signIn(adapter);
    let answer: (value: unknown) => void = () => {};
    server.answer = () => new Promise((resolve) => { answer = resolve; });
    openDialog(adapter);
    focusSendLog(adapter);
    adapter.press(KEY_ENTER);
    adapter.press(KEY_SPACE);
    await flush();
    assert.equal(server.requests.length, 1);
    // A server that answers in camelCase
    answer({ fileName: 'upload_1.log' });
    await flush();
    assert.equal(text(adapter, '.tizenSettingsStatus'), 'Diagnostic log sent to the server: upload_1.log');
    adapter.press(KEY_ENTER);
    await flush();
    assert.equal(server.requests.length, 2);
});

test('signed out (no ApiClient, or no token): nothing is sent, the user is told to sign in', async () => {
    for (const token of [undefined, null]) {
        const adapter = load();
        const server = token === undefined ? undefined : signIn(adapter, token);
        openDialog(adapter);
        focusSendLog(adapter);
        adapter.press(KEY_ENTER);
        await flush();
        assert.equal(server?.requests.length ?? 0, 0);
        assert.equal(text(adapter, '.tizenSettingsStatus'), 'Not sent: sign in to a server first.');
        assert.ok(logged(adapter, 'warn').includes('Cannot send the diagnostic log'));
    }
});

test('a refusal of the server, an expired session, a server error or no network: the reason is shown', async () => {
    const cases: [reason: () => unknown, message: string][] = [
        [() => ({ status: 403, url: SERVER + '/ClientLog/Document' }), 'Not sent: the server refuses the logs of the apps (AllowClientLogUpload of its configuration).'],
        [() => ({ status: 401, url: SERVER + '/ClientLog/Document' }), 'Not sent: sign in to a server first.'],
        [() => ({ status: 500, url: SERVER + '/ClientLog/Document' }), 'Not sent: the server cannot be reached (HTTP 500).'],
        [() => new TypeError('Failed to fetch'), 'Not sent: the server cannot be reached (Failed to fetch).'],
        [() => 'Request cannot be null', 'Not sent: the server cannot be reached (Request cannot be null).']
    ];
    for (const [reason, message] of cases) {
        const adapter = load();
        const server = signIn(adapter);
        server.answer = () => Promise.reject(reason());
        await send(adapter, server);
        assert.equal(text(adapter, '.tizenSettingsStatus'), message);
        assert.equal(text(adapter, '#tizenSettingsSendLogResult'), message);
    }
});

test('in French', async () => {
    const adapter = load({ html: MENU.replace('<div id', '<div lang="fr" id') });
    (adapter.document as unknown as { documentElement: DomElement }).documentElement.setAttribute('lang', 'fr');
    const server = signIn(adapter);
    openDialog(adapter);
    assert.equal(text(adapter, SEND_LOG), 'Envoyer le journal de diagnostic au serveur');
    focusSendLog(adapter);
    adapter.press(KEY_ENTER);
    assert.equal(text(adapter, '.tizenSettingsStatus'), 'Envoi du journal de diagnostic…');
    await flush();
    assert.equal(server.requests.length, 1);
    assert.equal(text(adapter, '.tizenSettingsStatus'), 'Journal de diagnostic envoyé au serveur : upload_Jellyfin for Tizen_12.4.3_20260115200000_abc.log');
    // The log itself stays in English, for the administrator of the server
    assert.match(server.requests[0]!.data!, /\nPage: \d+ elements, 0 blurhash canvases \(0 removed\)\n/);
    server.answer = () => Promise.reject({ status: 403 });
    adapter.press(KEY_ENTER);
    await flush();
    assert.match(text(adapter, '.tizenSettingsStatus'), /^Non envoyé : le serveur refuse/);
});

// --- Responsiveness -------------------------------------------------------------------------------

/** The rows of About for the responsiveness: [label, value] */
function responsiveness(adapter: Adapter): string[][] {
    openDialog(adapter);
    return [...adapter.document.querySelectorAll('.tizenSettingsAboutRow')].slice(-3)
        .map((row) => ['.tizenSettingsAboutLabel', '.tizenSettingsAboutValue'].map((selector) => row.querySelector(selector)?.textContent ?? ''));
}

test('the keys slower than a frame: p75 and max of their time to the next paint, observed from the start', async () => {
    const adapter = load({ heap: 89128960 });
    assert.deepEqual(adapter.observedTypes, ['event', 'long-animation-frame']);
    // 8 ms: under the threshold of 16 ms (not 104 ms, the default of Event Timing); clicks are not keys
    adapter.performanceEntries('event', [24, 40, 16, 200, 32, 8].map((duration) => ({ name: 'keydown', duration })));
    adapter.performanceEntries('event', [{ name: 'click', duration: 300 }]);
    adapter.performanceEntries('long-animation-frame', [{ duration: 80 }, { duration: 120 }]);
    adapter.performanceEntries('long-animation-frame', [{ duration: 60 }]);
    assert.deepEqual(responsiveness(adapter), [
        ['Keys slower than a frame', 'p75 40 ms · max 200 ms · 5 keys'],
        ['Long animation frames', '3'],
        ['JS memory', '85 MB']
    ]);
    adapter.document.querySelector('.tizenSettingsClose')!.dispatchEvent(new FakeEvent('click', { bubbles: true }));

    const server = signIn(adapter);
    const [header] = (await send(adapter, server)).split('\n\n');
    assert.ok(header!.split('\n').includes('Keys over 16 ms: p75 40 ms, max 200 ms (5 keys), long animation frames: 3, JS heap: 85 MB'), header);
});

test('the last 200 keys only; one key; in French', () => {
    const adapter = load();
    adapter.performanceEntries('event', [{ name: 'keydown', duration: 25.4 }]);
    assert.deepEqual(responsiveness(adapter)[0], ['Keys slower than a frame', 'p75 25 ms · max 25 ms · 1 key']);

    const french = load();
    (french.document as unknown as { documentElement: DomElement }).documentElement.setAttribute('lang', 'fr');
    french.performanceEntries('event', [...Array.from({ length: 50 }, () => 1000), ...Array.from({ length: 200 }, (_, i) => 20 + i % 2)]
        .map((duration) => ({ name: 'keydown', duration })));
    assert.deepEqual(responsiveness(french), [
        ["Touches plus lentes qu'une image", 'p75 21 ms · max 21 ms · 200 touches'],
        ["Images d'animation longues", '0'],
        ['Mémoire JS', '—']
    ]);

    const one = load({ heap: 1048576 });
    (one.document as unknown as { documentElement: DomElement }).documentElement.setAttribute('lang', 'fr');
    one.performanceEntries('event', [{ name: 'keydown', duration: 16 }]);
    assert.deepEqual(responsiveness(one).map(([, value]) => value), ['p75 16 ms · max 16 ms · 1 touche', '0', '1 Mo']);
});

test('a TV without long animation frames, without Event Timing, or whose observers fail: dashes, the app goes on', async () => {
    const noFrames = load({ entryTypes: ['event', 'paint'] });
    assert.deepEqual(noFrames.observedTypes, ['event']);
    assert.deepEqual(responsiveness(noFrames).map(([, value]) => value), ['0 keys', '—', '—']);

    const none = load({ entryTypes: false });
    assert.deepEqual(responsiveness(none).map(([, value]) => value), ['—', '—', '—']);
    const server = signIn(none);
    none.document.querySelector('.tizenSettingsClose')!.dispatchEvent(new FakeEvent('click', { bubbles: true }));
    const [header] = (await send(none, server)).split('\n\n');
    assert.ok(header!.split('\n').includes('Keys over 16 ms: not measured, long animation frames: ?, JS heap: ?'), header);

    const failing = load({ entryTypes: 'throw' });
    assert.deepEqual(failing.observedTypes, []);
    assert.deepEqual(logged(failing, 'warn'), ['Cannot observe event', 'Cannot observe long-animation-frame']);
    assert.deepEqual(responsiveness(failing).map(([, value]) => value), ['—', '—', '—']);
});

test('no private data: the user and password of a URL, a password of several words without quotes', async () => {
    const adapter = load();
    const server = signIn(adapter);
    adapter.evaluate(`console.warn('Cannot reach https://bob:${TOKEN}@media.example/web/?a=1 now'); console.warn('ws://${TOKEN}@thor:8096'); console.warn('Password: my long ${TOKEN}\\nnext line'); console.warn('Pw=a ${TOKEN}'); console.warn('mail bob@example.com http://thor/a@b')`);
    const document = await send(adapter, server);
    assert.ok(!document.includes(TOKEN) && !document.includes('bob:') && !document.includes('my long'), document);
    assert.deepEqual(lines(document).map((line) => line.slice(25)), [
        'warn Cannot reach https://…@media.example/web/?… now', 'warn ws://…@thor:8096', 'warn Password: …\nnext line', 'warn Pw=…', 'warn mail bob@example.com http://thor/a@b'
    ]);
});

test('a server that never answers: the log can be sent again after 30 s', async () => {
    const adapter = load();
    const server = signIn(adapter);
    server.answer = () => new Promise(() => {});
    await send(adapter, server);
    await adapter.advance(29_999);
    adapter.press(KEY_ENTER);
    assert.equal(server.requests.length, 1);
    await adapter.advance(1);
    assert.match(text(adapter, '.tizenSettingsStatus'), /30000 ms/);
    adapter.press(KEY_ENTER);
    assert.equal(server.requests.length, 2);
});
