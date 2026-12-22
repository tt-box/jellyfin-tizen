import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { REPO, runBash } from '../helpers/bash.ts';

const SCRIPT = path.join(REPO, '.github/scripts/sync-upstream.sh').replaceAll('\\', '/');

const UPSTREAM = {
    'index.html': 'one\n', 'config.xml': 'upstream\n', 'tizen.js': 'upstream\n', 'gulpfile.babel.js': 'upstream\n',
    'package.json': '{}\n', '.github/workflows/ci.yml': 'upstream\n'
};

/** An upstream and its fork (which owns some paths, and removed tizen.js and gulpfile.babel.js), then the upstream changes */
function inRepos(changes: Record<string, string>, run: (fork: string, upstream: string, git: (...args: string[]) => string) => void): void {
    const root = mkdtempSync(path.join(tmpdir(), 'jellyfin-tizen-sync-'));
    const upstream = path.join(root, 'upstream');
    const fork = path.join(root, 'fork');
    const gitIn = (cwd: string) => (...args: string[]): string => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    const commit = (dir: string, files: Record<string, string>): void => {
        for (const [name, content] of Object.entries(files)) {
            mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
            writeFileSync(path.join(dir, name), content);
        }
        gitIn(dir)('add', '-A');
        gitIn(dir)('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'files');
    };
    try {
        mkdirSync(upstream);
        gitIn(upstream)('init', '-q', '-b', 'master');
        gitIn(upstream)('config', 'core.autocrlf', 'false');
        commit(upstream, UPSTREAM);
        gitIn(root)('-c', 'core.autocrlf=false', 'clone', '-q', upstream, fork);
        const git = gitIn(fork);
        for (const [key, value] of [['user.name', 't'], ['user.email', 't@t'], ['core.autocrlf', 'false']] as const) git('config', key, value);
        git('rm', '-q', 'tizen.js', 'gulpfile.babel.js');
        commit(fork, { 'config.xml': 'fork\n', 'README.md': 'fork\n', 'index.html': 'fork\n', '.github/workflows/ci.yml': 'fork\n' });
        commit(upstream, changes);
        run(fork, upstream, git);
    } finally {
        rmSync(root, { recursive: true, force: true });
    }
}

/** Runs the sync: the title and the body of the issue it opens */
function sync(fork: string, upstream: string): string {
    const result = runBash(`bash '${SCRIPT}'`, {
        cwd: fork,
        env: { UPSTREAM_URL: upstream, PUSH_REMOTE: 'unused', PUSH_TOKEN: '', GH_TOKEN: '' },
        gh: 'case "$1 $2" in "issue list") echo "[]" ;; "issue create") echo "{}"; echo "ISSUE $*" >&2 ;; *) return 1 ;; esac'
            // The body goes through a file: the script drops the output of gh
            + '\nif [ "$2" = create ]; then printf "%s\\n" "$@" > issue.txt; fi'
    });
    assert.equal(result.status, 0, result.output);
    const issue = path.join(fork, 'issue.txt');
    assert.ok(existsSync(issue), result.output);
    const text = readFileSync(issue, 'utf8');
    rmSync(issue);
    return text;
}

const OWNED_CHANGES = {
    'config.xml': 'upstream 2\n', 'tizen.js': 'upstream 2\n', 'gulpfile.babel.js': 'upstream 2\n',
    '.github/workflows/ci.yml': 'upstream 2\n', '.github/workflows/new.yml': 'upstream 2\n'
};

/** Runs the commands of the issue as a person would, from the local upstream */
function mergeByHand(issue: string, fork: string, upstream: string): ReturnType<typeof runBash> {
    const commands = /```sh\n([^]*?)```/.exec(issue)?.[1];
    assert.ok(commands, issue);
    const url = 'https://github.com/jellyfin/jellyfin-tizen.git';
    assert.ok(commands.includes(url));
    return runBash(commands.replace(url, () => `'${upstream}'`), { cwd: fork, env: { GIT_EDITOR: 'true' } });
}

function assertOwnedKept(fork: string, git: (...args: string[]) => string): void {
    const read = (name: string): string => readFileSync(path.join(fork, name), 'utf8');
    assert.equal(git('log', '-1', '--format=%P').trim().split(' ').length, 2, 'a merge commit');
    for (const name of ['config.xml', 'README.md', '.github/workflows/ci.yml']) assert.equal(read(name), 'fork\n', name);
    for (const name of ['tizen.js', 'gulpfile.babel.js', '.github/workflows/new.yml']) assert.ok(!existsSync(path.join(fork, name)), name);
    assert.equal(git('status', '--porcelain').trim(), '');
}

test('a merge to review: the commands of the issue keep the files of the fork', () => {
    inRepos({ ...OWNED_CHANGES, 'new.js': 'new\n' }, (fork, upstream, git) => {
        const issue = sync(fork, upstream);
        assert.match(issue, /Upstream sync: review needed/);
        const result = mergeByHand(issue, fork, upstream);
        assert.equal(result.status, 0, result.output);
        assertOwnedKept(fork, git);
        assert.equal(readFileSync(path.join(fork, 'new.js'), 'utf8'), 'new\n');
    });
});

test('a conflict: the issue lists the paths to review too, and its commands stop before the commit', () => {
    inRepos({ ...OWNED_CHANGES, 'index.html': 'two\n', 'new.js': 'new\n' }, (fork, upstream, git) => {
        const issue = sync(fork, upstream);
        assert.match(issue, /Upstream sync: merge conflict/);
        assert.match(issue, /^A\tnew\.js$/m);
        const head = git('rev-parse', 'HEAD');
        assert.notEqual(mergeByHand(issue, fork, upstream).status, 0);
        assert.equal(git('rev-parse', 'HEAD'), head, 'not committed with a conflict');
        assert.equal(git('diff', '--name-only', '--diff-filter=U').trim(), 'index.html');

        writeFileSync(path.join(fork, 'index.html'), 'solved\n');
        git('add', 'index.html');
        git('commit', '-q', '--no-edit');
        assertOwnedKept(fork, git);
    });
});

test('a merge that cannot start: the same commands', () => {
    inRepos({ ...OWNED_CHANGES, 'new.js': 'new\n' }, (fork, upstream, git) => {
        writeFileSync(path.join(fork, 'new.js'), 'in the way\n');
        const issue = sync(fork, upstream);
        assert.match(issue, /Upstream sync: merge failed/);
        rmSync(path.join(fork, 'new.js'));
        const result = mergeByHand(issue, fork, upstream);
        assert.equal(result.status, 0, result.output);
        assertOwnedKept(fork, git);
    });
});

test('a refused push: the same commands', () => {
    inRepos({ ...OWNED_CHANGES, LICENSE: 'new\n' }, (fork, upstream, git) => {
        // No PUSH_TOKEN: git-push.sh refuses. Two issues are opened, the last one is kept
        const issue = sync(fork, upstream);
        assert.match(issue, /Upstream sync: push refused/);
        const result = mergeByHand(issue, fork, upstream);
        assert.equal(result.status, 0, result.output);
        assertOwnedKept(fork, git);
    });
});
