import assert from 'node:assert/strict';
import { test } from 'node:test';
import { type Json, loadAdapter, plain, sampleProfile, TIZEN_10, TIZEN_8, TIZEN_9 } from '../helpers/adapter.ts';

function profileFor(userAgent: string, page: object = {}, build: () => Json = sampleProfile): { profile: Json; options: Json; context: Json } {
    const context = loadAdapter(userAgent, page);
    let options: Json;
    const profile = plain(context.NativeShell.AppHost.getDeviceProfile((builderOptions: Json) => {
        options = plain(builderOptions);
        return build();
    }));
    return { profile, options, context };
}

test('Tizen 9+ drops Windows Media and Opus in HLS', () => {
    const { profile } = profileFor(TIZEN_10);
    assert.deepEqual(profile.DirectPlayProfiles, [
        { Container: 'mp4,m4v', Type: 'Video', VideoCodec: 'h264,hevc', AudioCodec: 'aac,ac3,opus' },
        { Container: 'mkv', Type: 'Video', VideoCodec: 'h264', AudioCodec: 'aac' },
        { Container: 'flac', Type: 'Audio' },
        { Container: 'hls', Type: 'Video', VideoCodec: 'h264,hevc', AudioCodec: 'aac' }
    ]);
    assert.deepEqual(profile.TranscodingProfiles, [
        { Container: 'mp4', Type: 'Video', Protocol: 'hls', VideoCodec: 'hevc,h264', AudioCodec: 'aac,ac3' },
        { Container: 'opus', Type: 'Audio', Protocol: 'http', AudioCodec: 'opus' }
    ]);
});

test('Windows Media is dropped from Tizen 9.0 exactly, kept on Tizen 8', () => {
    const containers = (userAgent: string): string[] => profileFor(userAgent).profile.DirectPlayProfiles.map((directPlay: Json) => directPlay.Container);
    assert.ok(!containers(TIZEN_9).includes('wmv'));
    const tizen8 = containers(TIZEN_8);
    assert.ok(tizen8.includes('wmv') && tizen8.includes('asf') && tizen8.includes('wma'));
    assert.equal(profileFor(TIZEN_8).profile.DirectPlayProfiles[1].VideoCodec, 'h264,vc1');
});

test('Opus is removed from HLS on every TV: an HLS direct play left without audio goes, an HLS transcoding gets AAC', () => {
    const { profile } = profileFor(TIZEN_8, {}, () => ({
        DirectPlayProfiles: [{ Container: 'hls', Type: 'Video', AudioCodec: 'opus' }],
        TranscodingProfiles: [{ Container: 'ts', Type: 'Video', Protocol: 'hls', AudioCodec: 'opus' }]
    }));
    assert.deepEqual(profile.DirectPlayProfiles, []);
    assert.equal(profile.TranscodingProfiles[0].AudioCodec, 'aac');
});

test('builder options: SSA rendering, and the widest video the panel plays', () => {
    assert.deepEqual(profileFor(TIZEN_10).options, { enableSsaRender: true, maxVideoWidth: 4096 });
    assert.equal(profileFor(TIZEN_10, { uhd: false }).options.maxVideoWidth, 1920);
    assert.equal(profileFor(TIZEN_10, { is8K: true }).options.maxVideoWidth, undefined);
});

const hevc = (profile: string, level: string) => (): Json => ({ ...sampleProfile(), CodecProfiles: [{ Type: 'Video', Codec: 'hevc', Conditions: [
    { Condition: 'EqualsAny', Property: 'VideoProfile', Value: profile },
    { Condition: 'LessThanEqual', Property: 'VideoLevel', Value: level }
] }] });
const hevcConditions = (page: object, build: () => Json): string[] => profileFor(TIZEN_10, page, build).profile.CodecProfiles[0].Conditions.map((condition: Json) => condition.Value);

test('HEVC Main10 is forced on a UHD panel whose canPlayType misses it, the level raised to 153 at least', () => {
    assert.deepEqual(hevcConditions({}, hevc('main', '150')), ['main|main 10', '153']);
    assert.deepEqual(hevcConditions({}, hevc('main', '152')), ['main|main 10', '153']);
    assert.deepEqual(hevcConditions({}, hevc('main', '153')), ['main|main 10', '153']);
    assert.deepEqual(hevcConditions({}, hevc('main|main 10', '156')), ['main|main 10', '156']); // never lowered
});

test('HEVC is left as is when the TV reports Main10, or on a Full HD panel', () => {
    assert.deepEqual(hevcConditions({ canPlay: 'probably' }, hevc('main', '150')), ['main', '150']);
    assert.deepEqual(hevcConditions({ uhd: false }, hevc('main', '150')), ['main', '150']);
});

test('PGS rendering and fMP4-HLS are defaults that the user settings keep', () => {
    const { context } = profileFor(TIZEN_10, { storage: {
        jellyfin_credentials: JSON.stringify({ Servers: [{ UserId: 'u1' }, { UserId: 'u2' }, {}] }),
        'u2-preferFmp4HlsContainer': 'false'
    } });
    assert.equal(context.store.get('subtitlerenderpgs'), 'true');
    assert.equal(context.store.get('u1-preferFmp4HlsContainer'), 'true');
    assert.equal(context.store.get('u2-preferFmp4HlsContainer'), 'false');
    assert.equal(context.store.get('undefined-preferFmp4HlsContainer'), undefined);

    assert.equal(loadAdapter(TIZEN_10, { storage: { subtitlerenderpgs: 'false' } }).store.get('subtitlerenderpgs'), 'false');
});

test('unreadable credentials do not break the profile', () => {
    const { profile } = profileFor(TIZEN_10, { storage: { jellyfin_credentials: '{not json' } });
    assert.ok(profile.DirectPlayProfiles.length > 0);
});
