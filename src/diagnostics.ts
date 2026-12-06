// Diagnostic log: the warnings and errors of the app, kept to be sent to the Jellyfin server from
// the Tizen settings, so that a problem on the TV can be understood without a PC and its inspector

// The last lines only: the log stays small (the server takes 1 MB at most) and costs no memory
const DIAGNOSTIC_MAX_LINES = 300;
// One huge message (a page of HTML, a big object) is cut, it does not fill the log alone
const DIAGNOSTIC_MAX_LINE = 2000;

const diagnosticLines: string[] = [];
// Lines dropped because the log was full: said in its header
let diagnosticDropped = 0;
// Set while a line is recorded: a console call made meanwhile (a toJSON that warns) is not recorded,
// no endless recursion
let diagnosticRecording = false;

// No private data in the log: the query of a URL (api_key, tokens of the streams), and the token of
// an authorization header or of a "token=..." text
function redactDiagnostic(text: string): string {
    return text
        .replace(/(\b[a-z][\w+.-]*:\/\/[^\s?#"'<>]*)\?[^\s#"'<>]*/gi, '$1?…')
        .replace(/\b(api_?key|access_?token|token)(\s*[=:]\s*(?:\\?")?)[^\s"',;&\\]+/gi, '$1$2…');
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
            return JSON.stringify(value) ?? String(value);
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
        let text = redactDiagnostic(values.map(formatDiagnostic).join(' '));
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
    const error = e.error ?? e.message;
    recordDiagnostic('uncaught', e.filename ? [error, `(${e.filename}:${e.lineno}:${e.colno})`] : [error]);
}

function onDiagnosticRejection(e: PromiseRejectionEvent): void {
    recordDiagnostic('unhandled rejection', [e.reason]);
}

// The document sent to the server: the app and the TV first, then the lines, oldest first
function diagnosticDocument(): string {
    const userAgent = (pattern: RegExp): string => pattern.exec(navigator.userAgent)?.[1] ?? '?';
    const firmware = getProductInfo((productinfo) => productinfo.getFirmware?.());
    return [
        `${AppInfo.appName} ${AppInfo.appVersion}: diagnostic log`,
        `Sent: ${new Date().toISOString()}`,
        `TV model: ${getModel() ?? '?'}, firmware: ${firmware || '?'}`,
        `Tizen ${userAgent(/Tizen (\d+(?:\.\d+)?)/)}, Chromium ${userAgent(/\b(\d+\.\d+\.\d+\.\d+)\b/)}`,
        `Page: ${pageStats('en')}`,
        `Lines: ${diagnosticLines.length}${diagnosticDropped ? `, ${diagnosticDropped} older ones dropped` : ''}`,
        '',
        ...diagnosticLines
    ].join('\n') + '\n';
}

// Why the log was not sent: shown in the Tizen settings
type DiagnosticFailure = 'signedOut' | 'refused' | 'failed';

class DiagnosticSendError extends Error {
    constructor(readonly reason: DiagnosticFailure, detail: string) {
        super(detail);
    }
}

// Sends the log as a text document (POST /ClientLog/Document of the server): the server writes
// it in its log directory and answers its file name. Through window.ApiClient, which signs the
// request with the token of the signed-in user (the endpoint needs it)
async function sendDiagnosticLog(): Promise<string> {
    const api = window.ApiClient;
    if (!api?.accessToken?.()) throw new DiagnosticSendError('signedOut', 'Not signed in');
    try {
        const answer = await api.ajax({
            type: 'POST',
            url: api.getUrl('ClientLog/Document'),
            data: diagnosticDocument(),
            contentType: 'text/plain',
            dataType: 'json'
        }) as { FileName?: string; fileName?: string } | null;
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

function installDiagnostics(): void {
    captureConsole('warn');
    captureConsole('error');
    window.addEventListener('error', onDiagnosticError);
    window.addEventListener('unhandledrejection', onDiagnosticRejection);
}
