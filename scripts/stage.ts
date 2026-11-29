/**
 * Stages the files packaged in the WGT into a fresh directory, as `tizen build-web` did
 * (broken in Tizen Studio 6.x): `tizen package -t wgt -- <outDir>` then signs and zips it.
 *
 * Usage: node scripts/stage.ts <outDir>
 *
 * Used by scripts/deploy.ts and the CI build (.github/workflows/build.yml).
 */
import { existsSync } from 'node:fs';
import { cp, mkdir, rm } from 'node:fs/promises';
import path from 'node:path';

/** The files of the WGT, relative to the repository root */
export const STAGED_FILES = ['config.xml', 'icon.png', 'index.html', 'www'];

// The repository root: the files are found wherever the script runs from
const ROOT = path.resolve(import.meta.dirname, '..');

/** Copies the WGT files into outDir (relative to the current directory), replacing it */
export async function stage(outDir: string, root = ROOT): Promise<string> {
    const target = path.resolve(outDir);
    if (!existsSync(path.join(root, 'www', 'index.html')) || !existsSync(path.join(root, 'www', 'tizen.js'))) {
        throw new Error('www/ is not built: run npm run build (JELLYFIN_WEB_DIR=../jellyfin-web/dist by default)');
    }
    // The staging directory is deleted first: it must not be or hold the repository, nor be inside
    // a staged file (another drive gives an absolute relative path: outside)
    const inside = (dir: string, parent: string): boolean => {
        const relative = path.relative(parent, dir);
        return !relative.startsWith('..') && !path.isAbsolute(relative);
    };
    if (inside(root, target) || STAGED_FILES.some((file) => inside(target, path.join(root, file)))) {
        throw new Error(`Cannot stage into ${target}: it is a staged file or the repository itself`);
    }

    await rm(target, { recursive: true, force: true });
    await mkdir(target, { recursive: true });
    for (const file of STAGED_FILES) {
        await cp(path.join(root, file), path.join(target, file), { recursive: true });
    }
    return target;
}

if (process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename) {
    const outDir = process.argv[2];
    if (!outDir) {
        console.error('Usage: node scripts/stage.ts <outDir>');
        process.exit(1);
    }
    try {
        console.info(`Staged ${STAGED_FILES.join(', ')} in ${await stage(outDir)}`);
    } catch (error) {
        console.error((error as Error).message);
        process.exit(1);
    }
}
