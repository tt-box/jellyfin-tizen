/**
 * Packages the app and installs it on a TV in developer mode, then launches it.
 *
 * Usage:
 *   TV_IP=192.168.1.50 npm run deploy                     package www/ and install it
 *   TV_IP=192.168.1.50 npm run deploy -- path/to/app.wgt  install an existing WGT (e.g. a CI build)
 *   TV_IP=192.168.1.50 npm run deploy -- --debug [app.wgt]  launch it with the web inspector (Chrome DevTools)
 *
 * npm run deploy builds the adapter (src/) first and reads a .env file when there is one (not committed):
 *   TV_IP=192.168.1.50
 *   TIZEN_HOME=C:\tizen-studio
 *
 * Environment:
 *   TV_IP          TV address (Developer mode "Host PC IP" must be this computer)
 *   TIZEN_PROFILE  security profile used to sign (default: the active profile of Certificate Manager)
 *   TIZEN_HOME     Tizen Studio directory, when `tizen` and `sdb` are not in the PATH
 */
import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { cp, mkdir, rm } from 'node:fs/promises';
import path from 'node:path';

const windows = process.platform === 'win32';
const home = process.env.TIZEN_HOME;
const tizenCli = home ? path.join(home, 'tools', 'ide', 'bin', windows ? 'tizen.bat' : 'tizen') : 'tizen';
const sdb = home ? path.join(home, 'tools', windows ? 'sdb.exe' : 'sdb') : 'sdb';

// Runs a tool, its output shown as it comes (password prompts included) and returned
async function run(command: string, args: string[], cwd = process.cwd()): Promise<string> {
    console.info(`> ${path.basename(command)} ${args.join(' ')}`);

    // .bat files only run through the shell on Windows, which quotes nothing itself
    const shell = windows && !command.endsWith('.exe') && command !== 'sdb';
    const quote = (arg: string): string => (/[\s&|<>^"()]/.test(arg) ? `"${arg.replace(/"/g, '""')}"` : arg);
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
        child.on('error', (error) => reject(new Error(`Cannot run ${command}: ${error.message}. Is it installed? Set TIZEN_HOME to the Tizen Studio directory.`)));
        child.on('close', resolve);
    });

    // The Tizen CLI may exit with 0 on errors: check its output too
    if (status !== 0 || /\b(error|failed)\b/i.test(output)) {
        throw new Error(`${path.basename(command)} ${args[0]} failed${status ? ` (exit code ${status})` : ''}`);
    }
    return output;
}

const ip = process.env.TV_IP;
if (!ip) {
    console.error('Set TV_IP to the TV address, e.g. TV_IP=192.168.1.50 npm run deploy');
    process.exit(1);
}

const appId = /<tizen:application\s[^>]*\bid="([^"]+)"/.exec(readFileSync('config.xml', 'utf8'))?.[1];
if (!appId) throw new Error('No <tizen:application id="..."> in config.xml');

const args = process.argv.slice(2);
const debug = args.includes('--debug');
const wgtArg = args.find((arg) => !arg.startsWith('--'));
let wgt = wgtArg ? path.resolve(wgtArg) : '';

if (!wgt) {
    if (!existsSync('www/index.html') || !existsSync('www/tizen.js')) {
        throw new Error('www/ is not built: run JELLYFIN_WEB_DIR=../jellyfin-web/dist npm run build');
    }

    // tizen build-web is broken in Tizen Studio 6.x: stage the files as it did
    const stage = path.resolve('.buildResult');
    await rm(stage, { recursive: true, force: true });
    await mkdir(stage);
    for (const file of ['config.xml', 'icon.png', 'index.html', 'www']) {
        await cp(file, path.join(stage, file), { recursive: true });
    }

    const profile = process.env.TIZEN_PROFILE ? ['-s', process.env.TIZEN_PROFILE] : [];
    // Absolute output: Tizen Studio 6.x resolves a relative one from its own directory
    await run(tizenCli, ['package', '-t', 'wgt', ...profile, '-o', process.cwd(), '--', stage]);
    wgt = path.resolve('Jellyfin.wgt');
}

if (!existsSync(wgt)) throw new Error(`${wgt} not found`);

const serial = ip.includes(':') ? ip : `${ip}:26101`;
await run(sdb, ['connect', serial]);
await run(tizenCli, ['install', '-n', path.basename(wgt), '-s', serial, '--', path.dirname(wgt)]);

if (!debug) {
    await run(tizenCli, ['run', '-p', appId, '-s', serial]);
    console.info(`${appId} installed and launched on ${serial}`);
} else {
    // One shell argument: "sdb shell 0 debug <app>" without quotes is closed by the TV
    const output = await run(sdb, ['-s', serial, 'shell', `0 debug ${appId}`]);
    const port = /port:\s*(\d+)/.exec(output)?.[1];
    if (!port) throw new Error('No debug port in the sdb output');

    await run(sdb, ['-s', serial, 'forward', `tcp:${port}`, `tcp:${port}`]);

    // The inspector needs a moment to listen
    let pages: { devtoolsFrontendUrl?: string }[] = [];
    for (let attempt = 0; attempt < 10 && !pages.length; attempt++) {
        await new Promise((resolve) => setTimeout(resolve, 1000));
        pages = await fetch(`http://127.0.0.1:${port}/json`).then((response) => response.json() as Promise<typeof pages>).catch(() => []);
    }

    const frontend = pages[0]?.devtoolsFrontendUrl;
    console.info(`${appId} launched in debug mode on ${serial}`);
    console.info(frontend ? `Inspector: http://127.0.0.1:${port}${frontend}` : `Inspector: http://127.0.0.1:${port}/json`);
}
