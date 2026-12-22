/**
 * Runs the scripts of the CI (.github/) in the tests: bash with a fake gh, whose answers each test writes.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

export const REPO = path.resolve(import.meta.dirname, '../..');

// On Windows, the bash of Git: the one in the PATH may be the bash of WSL
const BASH = process.platform === 'win32'
    ? path.resolve(execFileSync('git', ['--exec-path'], { encoding: 'utf8' }).trim(), '../../../bin/bash.exe')
    : 'bash';

/** The run: script of a step of a workflow, by the name of the step */
export function stepScript(workflow: string, step: string): string {
    const lines = readFileSync(path.join(REPO, '.github/workflows', workflow), 'utf8').split('\n');
    const start = lines.findIndex((line) => line.trim() === `- name: ${step}`);
    const run = lines.findIndex((line, index) => index > start && line.trim() === 'run: |');
    if (start === -1 || run === -1) throw new Error(`No step "${step}" with a script in ${workflow}`);
    const indent = (lines[run] ?? '').search(/\S/) + 2;
    const end = lines.findIndex((line, index) => index > run && line.trim() !== '' && line.search(/\S/) < indent);
    return lines.slice(run + 1, end === -1 ? undefined : end).map((line) => line.slice(indent)).join('\n');
}

const FAKE_GH = [
    '#!/usr/bin/env bash',
    String.raw`echo "$(tr "\n" " " <<< "$*")" >> "$GH_CALLS"`,
    'filter=.',
    'for ((i = 1; i <= $#; i++)); do',
    '    if [ "${!i}" = --jq ]; then i=$((i + 1)); filter=${!i}; fi',
    'done',
    'answer() {',
    'ANSWER',
    '}',
    'answer "$@" > "$GH_CALLS.json" || exit 1',
    String.raw`case "$*" in *vnd.github.raw*) cat "$GH_CALLS.json" ;; *) jq -r "$filter" "$GH_CALLS.json" | tr -d "\r" ;; esac`,
    ''
].join('\n');

export interface BashResult {
    status: number | null;
    output: string;
    /** The calls of gh, one line each */
    gh: string[];
    /** GITHUB_OUTPUT */
    outputs: string;
    /** GITHUB_STEP_SUMMARY */
    summary: string;
}

/**
 * Runs a script as GitHub Actions does (bash -e, with pipefail when asked). gh is the body of the fake
 * gh: it prints the JSON answer to "$*"; the --jq option is applied here, as gh does.
 */
export function runBash(script: string, { cwd = REPO, env = {}, gh = '', pipefail = false }: { cwd?: string; env?: Record<string, string>; gh?: string; pipefail?: boolean } = {}): BashResult {
    const dir = mkdtempSync(path.join(tmpdir(), 'jellyfin-tizen-bash-'));
    const file = (name: string): string => path.join(dir, name).replaceAll('\\', '/');
    const read = (name: string): string => readFileSync(file(name), 'utf8');
    try {
        for (const name of ['calls', 'outputs', 'summary']) writeFileSync(file(name), '');
        writeFileSync(file('gh'), FAKE_GH.replace('ANSWER', () => gh || ':'));
        chmodSync(file('gh'), 0o755);
        writeFileSync(file('script.sh'), script);
        const result = spawnSync(BASH, ['--noprofile', '--norc', '-e', ...(pipefail ? ['-o', 'pipefail'] : []), file('script.sh')], {
            cwd,
            encoding: 'utf8',
            env: {
                ...process.env,
                PATH: dir + path.delimiter + process.env.PATH,
                GH_CALLS: file('calls'),
                GITHUB_REPOSITORY: 'tt-box/jellyfin-tizen',
                GITHUB_OUTPUT: file('outputs'),
                GITHUB_STEP_SUMMARY: file('summary'),
                RUNNER_TEMP: dir,
                ...env
            }
        });
        if (result.error) throw result.error;
        return {
            status: result.status,
            output: result.stdout + result.stderr,
            gh: read('calls').split('\n').filter(Boolean),
            outputs: read('outputs'),
            summary: read('summary')
        };
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
}
