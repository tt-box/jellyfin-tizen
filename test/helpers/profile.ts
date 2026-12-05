/** The device profile as jellyfin-web gets it, and the expected results for sampleProfile() */
import { type Adapter, type DeviceProfile, loadAdapter, type Page, plain, type ProfileOptions, sampleProfile } from './adapter.ts';

export interface Built { profile: DeviceProfile; options: ProfileOptions | undefined; adapter: Adapter }

/** The profile as jellyfin-web gets it: AppHost.init first, then getDeviceProfile with its builder */
export async function profileFor(userAgent: string, page: Page = {}, build: () => DeviceProfile = sampleProfile, { init = true } = {}): Promise<Built> {
    const adapter = loadAdapter(userAgent, page);
    if (init) await adapter.NativeShell.AppHost.init();
    let options: ProfileOptions | undefined;
    const profile = plain(adapter.NativeShell.AppHost.getDeviceProfile((builderOptions) => {
        options = plain(builderOptions);
        return build();
    }, '12.4.0'));
    return { profile, options, adapter };
}

/** sampleProfile() on the TV: no Windows Media, no Opus in HLS */
export const TIZEN_PROFILE: DeviceProfile = {
    DirectPlayProfiles: [
        { Container: 'mp4,m4v', Type: 'Video', VideoCodec: 'h264,hevc', AudioCodec: 'aac,ac3,opus' },
        { Container: 'mkv', Type: 'Video', VideoCodec: 'h264', AudioCodec: 'aac' },
        { Container: 'flac', Type: 'Audio' },
        { Container: 'hls', Type: 'Video', VideoCodec: 'h264,hevc', AudioCodec: 'aac' }
    ],
    TranscodingProfiles: [
        { Container: 'mp4', Type: 'Video', Protocol: 'hls', VideoCodec: 'hevc,h264', AudioCodec: 'aac,ac3' },
        { Container: 'opus', Type: 'Audio', Protocol: 'http', AudioCodec: 'opus' }
    ],
    CodecProfiles: []
};
