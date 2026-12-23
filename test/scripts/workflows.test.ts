import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { type BashResult, REPO, runBash, stepScript } from '../helpers/bash.ts';

const WORKFLOWS = path.join(REPO, '.github/workflows');

test('every workflow declares its permissions, and none uses a signing secret', () => {
    for (const name of readdirSync(WORKFLOWS)) {
        const text = readFileSync(path.join(WORKFLOWS, name), 'utf8');
        // At the top level: for all its jobs, whatever the default of the repository
        assert.match(text, /^permissions:\n {2}\S/m, name);
        assert.doesNotMatch(text, /TIZEN_(AUTHOR|DISTRIBUTOR)|security-profiles/, name);
    }
});

// --- Maintain: the next version

const CHECK = stepScript('maintain.yml', 'Check if a release is needed');

/** The outputs of the step, for a repository with these tags (on its first commit) and releases */
function nextVersion({ tags = [], releases = [], current = '12.4.3', web = 'v12.4' }: { tags?: string[]; releases?: { tagName: string; isDraft: boolean }[]; current?: string; web?: string }): Record<string, string> {
    const repo = mkdtempSync(path.join(tmpdir(), 'jellyfin-tizen-maintain-'));
    const git = (...args: string[]): string => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd: repo, encoding: 'utf8' });
    try {
        git('init', '-q');
        writeFileSync(path.join(repo, '.jellyfin-web-version'), web + '\n');
        writeFileSync(path.join(repo, 'package.json'), JSON.stringify({ version: current }));
        writeFileSync(path.join(repo, 'package-lock.json'), '{}');
        git('add', '.');
        git('commit', '-qm', 'app');
        for (const tag of tags) git('tag', tag);
        const published = releases.filter((release) => !release.isDraft);
        const result = runBash(CHECK, {
            cwd: repo,
            env: { APP_FILES: '.jellyfin-web-version', FORCE: 'false' },
            gh: `case "$*" in
                "release list"*--exclude-drafts*) echo '${JSON.stringify(published)}' ;;
                "release list"*) echo '${JSON.stringify(releases)}' ;;
                "release view"*) ${published[0] ? `echo '${JSON.stringify(published[0])}'` : 'return 1'} ;;
            esac`
        });
        assert.equal(result.status, 0, result.output);
        return Object.fromEntries(result.outputs.trim().split('\n').map((line) => line.split('=') as [string, string]));
    } finally {
        rmSync(repo, { recursive: true, force: true });
    }
}

const published = (tagName: string): { tagName: string; isDraft: boolean } => ({ tagName, isDraft: false });
const draft = (tagName: string): { tagName: string; isDraft: boolean } => ({ tagName, isDraft: true });

test('a tag without a release (withdrawn) makes a release, with a number never used', () => {
    const next = nextVersion({ tags: ['v12.4.3'] });
    assert.equal(next.version, '12.4.4');
    assert.equal(next.release, 'true');
    assert.equal(next.validate, 'true');
    // Its draft made: nothing more to release, and the same number for the draft that replaces it
    const drafted = nextVersion({ tags: ['v12.4.3', 'v12.4.4'], releases: [draft('v12.4.4')], current: '12.4.4' });
    assert.equal(drafted.version, '12.4.4');
    assert.equal(drafted.release, 'false');
});

test('the version follows the published releases, and Jellyfin Web', () => {
    assert.equal(nextVersion({ current: '12.4.0' }).version, '12.4.0');
    assert.equal(nextVersion({ current: '12.4.3' }).version, '12.4.3');
    assert.equal(nextVersion({ tags: ['v12.4.9', 'v12.4.10'], releases: [published('v12.4.10'), published('v12.4.9')] }).version, '12.4.11');
    assert.equal(nextVersion({ tags: ['v12.4.3', 'v12.40.7'], web: 'v12.5' }).version, '12.5.0');
});

// --- Maintain: the draft release

const RELEASE = stepScript('maintain.yml', 'Create or update the draft release');

/** The step for a version without tag nor release yet; fail: gh release create fails */
function draftRelease(fail: boolean): BashResult {
    const cwd = mkdtempSync(path.join(tmpdir(), 'jellyfin-tizen-release-'));
    try {
        writeFileSync(path.join(cwd, 'Jellyfin.wgt'), 'wgt');
        mkdirSync(path.join(cwd, 'repo/docs/releases'), { recursive: true });
        writeFileSync(path.join(cwd, 'repo/docs/releases/12.4.4.md'), 'notes');
        return runBash(RELEASE, {
            cwd,
            env: { VERSION: '12.4.4', SHA: 'abc', WEB: 'v12.4', VALIDATE: 'false', APP_FILES: 'src' },
            gh: `case "$*" in
                "release list"*) echo '[]' ;;
                "release view"*|*git/ref/tags/*) return 1 ;;
                "release create"*) ${fail ? 'return 1' : "echo '{}'"} ;;
                *) echo '{}' ;;
            esac`
        });
    } finally {
        rmSync(cwd, { recursive: true, force: true });
    }
}

test('a draft release that cannot be made leaves no tag: its number and its notes are for the next run', () => {
    const removed = (result: BashResult): boolean => result.gh.some((call) => call.startsWith('api -X DELETE repos/tt-box/jellyfin-tizen/git/refs/tags/v12.4.4'));
    const failed = draftRelease(true);
    assert.notEqual(failed.status, 0);
    assert.ok(removed(failed), failed.output);
    const made = draftRelease(false);
    assert.equal(made.status, 0, made.output);
    assert.ok(!removed(made));
});

