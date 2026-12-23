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

const getPlayingMedias = (): HTMLMediaElement[] => [...document.querySelectorAll<HTMLMediaElement>('video, audio')]
    .filter((media) => media.isConnected && !media.paused && !media.ended);

const isMediaPlaying = (): boolean => getPlayingMedias().length > 0;

// The theme video behind the page of an item: in the player of jellyfin-web, but neither on its page nor on
// top of the others (what it is from the start of a playback until its page is there)
const isThemeVideo = (media: HTMLMediaElement): boolean => !isVideoPage() && !!media.closest('.videoPlayerContainer:not(.videoPlayerContainer-onTop)');

// A button of the player: none when jellyfin-web hides it (nothing to choose). jellyfin-web keeps its last
// three pages in the document, in turn: a player left may come before the one on the screen
function getPlayerButton(selector: string): HTMLElement | undefined {
    const button = [...document.querySelectorAll<HTMLElement>(selector)].find((element) => !element.closest('.mainAnimatedPage.hide'));
    return button?.classList.contains('hide') ? undefined : button;
}

// The position, kept in the media: a seek of the video element, which jellyfin-web follows
function seekTo(video: HTMLVideoElement, seconds: number): boolean {
    const end = Number.isFinite(video.duration) ? video.duration : Infinity;
    video.currentTime = Math.min(Math.max(0, seconds), end);
    return true;
}
