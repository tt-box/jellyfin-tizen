import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { REPO, runBash, stepScript } from '../helpers/bash.ts';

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
