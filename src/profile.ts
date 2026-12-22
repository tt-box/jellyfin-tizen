// Playback profile

// Render PGS/VobSub on the TV (libbitsub) instead of burning them in on the server, which
// transcodes the whole video. Only a default: the subtitle settings can still turn it off.
function applyProfileDefaults(): void {
    if (readStorage('subtitlerenderpgs') === null) {
        writeStorage('subtitlerenderpgs', 'true');
    }
}

// Prefer fMP4-HLS for transcoding (keeps AV1/HEVC in copy), as a per user default:
// Settings > Playback > "Prefer fMP4-HLS Media Container" can still turn it off
function preferFmp4Hls(): void {
    try {
        const credentials = JSON.parse(localStorage.getItem('jellyfin_credentials') ?? '{}') as { Servers?: { UserId?: string }[] };

        for (const server of credentials.Servers ?? []) {
            const key = `${server.UserId}-preferFmp4HlsContainer`;
            if (server.UserId && localStorage.getItem(key) === null) {
                localStorage.setItem(key, 'true');
            }
        }
    } catch (error) {
        console.warn('Cannot read the credentials', error);
    }
}

// Widest video the TV can direct play: the panel resolution (DCI 4K included on a UHD panel), or
// Full HD when the Tizen settings limit the videos to 1080p
function getMaxVideoWidth(): number | undefined {
    const width = systeminfo?.resolutionWidth ?? 1920 * getPanelScale();
    if (isVideoLimitedTo1080p()) return Math.min(width, FULL_HD_WIDTH);
    if (width >= 7680) return undefined; // 8K panel: no limit
    return width >= 3840 ? 4096 : width;
}

// HEVC Main10 is decoded by UHD Samsung TVs, but canPlayType does not always report it:
// without it, 10-bit/HDR HEVC would be transcoded for nothing
function fixHevcProfile(profile: DeviceProfile): void {
    if (getPanelScale() < 2) return;

    const video = document.createElement('video');
    if (video.canPlayType('video/mp4; codecs="hvc1.2.4.L153"').replace(/no/, '')) return;

    for (const codecProfile of profile.CodecProfiles ?? []) {
        if (codecProfile.Type !== 'Video' || codecProfile.Codec !== 'hevc') continue;

        for (const condition of codecProfile.Conditions ?? []) {
            // Value may be missing in a profile: only a list of profiles is completed
            if (condition.Property === 'VideoProfile' && typeof condition.Value === 'string' && !condition.Value.includes('main 10')) {
                console.log('Forcing HEVC Main10 support');
                condition.Value = 'main|main 10';
            }

            // Only raise it: never lower a level the TV reports
            if (condition.Property === 'VideoLevel' && typeof condition.Value === 'string' && Number(condition.Value) < 153) {
                condition.Value = '153';
            }
        }
    }
}

// Highest level of each video codec that canPlayType confirms. jellyfin-web probes HEVC Main10 at
// 5.1, 6.1 and 6.2 and AV1 from 6.0 up (5.3 below that): a TV that stops between two of its probes
// (HEVC 5.2) gets the lower one, and a level it misses sends the video to the server for a
// transcode. Levels as Jellyfin compares them: HEVC general_level_idc (level × 30), AV1
// seq_level_idx. Only the 10-bit forms are probed: a decoder of HEVC Main10 or AV1 Main at a level
// also decodes 8-bit at that level.
const VIDEO_LEVEL_PROBES: readonly [codec: string, levels: readonly [level: number, codecs: string][]][] = [
    ['hevc', [
        [120, 'hvc1.2.4.L120'], // 4
        [123, 'hvc1.2.4.L123'], // 4.1
        [150, 'hvc1.2.4.L150'], // 5
        [153, 'hvc1.2.4.L153'], // 5.1
        [156, 'hvc1.2.4.L156'], // 5.2
        [180, 'hvc1.2.4.L180'], // 6
        [183, 'hvc1.2.4.L183'], // 6.1
        [186, 'hvc1.2.4.L186'] // 6.2
    ]],
    ['av1', [
        [12, 'av01.0.12M.10'], // 5.0
        [13, 'av01.0.13M.10'], // 5.1
        [14, 'av01.0.14M.10'], // 5.2
        [15, 'av01.0.15M.10'], // 5.3
        [16, 'av01.0.16M.10'], // 6.0
        [17, 'av01.0.17M.10'], // 6.1
        [18, 'av01.0.18M.10'], // 6.2
        [19, 'av01.0.19M.10'] // 6.3
    ]]
];

