// Startup, last part: every part is declared, nothing ran yet

// First, so that jellyfin-web gets its shell whatever fails below
window.NativeShell = Shell;

// Each install alone: a failing one is logged, the others still run
const INSTALLS: [name: string, install: () => void][] = [
    ['core', installCore],
    ['device', installAppInfo],
    ['profile', applyProfileDefaults],
    ['links', installLinks],
    ['keys', installKeys],
    ['screensaver', installScreensaver],
    ['background', installBackground]
];

for (const [name, install] of INSTALLS) {
    try {
        install();
    } catch (error) {
        console.error(`[tizen] ${name} failed`, error);
    }
}
