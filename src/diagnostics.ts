// Diagnostic log: the warnings and errors of the app, kept to be sent to the Jellyfin server from
// the Tizen settings, so that a problem on the TV can be understood without a PC and its inspector

// The last lines only: the log stays small (the server takes 1 MB at most) and costs no memory
const DIAGNOSTIC_MAX_LINES = 300;
// One huge message (a page of HTML, a big object) is cut, it does not fill the log alone
const DIAGNOSTIC_MAX_LINE = 2000;
// What is searched for secrets, before the cut above: the time it takes grows faster than the text
const DIAGNOSTIC_MAX_REDACTED = 10000;

const diagnosticLines: string[] = [];
// Lines dropped because the log was full: said in its header
let diagnosticDropped = 0;
// Set while a line is recorded: a console call made meanwhile (a toJSON that warns) is not recorded,
// no endless recursion
let diagnosticRecording = false;

// The name of a secret, its quote (JSON, escaped when the JSON is in a string) and its = or :
const SECRET_NAME = String.raw`\b(?:\w*(?:token|password|pw|secret)|api_?key)(?:\\*["'])?\s*[=:]\s*`;
// A quoted value goes to its closing quote (same escapes), or to the end of the text
const QUOTED_SECRET = new RegExp(String.raw`(${SECRET_NAME})(\\*["'])[^]*?(?:(?<!\\)\2|$)`, 'gi');
// A password without quotes may have spaces: hidden to the end of the line
const BARE_PASSWORD = /(\b\w*(?:password|pw)(?:\\*["'])?\s*[=:]\s*)[^\s"'\\][^\r\n]*/gi;
const BARE_SECRET = new RegExp(String.raw`(${SECRET_NAME})[^\s"',;&\\]+`, 'gi');

// No private data in the log: the query of a URL (api_key, tokens of the streams) and its
// user:password@, the tokens and
// passwords of a JSON text, an authorization header or a "token=..." text
function redactDiagnostic(text: string): string {
    return text
        .replaceAll(/(\b[a-z][\w+.-]*:\/\/)[^\s/?#"'<>]*@/gi, '$1…@')
        .replaceAll(/(\b[a-z][\w+.-]*:\/\/[^\s?#"'<>]*)\?[^\s#"'<>]*/gi, '$1?…')
        .replaceAll(/\b(bearer|authorization\W+basic)\s+[^\s"',;\\]+/gi, '$1 …')
        .replaceAll(QUOTED_SECRET, '$1$2…$2')
        .replaceAll(BARE_PASSWORD, '$1…')
        .replaceAll(BARE_SECRET, '$1…');
}

// Not only instanceof: an error of another realm (an iframe) is an error too
const isError = (value: unknown): value is Error => value instanceof Error || Object.prototype.toString.call(value) === '[object Error]';

// One value of a console call, as text: the stack of an error (its message in the first line), the
// status and URL of a failed response of jellyfin-apiclient, JSON for the other objects
function formatDiagnostic(value: unknown): string {
    if (typeof value === 'string') return value;
    if (isError(value)) {
        const error = value;
        const text = error.stack?.includes(error.message) ? error.stack : `${error.name}: ${error.message}\n${error.stack ?? ''}`;
        return error.cause === undefined ? text : `${text}\nCaused by: ${formatDiagnostic(error.cause)}`;
    }
    if (value && typeof value === 'object') {
        const response = value as { status?: unknown; url?: unknown };
        if (typeof response.status === 'number' && typeof response.url === 'string') return `HTTP ${response.status} ${response.url}`;
        try {
            return JSON.stringify(value) ?? Object.prototype.toString.call(value);
        } catch {
            // A cycle, a toJSON that throws
            return Object.prototype.toString.call(value);
        }
    }
    return String(value);
}

function recordDiagnostic(level: string, values: readonly unknown[]): void {
    if (diagnosticRecording) return;
    diagnosticRecording = true;
    try {
        let text = redactDiagnostic(values.map(formatDiagnostic).join(' ').slice(0, DIAGNOSTIC_MAX_REDACTED));
        if (text.length > DIAGNOSTIC_MAX_LINE) text = text.slice(0, DIAGNOSTIC_MAX_LINE) + '…';
        diagnosticLines.push(`${new Date().toISOString()} ${level} ${text}`);
        if (diagnosticLines.length > DIAGNOSTIC_MAX_LINES) {
            diagnosticLines.shift();
            diagnosticDropped++;
        }
    } catch {
        // Never a failure of the console call itself (and no console call here: no recursion)
    } finally {
        diagnosticRecording = false;
    }
}

// The console shows the same arguments as before, from the same console method
function captureConsole(level: 'warn' | 'error'): void {
    const original = console[level];
    console[level] = function (this: Console, ...values: unknown[]): void {
        recordDiagnostic(level, values);
        original.apply(this, values);
    };
}

// An uncaught exception of a script (a resource that fails to load does not bubble to the window)
function onDiagnosticError(e: ErrorEvent): void {
    const error: unknown = e.error ?? e.message;
    recordDiagnostic('uncaught', e.filename ? [error, `(${e.filename}:${e.lineno}:${e.colno})`] : [error]);
}

function onDiagnosticRejection(e: PromiseRejectionEvent): void {
    recordDiagnostic('unhandled rejection', [e.reason]);
}

// What uses them only stops when an update of the TV removes one: said in the log
const SAMSUNG_APIS = ['appcommon', 'avinfo', 'network', 'productinfo', 'tvinfo', 'voiceinteraction'];
const TIZEN_APIS = ['tvaudiocontrol', 'tvinputdevice'];

function missingApis(): string[] {
    const missing = (apis: unknown, names: string[]): string[] => names.filter((name) => !(apis as Record<string, unknown> | undefined)?.[name]);
    return [
        ...missing(typeof webapis === 'undefined' ? undefined : webapis, SAMSUNG_APIS),
        ...missing(typeof tizen === 'undefined' ? undefined : tizen, TIZEN_APIS)
    ];
}

// The document sent to the server: the app and the TV first, then the lines, oldest first
function diagnosticDocument(): string {
    const userAgent = (pattern: RegExp): string => pattern.exec(navigator.userAgent)?.[1] ?? '?';
    const firmware = getProductInfo((productinfo) => productinfo.getFirmware?.());
    return [
        `${AppInfo.appName} ${AppInfo.appVersion} (${BUILD_COMMIT}): diagnostic log`,
        `Sent: ${new Date().toISOString()}`,
        `TV model: ${getModel() ?? '?'}, firmware: ${firmware || '?'}`,
        `Tizen ${userAgent(/Tizen (\d+(?:\.\d+)?)/)}, Chromium ${userAgent(/\b(\d+\.\d+\.\d+\.\d+)\b/)}`,
        `APIs of the TV missing: ${missingApis().join(', ') || 'none'}`,
        `Page: ${pageStats(texts('en').about)}`,
        responsivenessLine(),
        `Lines: ${diagnosticLines.length}${diagnosticDropped ? `, ${diagnosticDropped} older ones dropped` : ''}`,
        '',
        ...diagnosticLines
    ].join('\n') + '\n';
}

// Why the log was not sent: shown in the Tizen settings
type DiagnosticFailure = 'signedOut' | 'refused' | 'failed';

class DiagnosticSendError extends Error {
    override readonly name = 'DiagnosticSendError';

    constructor(readonly reason: DiagnosticFailure, detail: string) {
        super(detail);
    }
}

// The log is up to 600 kB: more time than for a request
const DIAGNOSTIC_SEND_TIMEOUT = 30000;

// Sends the log as a text document (POST /ClientLog/Document of the server): the server writes
// it in its log directory and answers its file name. Through window.ApiClient, which signs the
// request with the token of the signed-in user (the endpoint needs it)
async function sendDiagnosticLog(): Promise<string> {
    const api = window.ApiClient;
    if (!api?.accessToken?.()) throw new DiagnosticSendError('signedOut', 'Not signed in');
    try {
        const answer = await answerInTime(api.ajax({
            type: 'POST',
            url: api.getUrl('ClientLog/Document'),
            data: diagnosticDocument(),
            contentType: 'text/plain',
            dataType: 'json'
        }), DIAGNOSTIC_SEND_TIMEOUT) as { FileName?: string; fileName?: string } | null;
        return answer?.FileName ?? answer?.fileName ?? '';
    } catch (error) {
        // jellyfin-apiclient rejects with the response: 403 when the server does not take client
        // logs (AllowClientLogUpload of its configuration)
        const status = (error as { status?: unknown } | null)?.status;
        if (status === 403) throw new DiagnosticSendError('refused', 'HTTP 403');
        if (status === 401) throw new DiagnosticSendError('signedOut', 'HTTP 401');
        throw new DiagnosticSendError('failed', typeof status === 'number' ? `HTTP ${status}` : isError(error) ? error.message : String(error));
    }
}

// --- Responsiveness -------------------------------------------------------------------------------

// How fast the app answers the remote, for the diagnostics (About of the Tizen settings, and the
// header of the log): the time from a key to the next paint (Event Timing), the long animation
// frames, the memory of the scripts. Observed from the start (src/main.ts), at little cost

// The last keys only: the percentile of a rolling window, whatever the time the app runs
const RESPONSIVENESS_SAMPLES = 200;
// The smallest duration Event Timing reports (a frame at 60 Hz): a quicker key is not counted
const KEY_LATENCY_THRESHOLD = 16;

// Durations (ms) of the last keydowns slower than the threshold, oldest first
const keyLatencies: number[] = [];
// Set when the TV reports them: undefined is "not measured", not 0
let keyLatencyObserved = false;
let longAnimationFrames: number | undefined;

interface KeyLatency {
    count: number;
    p75: number;
    max: number;
}

function onEventTiming(list: PerformanceObserverEntryList): void {
    for (const entry of list.getEntries()) {
        if (entry.name !== 'keydown') continue;
        keyLatencies.push(entry.duration);
        if (keyLatencies.length > RESPONSIVENESS_SAMPLES) keyLatencies.shift();
    }
}

function onLongAnimationFrames(list: PerformanceObserverEntryList): void {
    longAnimationFrames = (longAnimationFrames ?? 0) + list.getEntries().length;
}

// An entry type the browser has (feature detection): false when it does not, or cannot observe it
function observePerformance(type: string, options: { durationThreshold?: number }, callback: (list: PerformanceObserverEntryList) => void): boolean {
    if (!PerformanceObserver.supportedEntryTypes?.includes(type)) return false;
    try {
        // buffered: the entries from before the observer too (the startup)
        new PerformanceObserver(callback).observe({ type, buffered: true, ...options });
        return true;
    } catch (error) {
        console.warn(`Cannot observe ${type}`, error);
        return false;
    }
}

// The smallest value of the slowest quarter: nearest rank
function percentile(values: readonly number[], fraction: number): number {
    const sorted = values.toSorted((a, b) => a - b);
    return sorted[Math.max(Math.ceil(sorted.length * fraction) - 1, 0)] ?? 0;
}

// undefined: the TV does not report the keys (no Event Timing); count 0: no key slower than 16 ms
function getKeyLatency(): KeyLatency | undefined {
    if (!keyLatencyObserved) return undefined;
    return {
        count: keyLatencies.length,
        p75: Math.round(percentile(keyLatencies, 0.75)),
        max: Math.round(Math.max(0, ...keyLatencies))
    };
}

function getLongAnimationFrames(): number | undefined {
    return longAnimationFrames;
}

// The heap of the scripts in MB, when the browser tells it (performance.memory, Chromium only)
function getJsHeapSize(): number | undefined {
    const used = (performance as Performance & { memory?: { usedJSHeapSize?: number } }).memory?.usedJSHeapSize;
    return typeof used === 'number' ? Math.round(used / 1048576) : undefined;
}

// One line of the header of the log
function responsivenessLine(): string {
    const latency = getKeyLatency();
    const keys = latency ? latency.count ? `p75 ${latency.p75} ms, max ${latency.max} ms (${latency.count} keys)` : 'none' : 'not measured';
    const heap = getJsHeapSize();
    return `Keys over ${KEY_LATENCY_THRESHOLD} ms: ${keys}, long animation frames: ${longAnimationFrames ?? '?'}, JS heap: ${heap === undefined ? '?' : heap + ' MB'}`;
}

function installResponsiveness(): void {
    if (typeof PerformanceObserver === 'undefined') return;
    keyLatencyObserved = observePerformance('event', { durationThreshold: KEY_LATENCY_THRESHOLD }, onEventTiming);
    if (observePerformance('long-animation-frame', {}, onLongAnimationFrames)) longAnimationFrames ??= 0;
}

function installDiagnostics(): void {
    captureConsole('warn');
    captureConsole('error');
    window.addEventListener('error', onDiagnosticError);
    window.addEventListener('unhandledrejection', onDiagnosticRejection);
}
