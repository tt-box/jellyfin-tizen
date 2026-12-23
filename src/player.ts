// What the page of jellyfin-web shows and plays: its video player, its dialogs

function isVideoPage(): boolean {
    return location.hash.replace(/^#/, '').split('?')[0] === '/video';
}

function isDialogOpen(): boolean {
    return !!document.querySelector('.dialogContainer .dialog.opened');
}

// The video of the player of jellyfin-web, when it plays one: once stopped, currentSrc keeps its last
// source and only networkState tells there is none
function getPlayerVideo(): HTMLVideoElement | undefined {
    if (!isVideoPage()) return undefined;
    return [...document.querySelectorAll('video')].find((video) => !!video.currentSrc && video.networkState !== HTMLMediaElement.NETWORK_EMPTY);
}

function isMediaPlaying(): boolean {
    return [...document.querySelectorAll<HTMLMediaElement>('video, audio')]
        .some((media) => media.isConnected && !media.paused && !media.ended);
}

// The position, kept in the media: a seek of the video element, which jellyfin-web follows
function seekTo(video: HTMLVideoElement, seconds: number): boolean {
    const end = Number.isFinite(video.duration) ? video.duration : Infinity;
    video.currentTime = Math.min(Math.max(0, seconds), end);
    return true;
}
