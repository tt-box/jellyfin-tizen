/**
 * Sets the app version in package.json, package-lock.json and config.xml.
 *
 * Usage: node scripts/set-version.ts <major.minor.patch>
 *
 * The version follows Jellyfin: major.minor is the Jellyfin Web version
 * (v12.4 -> 12.4) and patch counts the builds of this app for that version.
 */
import { readFile, writeFile } from 'node:fs/promises';

const version = process.argv[2] ?? '';
const parts = version.split('.').map(Number);

// Tizen accepts x.y.z with x, y <= 255 and z <= 65535
if (!/^\d+\.\d+\.\d+$/.test(version) || parts[0] > 255 || parts[1] > 255 || parts[2] > 65535) {
    console.error(`Invalid version "${version}": expected x.y.z (x, y <= 255, z <= 65535)`);
    process.exit(1);
}

async function updateJson(file: string, update: (json: Record<string, any>) => void): Promise<void> {
    const json = JSON.parse(await readFile(file, 'utf8'));
    update(json);
    await writeFile(file, JSON.stringify(json, null, 2) + '\n');
}

await updateJson('package.json', (pkg) => {
    pkg.version = version;
});

await updateJson('package-lock.json', (lock) => {
    lock.version = version;
    if (lock.packages?.['']) lock.packages[''].version = version;
});

const config = await readFile('config.xml', 'utf8');
const updated = config.replace(/(<widget\s[^>]*?\bversion=")[^"]*(")/, `$1${version}$2`);
if (updated === config && !config.includes(`version="${version}"`)) {
    console.error('No <widget version="..."> found in config.xml');
    process.exit(1);
}
await writeFile('config.xml', updated);

console.info(`Version set to ${version}`);
