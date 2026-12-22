/**
 * Web APIs newer than Chromium 130, the browser of the supported TV (Tizen 10), by their name: one
 * list for the static check of www/tizen.js (test/contract.test.ts) and for the harness
 * (test/helpers/adapter.ts), which removes them from the adapter realm. The versions are those of
 * the MDN data (test/adapter/tizen10.test.ts checks them, and that no builtin of Node.js is missing
 * here); the whole DOM is checked by type (test/helpers/compat.ts).
 *
 * Each entry: the first Chromium version with the API, a name for the failures, the pattern of its
 * use in the adapter code (comments removed), and what the harness removes from the adapter realm
 * (paths from the global object), or for the DOM, which linkedom does not have, its paths in the data.
 */
export interface LaterApi {
    readonly since: number;
    readonly name: string;
    readonly pattern: RegExp;
    readonly remove?: readonly string[];
    readonly dom?: readonly string[];
}

export const LATER_APIS: readonly LaterApi[] = [
    { since: 133, name: 'Atomics.pause', pattern: /\bAtomics\.pause\b/, remove: ['Atomics.pause'] },
    { since: 133, name: 'moveBefore', pattern: /\bmoveBefore\b/, dom: ['api.Element.moveBefore', 'api.Document.moveBefore', 'api.DocumentFragment.moveBefore'] },
    { since: 134, name: 'Error.isError', pattern: /\bError\.isError\b/, remove: ['Error.isError'] },
    {
        since: 134, name: 'DisposableStack', pattern: /\b(?:Async)?DisposableStack\b|\bSuppressedError\b|\bSymbol\.(?:asyncDispose|dispose)\b/,
        remove: ['DisposableStack', 'AsyncDisposableStack', 'SuppressedError']
    },
    // The attribute too, in the markup
    { since: 134, name: 'dialog closedBy', pattern: /\bclosedby\b/i, dom: ['api.HTMLDialogElement.closedBy', 'html.elements.dialog.closedby'] },
    // Also on CloseWatcher (Chromium 126), which the adapter does not use
    { since: 134, name: 'dialog requestClose', pattern: /\brequestClose\b/, dom: ['api.HTMLDialogElement.requestClose'] },
    {
        since: 135, name: 'Float16Array', pattern: /\bFloat16Array\b|\bMath\.f16round\b|\.(?:get|set)Float16\(/,
        remove: ['Float16Array', 'Math.f16round', 'DataView.prototype.getFloat16', 'DataView.prototype.setFloat16']
    },
    { since: 136, name: 'RegExp.escape', pattern: /\bRegExp\.escape\b/, remove: ['RegExp.escape'] },
    {
        since: 140, name: 'Uint8Array base64 and hex', pattern: /\bUint8Array\.from(?:Base64|Hex)\b|\.(?:toBase64|toHex|setFromBase64|setFromHex)\(/,
        remove: ['Uint8Array.fromBase64', 'Uint8Array.fromHex', 'Uint8Array.prototype.toBase64', 'Uint8Array.prototype.toHex', 'Uint8Array.prototype.setFromBase64', 'Uint8Array.prototype.setFromHex']
    },
    { since: 144, name: 'Temporal', pattern: /\bTemporal\.|\btoTemporalInstant\b/, remove: ['Temporal', 'Date.prototype.toTemporalInstant'] },
    {
        since: 145, name: 'Map getOrInsert', pattern: /\.getOrInsert(?:Computed)?\(/,
        remove: ['Map.prototype.getOrInsert', 'Map.prototype.getOrInsertComputed', 'WeakMap.prototype.getOrInsert', 'WeakMap.prototype.getOrInsertComputed']
    },
    { since: 146, name: 'Iterator.concat', pattern: /\bIterator\.concat\b/, remove: ['Iterator.concat'] },
    { since: 147, name: 'Math.sumPrecise', pattern: /\bMath\.sumPrecise\b/, remove: ['Math.sumPrecise'] }
];

/** First Chromium version of an API of the list, by its name */
export function sinceChromium(name: string): number {
    const api = LATER_APIS.find((entry) => entry.name === name);
    if (!api) throw new Error('No API ' + name + ' in test/fixtures/chromium.ts');
    return api.since;
}