function getVideoLevel(levels: readonly (readonly [level: number, codecs: string])[]): number | undefined {
    const video = document.createElement('video');
    const confirmed = levels.filter(([, codecs]) => video.canPlayType(`video/mp4; codecs="${codecs}"`).replace(/no/, ''));
    return confirmed.length > 0 ? Math.max(...confirmed.map(([level]) => level)) : undefined;
}

// Raise the VideoLevel limit of jellyfin-web to the level the TV confirms: only raised, never
// lowered (fixHevcProfile may have raised it already), and never past what canPlayType says
function raiseVideoLevels(profile: DeviceProfile): void {
    for (const [codec, levels] of VIDEO_LEVEL_PROBES) {
        const level = getVideoLevel(levels);
        if (level === undefined) continue;

        for (const codecProfile of profile.CodecProfiles ?? []) {
            if (codecProfile?.Type !== 'Video' || codecProfile.Codec?.toLowerCase() !== codec) continue;

            for (const condition of codecProfile.Conditions ?? []) {
                // Value may be missing or not a number (NaN): left as it is
                if (condition?.Property === 'VideoLevel' && condition.Condition === 'LessThanEqual' && typeof condition.Value === 'string'
                    && Number(condition.Value) < level) {
                    debugLog(`Raising the ${codec} level from ${condition.Value} to ${level}`);
                    condition.Value = String(level);
                }
            }
        }
    }
}

function splitList(list: string | undefined): string[] {
    return (list ?? '').split(',').map((item) => item.trim().toLowerCase()).filter(Boolean);
}

function removeFromList(list: string | undefined, removed: string[]): string {
    return splitList(list).filter((item) => !removed.includes(item)).join(',');
}

// Samsung TVs no longer decode WMV, VC-1 and WMA since Tizen 9 (Samsung media specifications), but
// jellyfin-web still declares them for every Tizen TV: they would fail in direct play
const DROPPED_VIDEO_CODECS = ['vc1', 'wmv1', 'wmv2', 'wmv3'];
const DROPPED_AUDIO_CODECS = ['wma', 'wmav1', 'wmav2', 'wmapro', 'wmalossless'];
const DROPPED_CONTAINERS = new Set(['asf', 'wmv', 'wma']);

function removeWindowsMedia(profile: DeviceProfile): void {
    profile.DirectPlayProfiles = (profile.DirectPlayProfiles ?? []).filter((directPlay) => {
        const containers = splitList(directPlay.Container).filter((container) => !DROPPED_CONTAINERS.has(container));
        // An empty container list would mean "any container": drop the profile instead
        if (containers.length === 0) return false;
        directPlay.Container = containers.join(',');

        if (directPlay.VideoCodec) {
            directPlay.VideoCodec = removeFromList(directPlay.VideoCodec, DROPPED_VIDEO_CODECS);
            if (!directPlay.VideoCodec) return false;
        }

        if (directPlay.AudioCodec) {
            directPlay.AudioCodec = removeFromList(directPlay.AudioCodec, DROPPED_AUDIO_CODECS);
            if (!directPlay.AudioCodec) return false;
        }

        return true;
    });
}

// HEVC disabled in the Tizen settings: the server converts it to H.264 (or another codec of the
// transcoding profiles). A direct play profile without codec list (any video) is left as it is.
const HEVC_CODECS = ['hevc', 'h265'];

