// Startup, last part: every part is declared, nothing ran yet

// First, so that jellyfin-web gets its shell whatever fails below
window.NativeShell = Shell;

// Each install alone: a failing one is logged, the others still run
const INSTALLS: [name: string, install: () => void][] = [
    // First: the warnings and errors of the startup are in the diagnostic log
    ['diagnostics', installDiagnostics],
    ['core', installCore],
    // Early: the keys and the long frames of the startup are measured too
    ['responsiveness', installResponsiveness],
    ['device', installAppInfo],
    ['profile', applyProfileDefaults],
    ['bitrate', installEthernetBitrate],
    ['links', installLinks],
    // Before keys: Back gives up a trailer that loads
    ['youtube', installYouTube],
    // Before keys: Green in a segment skips it instead of its action
    ['segments', installSegments],
    // Before keys: the keys of its dialog go to it first
    ['settings', installSettings],
    ['keys', installKeys],
    ['channels', installChannels],
    ['screensaver', installScreensaver],
    ['reports', installReports],
    ['background', installBackground],
    ['blurhash', installBlurhash],
    ['captions', installCaptions],
    ['voice', installVoice],
    // Before jellyfin-web opens its sockets to the server
    ['volume', installVolume]
];

for (const [name, install] of INSTALLS) {
    try {
        install();
    } catch (error) {
        console.error(`[tizen] ${name} failed`, error);
    }
}
