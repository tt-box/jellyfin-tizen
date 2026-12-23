/**
 * Replaces www/ with the one the CI built for master: no jellyfin-web clone nor build on this computer.
 *
 * Usage: node scripts/fetch-www.ts   (npm run www:fetch; needs the GitHub CLI, logged in)
 *
 * Takes the latest Jellyfin-wgt artifact of master (kept 14 days by GitHub). www/ is replaced only
 * when it is the one this checkout expects (Jellyfin Web version and build, see checkBuiltApp).
 */
import { spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { checkBuiltApp, replaceDir, type WebOrigin, webOrigin } from './build.ts';
import { runMain, UserError } from './errors.ts';
import { wgtFiles } from './wgt.ts';

const ROOT = path.resolve(import.meta.dirname, '..');
const REPO = process.env.RELEASE_REPO || 'tt-box/jellyfin-tizen';
const ARTIFACT = 'Jellyfin-wgt';

/** Runs the GitHub CLI: its output */
export type Gh = (args: string[]) => string;

function gh(args: string[]): string {
    const result = spawnSync('gh', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] });
    if (result.error) throw new UserError(`Cannot run gh: ${result.error.message}`);
    if (result.status !== 0) throw new UserError(`gh ${args[0]} failed`);
    return result.stdout;
}

interface Artifact {
    expired: boolean;
    workflow_run: { id: number; head_branch: string; head_sha: string; repository_id: number; head_repository_id: number };
}

/** Downloads the www/ of the CI and puts it in place of outDir: returns the commit of its run */
export async function fetchWww(outDir: string, expected: WebOrigin, run: Gh = gh): Promise<string> {
    const { artifacts } = JSON.parse(run(['api', `repos/${REPO}/actions/artifacts?name=${ARTIFACT}&per_page=50`])) as { artifacts: Artifact[] };
    // The latest first; not the one of a pull request, from here or from a fork
    const artifact = artifacts.find(({ expired, workflow_run: from }) => !expired && from.head_branch === 'master' && from.repository_id === from.head_repository_id);
    if (!artifact) throw new UserError('No build of master left on GitHub: run the Build workflow (gh workflow run build.yml), then this again');

    const dir = await mkdtemp(path.join(tmpdir(), 'jellyfin-tizen-www-'));
    const newDir = `${outDir}.tmp`;
    try {
        run(['run', 'download', String(artifact.workflow_run.id), '-R', REPO, '-n', ARTIFACT, '-D', dir]);
        await rm(newDir, { recursive: true, force: true });
        for (const entry of wgtFiles(await readFile(path.join(dir, 'Jellyfin.wgt')))) {
            if (!entry.name.startsWith('www/') || entry.name.endsWith('/')) continue;
            const target = path.join(newDir, entry.name.slice('www/'.length));
            await mkdir(path.dirname(target), { recursive: true });
            await writeFile(target, entry.data());
        }
        await checkBuiltApp(newDir, expected);
        await replaceDir(newDir, outDir);
    } finally {
        await rm(newDir, { recursive: true, force: true });
        await rm(dir, { recursive: true, force: true });
    }
    return artifact.workflow_run.head_sha;
}

if (process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename) {
    await runMain(async () => {
        const commit = await fetchWww(path.join(ROOT, 'www'), await webOrigin());
        console.info(`www/: the one of the CI build of ${commit.slice(0, 7)}`);
    });
}
