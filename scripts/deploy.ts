/**
 * Packages the app and installs it on a TV in developer mode, then launches it.
 *
 * Usage:
 *   TV_IP=192.168.1.50 npm run deploy                     build the adapter, package www/ and install it
 *   TV_IP=192.168.1.50 npm run deploy -- path/to/app.wgt  install an existing WGT, signed first
 *                                                          when it is not (a CI build)
 *   TV_IP=192.168.1.50 npm run deploy -- --debug [app.wgt]  launch it with the web inspector (Chrome DevTools)
 *   TV_IP=192.168.1.50 npm run deploy -- --logs [app.wgt]   launch it in debug mode and print its console here
 *   TV_IP=192.168.1.50 npm run deploy -- --release[=v12.4.3]  install a GitHub release (the latest by
 *                                                          default), its provenance checked (gh CLI),
 *                                                          signed here: the releases are unsigned
 *
 *   TV_IP=192.168.1.50 npm run deploy -- --previous        put back the app installed before the current one
 *                                                          (Jellyfin.previous.wgt); again, the current one
 *
 * Without a WGT, the adapter (src/) is compiled into www/tizen.js first. npm run deploy reads a .env
 * file when there is one (not committed, see .env.example):
 *   TV_IP=192.168.1.50
 *   TIZEN_HOME=C:\tizen-studio
 *
 * Environment:
 *   TV_IP          TV address (Developer mode "Host PC IP" must be this computer)
 *   TIZEN_PROFILE  security profile used to sign (default: the active profile of Certificate Manager)
 *   TIZEN_HOME     Tizen Studio directory, when `tizen` and `sdb` are not in the PATH
 *   RELEASE_REPO   repository of --release (default: tt-box/jellyfin-tizen)
 */
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { copyFile, mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { buildAdapter } from './adapter.ts';
import { checkBuiltApp, webOrigin } from './build.ts';
import { runMain, UserError } from './errors.ts';
import { DEFAULT_STAGE_DIR, stage, STAGE_MARKER } from './stage.ts';
import { signatureFiles, wgtEntries, wgtFiles, type ZipEntry } from './wgt.ts';

// The repository root: paths do not depend on the current directory
const ROOT = path.resolve(import.meta.dirname, '..');
// The package written by tizen package (the widget name of config.xml)
const WGT_NAME = 'Jellyfin.wgt';
// The repository of --release: its WGT has a build provenance attestation (maintain.yml)
const RELEASE_REPO = process.env.RELEASE_REPO || 'tt-box/jellyfin-tizen';

const windows = process.platform === 'win32';
const home = process.env.TIZEN_HOME;
const tizenCli = home ? path.join(home, 'tools', 'ide', 'bin', windows ? 'tizen.bat' : 'tizen') : 'tizen';
const sdb = home ? path.join(home, 'tools', windows ? 'sdb.exe' : 'sdb') : 'sdb';

// Options of tizen and sdb followed by a value
const OPTIONS_WITH_VALUE = new Set(['-s', '-t', '-o', '-n', '-p']);

/** The subcommand of a tizen or sdb command line: its first argument that is not an option (or its value) */
export function subcommand(args: readonly string[]): string {
    for (let i = 0; i < args.length; i++) {
        const arg = args[i] ?? '';
        if (OPTIONS_WITH_VALUE.has(arg)) i++;
        else if (!arg.startsWith('-')) return arg.split(' ')[0] ?? arg;
    }
    return '';
}

/** Whether a tool run failed: exit code, or an error in its output (the Tizen CLI may exit with 0 on errors) */
export function failed(status: number | null, output: string): boolean {
    return status !== 0 || /\b(error|failed)\b/i.test(output);
}

/** Runs a tool: run, or a fake one in the tests */
export type Tool = (command: string, args: string[]) => Promise<string>;

// Runs a tool, its output shown as it comes (password prompts included) and returned
async function run(command: string, args: string[], cwd = ROOT): Promise<string> {
    const name = `${path.basename(command)} ${subcommand(args)}`.trim();
    console.info(`> ${path.basename(command)} ${args.join(' ')}`);

    // .bat files only run through the shell on Windows, which quotes nothing itself
    const shell = windows && !command.endsWith('.exe') && command !== 'sdb' && command !== 'gh';
    const quote = (arg: string): string => (/[\s&|<>^"()]/.test(arg) ? `"${arg.replaceAll('"', '""')}"` : arg);
    const child = shell
        ? spawn([command, ...args].map(quote).join(' '), { cwd, shell: true, stdio: ['inherit', 'pipe', 'inherit'] })
        : spawn(command, args, { cwd, stdio: ['inherit', 'pipe', 'inherit'] });

    let output = '';
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk: string) => {
        output += chunk;
        process.stdout.write(chunk);
    });

    const status = await new Promise<number | null>((resolve, reject) => {
        child.on('error', (error) => reject(new UserError(`Cannot run ${command}: ${error.message}. Is it installed? Set TIZEN_HOME to the Tizen Studio directory.`)));
        child.on('close', resolve);
    });

    if (failed(status, output)) {
        throw new UserError(`${name} failed${status ? ` (exit code ${status})` : ''}: see its output above`);
    }
    return output;
}

/** The options of the command line */
export interface DeployOptions {
    debug: boolean;
    logs: boolean;
    /** --previous: the app installed before the current one */
    previous?: true;
    /** --release: a tag, or 'latest' */
    release?: string;
    wgt?: string;
}

const FLAGS = new Set(['--debug', '--logs', '--previous']);

export function parseArgs(args: readonly string[]): DeployOptions {
    const release = args.find((arg) => arg === '--release' || arg.startsWith('--release='));
    const unknown = args.find((arg) => arg.startsWith('--') && !FLAGS.has(arg) && arg !== release);
    if (unknown) throw new UserError(`Unknown option ${unknown}`);
    const wgt = args.find((arg) => !arg.startsWith('--'));
    if (release && wgt) throw new UserError('--release downloads the WGT: give no WGT with it');
    const previous = args.includes('--previous');
    if (previous && (release ?? wgt)) throw new UserError('--previous installs the WGT kept here: give no other one with it');
    const logs = args.includes('--logs');
    return {
        debug: logs || args.includes('--debug'),
        logs,
        ...(previous ? { previous } : {}),
        ...(release === undefined ? {} : { release: release.slice('--release='.length) || 'latest' }),
        ...(wgt === undefined ? {} : { wgt })
    };
}

/** A value of the inspector protocol (Runtime.RemoteObject) as console.log shows it */
interface RemoteObject {
    type: string;
    value?: unknown;
    unserializableValue?: string;
    description?: string;
}

function formatValue(value: RemoteObject): string {
    if ('value' in value) return typeof value.value === 'string' ? value.value : JSON.stringify(value.value);
    return value.unserializableValue ?? value.description ?? value.type;
}

/** A console line of an inspector message: console calls and uncaught exceptions, nothing else */
export function formatConsoleMessage(message: { method?: string; params?: Record<string, unknown> }): string | undefined {
    const params = message.params ?? {};
    if (message.method === 'Runtime.consoleAPICalled') {
        const args = (params.args ?? []) as RemoteObject[];
        return `[${String(params.type)}] ${args.map(formatValue).join(' ')}`;
    }
    if (message.method === 'Runtime.exceptionThrown') {
        const details = params.exceptionDetails as { text?: string; exception?: RemoteObject } | undefined;
        return `[exception] ${details?.exception?.description ?? details?.text ?? ''}`;
    }
    return undefined;
}

/** Prints the console of the app until the inspector closes (the app quits) or Ctrl+C */
async function printConsole(webSocketUrl: string): Promise<void> {
    const socket = new WebSocket(webSocketUrl);
    await new Promise<void>((resolve, reject) => {
        socket.onopen = () => resolve();
        socket.onerror = () => reject(new UserError(`Cannot connect to the inspector ${webSocketUrl} (a Chrome DevTools already connected?)`));
    });
    socket.onmessage = (event: MessageEvent) => {
        const line = formatConsoleMessage(JSON.parse(String(event.data)) as { method?: string; params?: Record<string, unknown> });
        if (line) console.info(line);
    };
    // The messages logged before are sent again on Runtime.enable
    socket.send(JSON.stringify({ id: 1, method: 'Runtime.enable' }));
    console.info('Console of the app (Ctrl+C to stop):');
    await new Promise((resolve) => { socket.onclose = resolve; });
    console.info('The inspector closed the connection: the app quit');
}

/** The option of tizen package for the security profile (none: the active one) */
function profileArgs(): string[] {
    return process.env.TIZEN_PROFILE ? ['-s', process.env.TIZEN_PROFILE] : [];
}

/** Signs a WGT with the security profile of the user, into dir: returns the path of the signed copy */
export async function signWgt(wgt: string, dir: string, tool: Tool = run): Promise<string> {
    const out = path.join(dir, 'signed');
    await mkdir(out);
    // Given a WGT instead of a directory, tizen package unzips it, signs it and zips it again
    await tool(tizenCli, ['package', '-t', 'wgt', ...profileArgs(), '-o', out, '--', wgt]);
    const signed = path.join(out, path.basename(wgt));
    if (!existsSync(signed) || signatureFiles(wgtEntries(await readFile(signed))).length === 0) {
        throw new UserError(`tizen package produced no signed ${signed}`);
    }
    return signed;
}

/** A given WGT, signed into dir when it is not (built by the CI): returns the path to install */
export async function signedWgt(wgt: string, dir: string, tool: Tool = run): Promise<string> {
    return signatureFiles(wgtEntries(await readFile(wgt))).length > 0 ? wgt : signWgt(wgt, dir, tool);
}

/** Downloads the WGT of a GitHub release into dir, checks its build provenance and signs it: returns the signed path */
export async function downloadRelease(tag: string, dir: string, tool: Tool = run): Promise<string> {
    await tool('gh', ['release', 'download', ...(tag === 'latest' ? [] : [tag]), '-R', RELEASE_REPO, '-p', WGT_NAME, '-D', dir]);
    const wgt = path.join(dir, WGT_NAME);
    // Built by the workflows of the repository, not replaced since: checked before anything reads it
    await tool('gh', ['attestation', 'verify', wgt, '-R', RELEASE_REPO]);
    return signedWgt(wgt, dir, tool);
}

// The WGT on the TV and the one it replaced, both signed: kept here for --previous
const INSTALLED_NAME = 'Jellyfin.installed.wgt';
const PREVIOUS_NAME = 'Jellyfin.previous.wgt';

/** The WGT to go back to, copied into dir: the installation of it moves the kept ones */
export async function previousWgt(dir: string, root = ROOT): Promise<string> {
    const previous = path.join(root, PREVIOUS_NAME);
    if (!existsSync(previous)) throw new UserError(`No ${PREVIOUS_NAME}: it is kept from the second installation on. An older build: gh run download <run id> -n Jellyfin-wgt -D <new directory>, then npm run deploy -- <new directory>/Jellyfin.wgt`);
    const copy = path.join(dir, WGT_NAME);
    await copyFile(previous, copy);
    return copy;
}

/** Whether two WGT hold the same app: each packaging signs it again */
function sameApp(a: Buffer, b: Buffer): boolean {
    const files = (wgt: Buffer): Map<string, ZipEntry> => new Map(wgtFiles(wgt).filter(({ name }) => signatureFiles([name]).length === 0).map((entry) => [entry.name, entry]));
    const others = files(b);
    const own = files(a);
    return own.size === others.size && [...own].every(([name, entry]) => others.get(name)?.data().equals(entry.data()));
}

/**
 * Keeps the WGT just installed, and the one it replaced (not the same app installed again). Written
 * beside, then renamed: a copy cut short (disk full, Ctrl+C) never takes the place of a whole one.
 */
export async function keepInstalled(wgt: string, root = ROOT): Promise<void> {
    const installed = path.join(root, INSTALLED_NAME);
    const content = await readFile(wgt);
    let replaced = existsSync(installed);
    if (replaced) {
        try {
            if (sameApp(content, await readFile(installed))) return;
        } catch (error) {
            // Not an app to go back to: replaced, the previous one stays
            console.warn(`${INSTALLED_NAME} cannot be read, it is replaced: ${(error as Error).message}`);
            replaced = false;
        }
    }
    const written = path.join(root, 'Jellyfin.new.wgt');
    await writeFile(written, content);
    if (replaced) await rename(installed, path.join(root, PREVIOUS_NAME));
    await rename(written, installed);
}

/** Builds the adapter, stages the app and packages it: returns the WGT path */
async function packageApp(): Promise<string> {
    // www/ (npm run build) holds the jellyfin-web part, the adapter is the one of src/ as it is now
    const origin = await webOrigin();
    await checkBuiltApp(path.join(ROOT, 'www'), process.env.JELLYFIN_WEB_SKIP_VERSION_CHECK === '1' ? { build: origin.build } : origin);
    await writeFile(path.join(ROOT, 'www', 'tizen.js'), await buildAdapter(ROOT));

    // tizen build-web is broken in Tizen Studio 6.x: stage the files as it did
    const staged = await stage(path.join(ROOT, DEFAULT_STAGE_DIR), ROOT);
    // Not part of the app
    await rm(path.join(staged, STAGE_MARKER), { force: true });

    // A WGT left by an earlier run would hide a failed packaging
    const wgt = path.join(ROOT, WGT_NAME);
    await rm(wgt, { force: true });
    // Absolute output: Tizen Studio 6.x resolves a relative one from its own directory
    await run(tizenCli, ['package', '-t', 'wgt', ...profileArgs(), '-o', ROOT, '--', staged]);
    if (!existsSync(wgt)) throw new UserError(`tizen package produced no ${wgt}`);
    return wgt;
}

async function main(): Promise<void> {
    const ip = process.env.TV_IP;
    if (!ip) throw new UserError('Set TV_IP to the TV address, e.g. TV_IP=192.168.1.50 npm run deploy');

    const appId = /<tizen:application\s[^>]*\bid="([^"]+)"/.exec(await readFile(path.join(ROOT, 'config.xml'), 'utf8'))?.[1];
    if (!appId) throw new UserError('No <tizen:application id="..."> in config.xml');

    const { debug, logs, previous, release, wgt: wgtArg } = parseArgs(process.argv.slice(2));
    // A given WGT is relative to the directory the command was typed in (npm runs from the root)
    const given = wgtArg && path.resolve(process.env.INIT_CWD || process.cwd(), wgtArg);
    if (given && !existsSync(given)) throw new UserError(`${given} not found`);

    const serial = ip.includes(':') ? ip : `${ip}:26101`;
    const dir = await mkdtemp(path.join(tmpdir(), 'jellyfin-tizen-'));
    try {
        let wgt: string;
        if (previous) wgt = await previousWgt(dir);
        else if (release) wgt = await downloadRelease(release, dir);
        else wgt = given ? await signedWgt(given, dir) : await packageApp();
        await run(sdb, ['connect', serial]);
        await run(tizenCli, ['install', '-n', path.basename(wgt), '-s', serial, '--', path.dirname(wgt)]);
        // Installed: not a failure when the disk is full, only no way back
        await keepInstalled(wgt).catch((error: unknown) => console.warn(`Cannot keep the installed WGT: ${(error as Error).message}`));
    } finally {
        // A signed copy holds the certificate of the user: not left behind
        // (an antivirus or Tizen may still hold it for a moment)
        await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
            .catch((error: unknown) => console.warn(`Remove ${dir}, it has a signed copy of the app: ${(error as Error).message}`));
    }

    if (!debug) {
        await run(tizenCli, ['run', '-p', appId, '-s', serial]);
        console.info(`${appId} installed and launched on ${serial}`);
        return;
    }

    // One shell argument: "sdb shell 0 debug <app>" without quotes is closed by the TV
    const output = await run(sdb, ['-s', serial, 'shell', `0 debug ${appId}`]);
    const port = /port:\s*(\d+)/.exec(output)?.[1];
    if (!port) throw new UserError('No debug port in the sdb output');

    await run(sdb, ['-s', serial, 'forward', `tcp:${port}`, `tcp:${port}`]);

    // The inspector needs a moment to listen
    let pages: { devtoolsFrontendUrl?: string; webSocketDebuggerUrl?: string }[] = [];
    for (let attempt = 0; attempt < 10 && pages.length === 0; attempt++) {
        await new Promise((resolve) => { setTimeout(resolve, 1000); });
        pages = await fetch(`http://127.0.0.1:${port}/json`).then((response) => response.json() as Promise<typeof pages>).catch(() => []);
    }

    const frontend = pages[0]?.devtoolsFrontendUrl;
    console.info(`${appId} launched in debug mode on ${serial}`);
    console.info(frontend ? `Inspector: http://127.0.0.1:${port}${frontend}` : `Inspector: http://127.0.0.1:${port}/json`);

    if (logs) {
        const socketUrl = URL.parse(pages[0]?.webSocketDebuggerUrl ?? '');
        if (!socketUrl) throw new UserError(`No inspector page at http://127.0.0.1:${port}/json`);
        // Through the forwarded port, whatever host the TV gives
        socketUrl.host = `127.0.0.1:${port}`;
        await printConsole(socketUrl.href);
    }
}

if (process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename) {
    await runMain(main, 'Deploy failed: ');
}
