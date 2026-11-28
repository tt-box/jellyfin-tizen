/**
 * Sets the app version in package.json, package-lock.json and config.xml.
 *
 * Usage: node scripts/set-version.ts <major.minor.patch>
 *
 * The version follows Jellyfin: major.minor is the Jellyfin Web version
 * (v12.4 -> 12.4) and patch counts the builds of this app for that version.
 */
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

/** Tizen accepts x.y.z with x, y <= 255 and z <= 65535 */
export function isValidVersion(version: string): boolean {
    const [major = NaN, minor = NaN, patch = NaN] = version.split('.').map(Number);
    return /^\d+\.\d+\.\d+$/.test(version) && major <= 255 && minor <= 255 && patch <= 65535;
}

/** Returns config.xml with the widget version replaced, or null without a widget version */
export function setConfigVersion(config: string, version: string): string | null {
    const pattern = /(<widget\s[^>]*?\bversion=")[^"]*(")/;
    return pattern.test(config) ? config.replace(pattern, `$1${version}$2`) : null;
}

async function updateJson(file: string, update: (json: Record<string, any>) => void): Promise<void> {
    const json = JSON.parse(await readFile(file, 'utf8'));
    update(json);
    await writeFile(file, JSON.stringify(json, null, 2) + '\n');
}

if (process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename) {
    const version = process.argv[2] ?? '';

    if (!isValidVersion(version)) {
        console.error(`Invalid version "${version}": expected x.y.z (x, y <= 255, z <= 65535)`);
        process.exit(1);
    }

    const config = setConfigVersion(await readFile('config.xml', 'utf8'), version);
    if (config === null) {
        console.error('No <widget version="..."> found in config.xml');
        process.exit(1);
    }

    await updateJson('package.json', (pkg) => {
        pkg.version = version;
    });

    await updateJson('package-lock.json', (lock) => {
        lock.version = version;
        if (lock.packages?.['']) lock.packages[''].version = version;
    });

    await writeFile('config.xml', config);

    console.info(`Version set to ${version}`);
}