// --- Maintain: the issue of a failure

const NOTIFY = stepScript('maintain.yml', 'Report the result');

test('a run that works closes the issue of the failure, unless it kept the version of Jellyfin Web', () => {
    for (const [kept, closed] of [['false', true], ['true', false]] as const) {
        const result = runBash(NOTIFY, {
            env: { FAILED: 'false', WEB_KEPT: kept, UPDATE: 'success', BUILD: 'success', PUBLISH: 'success', RELEASE: 'success', GITHUB_SERVER_URL: 'https://github.com', GITHUB_RUN_ID: '1', GITHUB_RUN_ATTEMPT: '1' },
            gh: `case "$*" in "issue list"*) echo '[{"number":7,"title":"Maintain failed"}]' ;; *) echo '{}' ;; esac`
        });
        assert.equal(result.status, 0, result.output);
        assert.equal(result.gh.some((call) => call.startsWith('issue close 7')), closed, kept);
    }
});

// --- Dependabot: what is merged without a review

const MERGE = stepScript('dependabot-automerge.yml', 'Merge the green Dependabot PR');

type Json = Record<string, any>;

function automerge(change: (pkg: Json, lock: Json) => void, { files = ['package-lock.json', 'package.json'], fail = '' } = {}): BashResult {
    const pkg: Json = { scripts: { build: 'node build' }, devDependencies: { '@types/node': '24.0.0', linkedom: '0.18.0', typescript: '7.0.0' } };
    const entry = (version: string): Json => ({ version, integrity: `sha512-${version}` });
    const lock: Json = { packages: {
        '': { devDependencies: { ...pkg.devDependencies } },
        'node_modules/@types/node': entry('24.0.0'),
        'node_modules/undici-types': entry('7.0.0'),
        'node_modules/linkedom': entry('0.18.0'),
        'node_modules/css-what': entry('8.0.0'),
        'node_modules/typescript': entry('7.0.0')
    } };
    const before = JSON.stringify([pkg, lock]);
    change(pkg, lock);
    const [oldPkg, oldLock] = JSON.parse(before) as [Json, Json];
    const answers: [string, unknown][] = [
        ['pr list*', [{ number: 7, headRefOid: 'head' }]],
        ['*/compare/*', { merge_base_commit: { sha: 'base' }, files: files.map((filename) => ({ filename })) }],
        ['*package.json?ref=base*', oldPkg],
        ['*package-lock.json?ref=base*', oldLock],
        ['*package.json?ref=head*', pkg],
        ['*package-lock.json?ref=head*', lock],
        ['pr view*', { mergeable: 'MERGEABLE' }]
    ];
    return runBash(MERGE, {
        pipefail: true,
        env: { HEAD_SHA: 'head', HEAD_BRANCH: 'dependabot/npm_and_yarn/npm-minor-patch-0123456789' },
        gh: `case "$*" in
            ${answers.map(([call, json]) => `${call.replaceAll(/[ ?]/g, String.raw`\$&`)}) ${call === fail ? 'return 1' : `echo '${JSON.stringify(json)}'`} ;;`).join('\n')}
            "pr merge"*) echo '{}' ;;
            *) return 1 ;;
        esac`
    });
}

const merged = (result: BashResult): boolean => result.gh.some((call) => call.startsWith('pr merge'));

function updateTypes(pkg: Json, lock: Json): void {
    pkg.devDependencies['@types/node'] = lock.packages[''].devDependencies['@types/node'] = '24.0.1';
    lock.packages['node_modules/@types/node'].version = '24.0.1';
    lock.packages['node_modules/undici-types'].version = '7.0.1';
}

test('an update of the types of Node.js only is merged', () => {
    const result = automerge(updateTypes);
    assert.equal(result.status, 0, result.output);
    assert.ok(merged(result), result.summary + result.output);
});

test('any other change of the packages waits for a review', () => {
    const changes: Record<string, (pkg: Json, lock: Json) => void> = {
        linkedom: (pkg, lock) => {
            pkg.devDependencies.linkedom = lock.packages[''].devDependencies.linkedom = '0.18.1';
            lock.packages['node_modules/linkedom'].version = '0.18.1';
        },
        'a dependency of linkedom': (_, lock) => { lock.packages['node_modules/css-what'].version = '8.1.0'; },
        typescript: (_, lock) => { lock.packages['node_modules/typescript'].version = '7.0.1'; },
        'a new package': (_, lock) => { lock.packages['node_modules/new'] = { version: '1.0.0' }; },
        'a nested copy': (_, lock) => { lock.packages['node_modules/linkedom/node_modules/undici-types'] = { version: '1.0.0' }; },
        'an npm script': (pkg) => { pkg.scripts.build = 'node other'; }
    };
    for (const [name, change] of Object.entries(changes)) {
        const result = automerge((pkg, lock) => { updateTypes(pkg, lock); change(pkg, lock); });
        assert.equal(result.status, 0, name + result.output);
        assert.ok(!merged(result), name);
        assert.match(result.summary, /review it by hand/, name);
    }
});

test('another file, or an answer missing, waits for a review', () => {
    assert.ok(!merged(automerge(updateTypes, { files: ['package-lock.json', 'package.json', 'scripts/build.ts'] })));
    for (const fail of ['*/compare/*', '*package.json?ref=base*', '*package-lock.json?ref=base*', '*package.json?ref=head*', '*package-lock.json?ref=head*']) {
        const result = automerge(updateTypes, { fail });
        assert.equal(result.status, 0, fail + result.output);
        assert.ok(!merged(result), fail);
    }
});
