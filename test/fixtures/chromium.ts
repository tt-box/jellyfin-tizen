/**
 * Web APIs newer than Chromium 130, the browser of the supported TV (Tizen 10): one list for the
 * static check of www/tizen.js (test/contract.test.ts) and for the harness
 * (test/helpers/adapter.ts), which removes them from the adapter realm.
 *
 * Each entry: the first Chromium version with the API, a name for the failures, the pattern of its
 * use in the adapter code (comments removed), and what the harness removes from the adapter realm
 * (paths from the global object).
 */
export interface LaterApi {
    readonly since: number;
    readonly name: string;
    readonly pattern: RegExp;
    readonly remove?: readonly string[];
}

export const LATER_APIS: readonly LaterApi[] = [
    { since: 134, name: 'Error.isError', pattern: /\bError\.isError\b/, remove: ['Error.isError'] },
    {
        since: 135, name: 'Float16Array', pattern: /\bFloat16Array\b|\bMath\.f16round\b|\.(?:get|set)Float16\(/,
        remove: ['Float16Array', 'Math.f16round', 'DataView.prototype.getFloat16', 'DataView.prototype.setFloat16']
    },
    { since: 136, name: 'RegExp.escape', pattern: /\bRegExp\.escape\b/, remove: ['RegExp.escape'] }
];

/** First Chromium version of an API of the list, by its name */
export function sinceChromium(name: string): number {
    const api = LATER_APIS.find((entry) => entry.name === name);
    if (!api) throw new Error('No API ' + name + ' in test/fixtures/chromium.ts');
    return api.since;
}
