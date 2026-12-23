/**
 * Reads the file names of a WGT (a zip), to check it before it is published or signed.
 *
 * Usage: node scripts/wgt.ts <app.wgt>   fails when the WGT holds a signature or a certificate
 *
 * What is published is unsigned: a signature holds the certificates it was made with, and the Samsung
 * distributor certificate has the e-mail address of its owner and the DUIDs of the TVs.
 *
 * Used by scripts/deploy.ts and the CI build (.github/workflows/build.yml).
 */
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { inflateRawSync } from 'node:zlib';
import { runMain, UserError } from './errors.ts';

const END_OF_DIRECTORY = 0x06054B50;
const DIRECTORY_ENTRY = 0x02014B50;
const LOCAL_ENTRY = 0x04034B50;
// The end of directory record: 22 bytes, then a comment of 65535 bytes at most
const END_SIZE = 22;
const MAX_COMMENT = 65535;

// Signatures of a widget (author-signature.xml, signature1.xml...) and certificate files.
// Keep in step with the release job of maintain.yml
const SIGNATURE = /(^|\/)(author-signature|signature[0-9]*)[.]xml$|[.](p12|pfx|cer|crt|pem|key)$/i;

export interface ZipEntry { name: string; data(): Buffer }

function readEntries(zip: Buffer): ZipEntry[] {
    let end = zip.length - END_SIZE;
    const first = Math.max(0, end - MAX_COMMENT);
    while (end >= first && zip.readUInt32LE(end) !== END_OF_DIRECTORY) end--;
    if (end < first) throw new RangeError('no zip directory');

    const entries: ZipEntry[] = [];
    const count = zip.readUInt16LE(end + 10);
    let offset = zip.readUInt32LE(end + 16);
    for (let i = 0; i < count; i++) {
        if (zip.readUInt32LE(offset) !== DIRECTORY_ENTRY) throw new RangeError('broken zip directory');
        const length = zip.readUInt16LE(offset + 28);
        const name = zip.toString('utf8', offset + 46, offset + 46 + length);
        // An unzip may read the name written before the data instead: it must be the same one
        const local = zip.readUInt32LE(offset + 42);
        if (zip.readUInt32LE(local) !== LOCAL_ENTRY
            || zip.toString('utf8', local + 30, local + 30 + zip.readUInt16LE(local + 26)) !== name) {
            throw new RangeError(`two names for ${name}`);
        }
        const [method, size] = [zip.readUInt16LE(offset + 10), zip.readUInt32LE(offset + 20)];
        entries.push({ name, data: () => {
            const start = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
            const data = zip.subarray(start, start + size);
            return method === 0 ? data : inflateRawSync(data);
        } });
        offset += 46 + length + zip.readUInt16LE(offset + 30) + zip.readUInt16LE(offset + 32);
    }
    return entries;
}

/** The names in a WGT: a UserError when it is not a zip, or when a name would be unzipped outside its directory */
export function wgtEntries(zip: Buffer): string[] {
    return wgtFiles(zip).map(({ name }) => name);
}

/** The same, with their contents */
export function wgtFiles(zip: Buffer): ZipEntry[] {
    let entries: ZipEntry[];
    try {
        entries = readEntries(zip);
    } catch (error) {
        // Also the reads of Buffer out of its range: a truncated file
        if (!(error instanceof RangeError)) throw error;
        throw new UserError(`Not a valid WGT: ${error.message}`);
    }
    // The tizen CLI unzips the WGT to sign it: no absolute path, drive, backslash or parent directory
    const names = entries.map(({ name }) => name);
    const unsafe = names.find((name) => /^\/|[\\:\0]|(^|\/)[.][.](\/|$)/.test(name));
    if (unsafe !== undefined) throw new UserError(`Unsafe path in the WGT: ${JSON.stringify(unsafe)}`);
    if (!names.includes('config.xml')) throw new UserError('Not a valid WGT: no config.xml');
    return entries;
}

/** The signature and certificate files among the names of a WGT */
export function signatureFiles(names: readonly string[]): string[] {
    return names.filter((name) => SIGNATURE.test(name));
}

if (process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename) {
    await runMain(async () => {
        const [wgt] = process.argv.slice(2);
        if (!wgt) throw new UserError('Usage: node scripts/wgt.ts <app.wgt>');
        const names = wgtEntries(await readFile(wgt));
        const signatures = signatureFiles(names);
        if (signatures.length > 0) throw new UserError(`${wgt} must be unsigned, it holds ${signatures.join(', ')}`);
        console.info(`${wgt}: ${names.length} files, unsigned`);
    });
}