function removeHevc(profile: DeviceProfile): void {
    profile.DirectPlayProfiles = (profile.DirectPlayProfiles ?? []).filter((directPlay) => {
        if (!directPlay.VideoCodec) return true;
        directPlay.VideoCodec = removeFromList(directPlay.VideoCodec, HEVC_CODECS);
        // An empty list would mean "any video": drop the profile instead
        return !!directPlay.VideoCodec;
    });

    for (const transcoding of profile.TranscodingProfiles ?? []) {
        if (transcoding.Type === 'Video' && transcoding.VideoCodec) {
            // An empty list would let the server choose any video: H.264 always plays
            transcoding.VideoCodec = removeFromList(transcoding.VideoCodec, HEVC_CODECS) || 'h264';
        }
    }

    if (profile.CodecProfiles) {
        profile.CodecProfiles = profile.CodecProfiles.filter((codecProfile) => !HEVC_CODECS.includes((codecProfile.Codec ?? '').toLowerCase()));
    }
}

// HLS goes through the Samsung player, which is not known to play Opus in HLS segments:
// let the server encode the audio to AAC/AC3 instead
function removeOpusFromHls(profile: DeviceProfile): void {
    for (const directPlay of profile.DirectPlayProfiles ?? []) {
        if (directPlay.Container === 'hls' && directPlay.AudioCodec) {
            directPlay.AudioCodec = removeFromList(directPlay.AudioCodec, ['opus']);
        }
    }

    for (const transcoding of profile.TranscodingProfiles ?? []) {
        if (transcoding.Protocol === 'hls' && transcoding.Type === 'Video' && transcoding.AudioCodec) {
            // An empty list would let the server choose any audio: AAC always plays in HLS
            transcoding.AudioCodec = removeFromList(transcoding.AudioCodec, ['opus']) || 'aac';
        }
    }

    // A direct play HLS profile left without audio codec would accept any audio
    profile.DirectPlayProfiles = profile.DirectPlayProfiles?.filter((directPlay) => directPlay.Container !== 'hls' || !!directPlay.AudioCodec);
}

// DTS and TrueHD: Samsung TVs from 2025 no longer decode them, but jellyfin-web declares them when
// the playback settings enable them ("Enable DTS / TrueHD"): a film would play without sound. Each
// is kept when the TV says it plays it (canPlayType), so a TV that still decodes them keeps them.
// The types are also the DTS and TrueHD checks of the About section (src/settings.ts)
const DTS_TYPES: readonly string[] = ['audio/mp4; codecs="dtsc"', 'audio/mp4; codecs="dtsh"', 'audio/mp4; codecs="dtse"'];
const TRUEHD_TYPES: readonly string[] = ['audio/mp4; codecs="mlpa"'];
const SURROUND_CODECS: readonly [codecs: string[], types: readonly string[]][] = [
    [['dts', 'dca'], DTS_TYPES],
    [['truehd', 'mlp'], TRUEHD_TYPES]
];

function getUnsupportedSurroundCodecs(): string[] {
    const video = document.createElement('video');
    return SURROUND_CODECS.filter(([, types]) => !types.some((type) => video.canPlayType(type).replace(/no/, '')))
        .flatMap(([codecs]) => codecs);
}

function removeUnsupportedSurround(profile: DeviceProfile): void {
    const removed = getUnsupportedSurroundCodecs();

    profile.DirectPlayProfiles = (profile.DirectPlayProfiles ?? []).filter((directPlay) => {
        if (!directPlay.AudioCodec) return true;
        directPlay.AudioCodec = removeFromList(directPlay.AudioCodec, removed);
        // An empty list would mean "any audio": drop the profile instead
        return !!directPlay.AudioCodec;
    });

    for (const transcoding of profile.TranscodingProfiles ?? []) {
        if (transcoding.AudioCodec) {
            // An empty list would let the server choose any audio: AAC always plays
            transcoding.AudioCodec = removeFromList(transcoding.AudioCodec, removed) || 'aac';
        }
    }

    if (profile.CodecProfiles) {
        profile.CodecProfiles = profile.CodecProfiles.filter((codecProfile) => !removed.includes(codecProfile?.Codec?.toLowerCase() ?? ''));
    }
}
