/**
 * What the adapter (src/) relies on in the jellyfin-web build of www/, checked by test/contract.test.ts.
 *
 * Each entry: what it is, the www/ files to search (a glob on the file name, * for any characters)
 * and a needle, a string or a regular expression on the minified code. A needle is the shortest
 * code that still shows the behaviour: when jellyfin-web changes it, check the adapter, then the
 * needle. The build of the CI (Chromium 130, with arrow functions and methods) and a local one do not
 * have the same minified code: a needle has to match both.
 */
export interface ContractEntry {
    what: string;
    files: string;
    needle: string | RegExp;
}

const MAIN = 'main.*.bundle.js';
const ANY = '*.js';
// The video player (its template and its controller)
const VIDEO_PLAYER = 'playback-video*.js';
// The YouTube player of the trailers (src/youtube.ts)
const YOUTUBE = 'youtubePlayer-plugin*.js';

/** The methods of YT.Player the YouTube plugin calls: the bridge of src/youtube.ts has each one (test/adapter/youtube.test.ts) */
export const YOUTUBE_PLAYER_METHODS = ['playVideo', 'pauseVideo', 'stopVideo', 'seekTo', 'getCurrentTime', 'getDuration', 'getPlayerState',
    'setVolume', 'getVolume', 'mute', 'unMute', 'isMuted', 'setSize', 'destroy'] as const;

/** The other methods of YT.Player (its reference): one the plugin starts to call would be missing from the bridge */
export const YOUTUBE_PLAYER_OTHER_METHODS: readonly string[] = ['loadVideoById', 'loadVideoByUrl', 'cueVideoById', 'cueVideoByUrl', 'loadPlaylist', 'cuePlaylist', 'nextVideo', 'previousVideo',
    'playVideoAt', 'setLoop', 'setShuffle', 'getPlaybackRate', 'setPlaybackRate', 'getAvailablePlaybackRates', 'getVideoLoadedFraction', 'getPlaybackQuality', 'setPlaybackQuality',
    'getAvailableQualityLevels', 'getVideoUrl', 'getVideoEmbedCode', 'getVideoData', 'getPlaylist', 'getPlaylistIndex', 'getIframe', 'setOption', 'getOption', 'getOptions', 'loadModule', 'unloadModule'];

/** What jellyfin-web asks of window.NativeShell: the members src/shell.ts gives, and the ones it leaves out (jellyfin-web tests them first) */
export const NATIVE_SHELL: readonly string[] = [
    // screen: called through a variable
    ...['init', 'screen', 'appName', 'appVersion', 'deviceId', 'deviceName', 'exit', 'getDefaultLayout', 'getDeviceProfile', 'supports'].map((name) => 'AppHost.' + name),
    'enableFullscreen', 'disableFullscreen', 'getPlugins', 'openUrl', 'downloadFile', 'downloadFiles', 'findServers', 'updateMediaSession', 'hideMediaSession', 'updateVolumeLevel',
    'onLocalUserSignedIn', 'onLocalUserSignedOut', 'openClientSettings', 'openDownloadManager', 'selectServer'
];

export const CONTRACT: readonly ContractEntry[] = [
    // NativeShell: the calls of jellyfin-web to the entry points (src/shell.ts), not their bare names
    ...['AppHost.init()', 'AppHost.supports(', 'AppHost.getDefaultLayout()', 'AppHost.exit()', 'AppHost.deviceName()', 'enableFullscreen()', 'getPlugins()'].map((call) => ({
        what: 'NativeShell entry point ' + call.replace(/\(\)?$/, ''), files: MAIN, needle: 'window.NativeShell.' + call
    })),
    { what: 'NativeShell.openUrl gets the URL and the target', files: MAIN, needle: /window\.NativeShell\.openUrl\(\w+,\w+\)/ },
    { what: 'getDeviceProfile gets the profile builder and the jellyfin-web version', files: MAIN, needle: /NativeShell\.AppHost\.getDeviceProfile\(\w+(?:\.\w+)?,"\d+\.\d+\.\d+"\)/ },

    // Profile builder options the adapter passes (src/shell.ts getDeviceProfile)
    { what: 'profile option maxVideoWidth', files: MAIN, needle: '.maxVideoWidth' },
    { what: 'profile option enableSsaRender', files: MAIN, needle: '.enableSsaRender' },

    // Defaults the adapter writes in localStorage (src/profile.ts)
    { what: 'PGS rendering setting, read from localStorage', files: MAIN, needle: /"true"===\w+\.\w+\.get\("subtitlerenderpgs"\)/ },
    { what: 'fMP4-HLS setting, a local (not server) user setting', files: MAIN, needle: 'this.get("preferFmp4HlsContainer",!1)' },
    { what: 'user settings in localStorage are keyed "<UserId>-<name>"', files: MAIN, needle: /return \w&&\(\w=\w\+"-"\+\w\),\w/ },
    // Subtitle appearance of each user (src/captions.ts): a local user setting, its values
    { what: 'subtitle appearance: a local user setting under localplayersubtitleappearance3, merged into the defaults', files: MAIN, needle: /\w=\w\|\|"localplayersubtitleappearance3",Object\.assign\(\w+,JSON\.parse\(this\.get\(\w,!1\)/ },
    { what: 'subtitle appearance: dropShadow raised, depressed, uniform, none', files: 'htmlVideoPlayer-plugin*.js', needle: /\.dropShadow\|\|""\)\{case"raised":[^]*?case"depressed":[^]*?case"uniform":[^]*?case"none":/ },
    { what: 'subtitle appearance: textSize smaller to extralarge', files: 'htmlVideoPlayer-plugin*.js', needle: /\.textSize\|\|""\)\{(?=[^]{0,400}case"smaller":)(?=[^]{0,400}case"small":)(?=[^]{0,400}case"large":)(?=[^]{0,400}case"extralarge":)/ },
    { what: 'subtitle appearance: textColor and textBackground as CSS colours', files: 'htmlVideoPlayer-plugin*.js', needle: /\.textBackground\|\|"transparent"[^]{0,80}name:"background-color"[^]{0,80}\.textColor\|\|"#ffffff"/ },
    { what: 'credentials in localStorage under jellyfin_credentials', files: ANY, needle: '"jellyfin_credentials"' },
    { what: 'credentials have a Servers list', files: ANY, needle: 'credentials().Servers' },

    // App mode set by scripts/build.ts in index.html
    { what: 'appMode cordova handling (no service worker, persistent device id)', files: MAIN, needle: '"cordova"===window.appMode' },

    // Device id (src/device.ts)
    { what: 'device id key _deviceId2', files: MAIN, needle: '"_deviceId2"' },

    // The device profile, as src/profile.ts changes it
    { what: 'the profile limits the level of a codec: LessThanEqual VideoLevel', files: MAIN, needle: 'Condition:"LessThanEqual",Property:"VideoLevel",Value:' },
    { what: 'the profile lists the profiles of a codec: EqualsAny VideoProfile', files: MAIN, needle: 'Condition:"EqualsAny",Property:"VideoProfile",Value:' },
    { what: 'the profile converts a video to HLS, with a list of audio codecs', files: MAIN, needle: /Type:"Video",AudioCodec:[^{}]{0,80}?,VideoCodec:[^{}]{0,80}?,Protocol:"hls"/ },

    // The source of the video is the URL of the server (src/background.ts, src/segments.ts), not a blob: of hls.js
    { what: 'HLS plays with the player of the TV on Tizen, not with hls.js', files: ANY, needle: /null==window\.MediaSource\)return!1;[^]{0,80}?\.tizen\|\|\w+(?:\.\w+)*\.web0s\)return!1/ },

    // Remote keys (src/keys.ts)
    { what: 'the subtitle button of the player opens its menu', files: VIDEO_PLAYER, needle: '.querySelector(".btnSubtitles").addEventListener("click"' },
    { what: 'the subtitle button is shown when there are subtitles', files: VIDEO_PLAYER, needle: /subtitleTracks\(\w+\)\.length\?\(\w+\.querySelector\("\.btnSubtitles"\)\.classList\.remove\("hide"\)/ },
    // The pages kept in the document (getPlayerButton of src/player.ts)
    { what: 'jellyfin-web keeps three pages in the document, .mainAnimatedPage, hidden with the class hide', files: MAIN, needle: />=3&&\(\w+=0\)[^]{0,1500}?\.classList\.add\("mainAnimatedPage"\)/ },
    { what: 'the keyboard navigation leaves a key already handled', files: MAIN, needle: /window\.addEventListener\("keydown",\(?(?:function\(\w\)|\w=>|\(\w\)=>)\{if\(\w\.defaultPrevented\)return/ },
    { what: 'the screen saver of jellyfin-web closes at any key that reaches the window', files: MAIN, needle: /\.hideOnKey&&window\.addEventListener\("keydown",\w+,!0\)/ },
    // Theme videos (src/player.ts)
    { what: 'a playback started over a theme video keeps its player, without videoPlayerContainer-onTop', files: ANY, needle: /createMediaElement\(\w+\)\{const \w+=document\.querySelector\("\.videoPlayerContainer"\);if\(\w+\)\{(?:(?!videoPlayerContainer-onTop)[^]){0,500}?return [^]{0,80}?Promise\.resolve\(\w+\)\}/ },
    { what: 'the player made for a playback is on top of the page until the page of the player, the one of a theme video is not', files: ANY, needle: /\.fullscreen\?\w+(?:\.\w+)*\.showVideoOsd\(\)\.then\(this\.onNavigatedToOsd\):[^]{0,120}?classList\.remove\("videoPlayerContainer-onTop"\)/ },
    { what: 'keydown: the KeyboardEvent.code fallback for unknown key codes', files: MAIN, needle: /\[(\w)\.keyCode\]\|\|\1\.code/ },
    { what: 'the key code Pause pauses', files: MAIN, needle: /case"Pause":\w+(?:\.\w+)*\.handleCommand\("pause"\)/ },
    { what: 'key name Find (search)', files: MAIN, needle: 'case"Find":' },
    { what: 'key name MediaTrackNext', files: MAIN, needle: 'case"MediaTrackNext":' },
    { what: 'the key code MediaTrackPrevious plays the previous item', files: MAIN, needle: /case"MediaTrackPrevious":\w+(?:\.\w+)*\.handleCommand\("previoustrack"\)/ },
    { what: 'video player route /video', files: MAIN, needle: '{path:"video",' },
    { what: 'dialogs are in a .dialogContainer', files: MAIN, needle: 'classList.add("dialogContainer")' },
    { what: 'an open dialog has the class opened', files: MAIN, needle: 'classList.add("opened")' },
    { what: 'jellyfin-web finds the open dialog with the selector of the adapter', files: MAIN, needle: '".dialogContainer .dialog.opened"' },

    // Exit asked by Back (src/keys.ts, src/shell.ts)
    { what: 'Back without a previous page asks the exit', files: MAIN, needle: /back:(?:function\(\)|\(\)=>)\{\w+\.appRouter\.canGoBack\(\)\?\w+\.appRouter\.back\(\):\w+\.\w+\.supports\(\w+\.\w+\.Exit\)&&\w+\.\w+\.exit\(\)\}/ },
    { what: 'in the app, the exit is confirmed by an action sheet: only "yes" exits', files: MAIN, needle: /title:\w+\.\w+\.translate\("MessageConfirmAppExit"\),items:\[\{id:"yes",[^\]]*\{id:"no",[^\]]*\]\}\)\.then\(\(function\(\w\)\{"yes"===\w&&\w+\(\)\}\)\)/ },
    { what: 'an action sheet button has the id of its item in data-id', files: ANY, needle: /actionSheetMenuItem"[\s\S]{0,900}?data-id="'\+\(null==/ },

    // Colour keys of the Tizen settings (src/keys.ts): the player buttons they click, in the video player chunk
    { what: 'the audio button is hidden with one audio track', files: VIDEO_PLAYER, needle: /audioTracks\(\w+\)\.length>1\?\w+\.querySelector\("\.btnAudio"\)\.classList\.remove\("hide"\)/ },
    { what: 'the chapter buttons are hidden without chapters (one or none)', files: VIDEO_PLAYER, needle: /btnPreviousChapter"\)\.classList\.remove\("hide"\)[\s\S]{0,120}?btnNextChapter"\)\.classList\.remove\("hide"\)/ },
    { what: 'the previous chapter button goes to the previous chapter', files: VIDEO_PLAYER, needle: /\.btnPreviousChapter"\)\.addEventListener\("click",\(?function\(\)\{\w+\.\w+\.previousChapter\(\w+\)\}/ },
    { what: 'the next chapter button goes to the next chapter', files: VIDEO_PLAYER, needle: /\.btnNextChapter"\)\.addEventListener\("click",\(?function\(\)\{\w+\.\w+\.nextChapter\(\w+\)\}/ },
    { what: 'the settings button of the player opens the playback settings', files: VIDEO_PLAYER, needle: '.btnVideoOsdSettings").addEventListener("click"' },
    { what: 'on TV, a navigation key (the ArrowUp of the OSD action) shows the video OSD', files: VIDEO_PLAYER, needle: /\.tv&&\w+\.\w+\.isNavigationKey\(\w\)\)\w\.shiftKey\|\|\w\(\)/ },

    // Video resolution and HEVC of the Tizen settings (src/display.ts, src/profile.ts)
    { what: 'getDeviceProfile asks NativeShell at each call (each playback): the settings apply to the next one', files: MAIN, needle: /getDeviceProfile[\s\S]{0,250}?window\.NativeShell\.AppHost\.getDeviceProfile\(/ },
    { what: 'appHost.screen() is NativeShell.AppHost.screen()', files: MAIN, needle: /\.screen\?\w+=\w+\.screen\(\)|\?\.screen\(\)/ },
    { what: 'the screen gives maxAllowedWidth, its widest side', files: MAIN, needle: /maxAllowedWidth=Math\.max\(\w\.width,\w\.height\)/ },
    { what: 'with the resolution of the screen as the maximum of the user, the screen caps the width of the converted videos', files: MAIN, needle: /\.screen\(\)[^;]{0,60}maxAllowedWidth/ },
    { what: 'the profile builder names HEVC "hevc" in its codec lists', files: MAIN, needle: '.push("hevc")' },
    { what: 'the profile builder names HEVC "hevc" in its codec profiles', files: MAIN, needle: 'Codec:"hevc"' },

    // Channel +/- and Live TV (src/channels.ts)
    { what: 'the rows with data-navcommands page 12 items on the pageup command', files: ANY, needle: /"pageup"===\w\?\(\w+\.\w+\.moveFocus\(\w\.target,this,"\."\+this\.getAttribute\("data-navcommands"\),-12\)/ },
    { what: 'the rows with data-navcommands page 12 items on the pagedown command', files: ANY, needle: /"pagedown"===\w&&\(\w+\.\w+\.moveFocus\(\w\.target,this,"\."\+this\.getAttribute\("data-navcommands"\),12\)/ },
    { what: 'the commands of the input manager are "command" events with detail.command', files: MAIN, needle: /new CustomEvent\("command",\{detail:\{command:\w+\},bubbles:!0,cancelable:!0\}\)/ },
    { what: 'ApiClient.getLiveTvChannels asks LiveTv/Channels with the query', files: ANY, needle: /key:"getLiveTvChannels",value:function\((\w)\)\{var \w=this\.getUrl\("LiveTv\/Channels",\1\|\|\{\}\)/ },
    { what: 'ApiClient.getCurrentUserId', files: ANY, needle: 'key:"getCurrentUserId"' },
    { what: 'a Live TV channel plays as an item of Type TvChannel', files: VIDEO_PLAYER, needle: /"TvChannel"===\w+\.Type/ },
    { what: 'the grids are .itemsContainer', files: ANY, needle: '<div is="emby-itemscontainer" class="itemsContainer' },
    { what: 'the rows have their items in a .scrollSlider', files: ANY, needle: 'this.querySelector(".scrollSlider")' },

    // Local quality on Ethernet (src/network.ts): "<key>-<media type>-<in the local network>"
    { what: 'the bandwidth test setting is enableautobitratebitrate-<type>-<in network>', files: MAIN, needle: /enableAutomaticBitrateDetection(?:",value:function)?\((\w),(\w),\w\)\{[^}]{0,40}?"enableautobitratebitrate-"\+\2\+"-"\+\1\b/ },
    { what: 'the maximum bitrate setting is maxbitrate-<type>-<in network>, 1.5 Mbps without a value', files: MAIN, needle: /maxStreamingBitrate(?:",value:function)?\((\w),(\w),\w\)\{[^}]{0,40}?"maxbitrate-"\+\2\+"-"\+\1\b[^}]{0,160}?parseInt\(this\.get\(\w\)\|\|"0",10\)\|\|(?:15e5|1500000)\b/ },

    // Blurhash placeholders (src/blurhash.ts): the lazy loader of the images
    { what: 'a blurhash canvas has the class blurhash-canvas and is inserted just before its image', files: ANY, needle: /\w\.classList\.add\("blurhash-canvas"\),(\w)\.parentNode\.insertBefore\(\w,\1\)/ },
    { what: 'a loaded image has no data-src anymore, and the class lazy-image-fadein or lazy-image-fadein-fast', files: ANY, needle: /\.removeAttribute\("data-src"\),[^;]{0,60}\.classList\.add\("lazy-image-fadein-fast"\):\w\.classList\.add\("lazy-image-fadein"\)/ },
    { what: 'an unloaded image has its data-src again, and no fade-in class', files: ANY, needle: /\.setAttribute\("data-src",\w\),\w\.classList\.remove\("lazy-image-fadein-fast","lazy-image-fadein"\)/ },

    // Digits of the player (src/keys.ts), and the media keys of the voice control (src/voice.ts)
    { what: 'a digit seeks to its tenth of the video', files: VIDEO_PLAYER, needle: /\.startsWith\("Digit"\)[^]{0,200}?\.seekPercent\(10\*\w,/ },
    ...Object.entries({ MediaPlay: 'play', MediaStop: 'stop', MediaRewind: 'rewind', MediaFastForward: 'fastforward' })
        .map(([key, command]) => ({ what: 'the key ' + key + ' is the command ' + command, files: MAIN, needle: new RegExp(`case"${key}":\\w+(?:\\.\\w+)?\\.handleCommand\\("${command}"\\)`) })),

    // Voice control (src/voice.ts), with the chapter buttons above
    { what: 'the texts of a card have the class cardText', files: ANY, needle: /"cardText cardTextCentered":"cardText"/ },
    { what: 'the previous track button goes to the previous item', files: VIDEO_PLAYER, needle: /\.btnPreviousTrack"\)\.addEventListener\("click",\(?function\(\)\{\w+\.\w+\.previousTrack\(\w+\)\}/ },
    { what: 'the next track button goes to the next item', files: VIDEO_PLAYER, needle: /\.btnNextTrack"\)\.addEventListener\("click",\(?function\(\)\{\w+\.\w+\.nextTrack\(\w+\)\}/ },
    { what: 'the track buttons are hidden with one item in the queue', files: VIDEO_PLAYER, needle: /\.length>1(?:&&|\)\{)[^;]{0,80}\.btnPreviousTrack"\)[^;]{0,60}\.btnNextTrack"\)[,;]\w+\.classList\.remove\("hide"\)/ },
    { what: 'SetSubtitleStreamIndex has its index in Arguments.Index', files: MAIN, needle: /case"SetSubtitleStreamIndex":this\.setSubtitleStreamIndex\(parseInt\(\w\.Arguments\.Index,10\)/ },
    { what: 'search page route /search', files: MAIN, needle: '{path:"search"' },
    { what: 'the search page reads its words in the query parameter', files: 'search.*.js', needle: /\("query"\)[^]{0,400}?id:"searchPage"/ },
    { what: 'a card has the class card', files: ANY, needle: '{card:!0' },
    { what: 'a card is a button on TV, its aria-label the name of the item', files: ANY, needle: /"button"===\w+\?\([^;]{0,60} aria-label="[^;]{0,20}\.Name\)/ },

    // Background restart (src/background.ts)
    { what: 'the playback manager reports the start', files: MAIN, needle: /,"reportPlaybackStart"\)/ },
    { what: 'the playback manager reports the progress', files: MAIN, needle: /,"reportPlaybackProgress"[,)]/ },
    { what: 'ApiClient.reportPlaybackStart', files: ANY, needle: 'key:"reportPlaybackStart"' },
    { what: 'ApiClient.reportPlaybackProgress', files: ANY, needle: 'key:"reportPlaybackProgress"' },
    { what: 'window.ApiClient is the client of the current server', files: MAIN, needle: /window\.ApiClient=\w/ },
    { what: 'ApiClient.ajax takes the request', files: ANY, needle: /key:"ajax",value:function\((\w),(\w)\)\{return \1\?this\.fetch\(\1,\2\)/ },
    { what: 'ApiClient.getUrl takes the name, then the query', files: ANY, needle: /key:"getUrl",value:function\((\w),(\w),\w\)\{if\(!\1\)/ },
    { what: 'ApiClient.deviceId', files: ANY, needle: 'key:"deviceId",value:function(){return this._deviceId}' },
    { what: 'ApiClient.serverAddress', files: ANY, needle: 'key:"serverAddress",value:function(' },
    { what: 'ApiClient.accessToken, null when signed out', files: ANY, needle: /key:"accessToken",value:function\(\)\{return this\._loggedIn\?[^}]{0,60}:null\}/ },
    { what: 'a playback report is the PlayState, with the ItemId', files: MAIN, needle: /Object\.assign\(\{\},(\w)\.PlayState\);\w\.ItemId=\1\.NowPlayingItem\.Id/ },
    { what: 'the PlayState has the LiveStreamId and the PlaylistItemId', files: MAIN, needle: /PlayState\.LiveStreamId=\w\.LiveStreamId\)[^]{0,120}?PlayState\.PlaylistItemId=/ },
    { what: 'the reported queue has the Id and PlaylistItemId of its items, a ServerId for another server only', files: MAIN, needle: /\.NowPlayingQueue=[^]{0,300}?\{Id:(\w)\.Id,PlaylistItemId:\1\.PlaylistItemId\};return \1\.ServerId!==/ },
    { what: 'a Play command gives its ids, position, media source, streams and index to play()', files: MAIN, needle: /\.play\(\{ids:(\w)\.ItemIds,startPositionTicks:\1\.StartPositionTicks,mediaSourceId:\1\.MediaSourceId,audioStreamIndex:\1\.AudioStreamIndex,subtitleStreamIndex:\1\.SubtitleStreamIndex,startIndex:\1\.StartIndex/ },
    { what: 'startIndex counts the items the server returned, before their parts are added', files: MAIN, needle: /\b(\w)\.startIndex\)\{let (\w)=0;for\(let (\w)=0;\3<\1\.startIndex;\3\+\+\)\2\+=\w\[\3\]\.length;\1\.startIndex=\2\}/ },
    { what: 'the items of a Play command are asked without the virtual ones', files: MAIN, needle: /\.ExcludeLocationTypes="Virtual",\w\.EnableTotalRecordCount=!1,\w\.CollapseBoxSetItems=!1/ },
    { what: 'ApiClient.getSessions', files: ANY, needle: 'key:"getSessions"' },
    { what: 'ApiClient.getItems takes the user, then the query', files: ANY, needle: /key:"getItems",value:function\((\w),(\w)\)\{[^}]*"Users\/"\.concat\(\1,"\/Items"\),\2\)/ },
    { what: 'ApiClient.getAdditionalVideoParts takes the user, then the item', files: ANY, needle: /key:"getAdditionalVideoParts",value:function\(\w,(\w)\)\{.{0,120}"Videos\/"\.concat\(\1,"\/AdditionalParts"\)/ },
    { what: 'the parts of the movies and episodes are added by jellyfin-web, after the items of the server', files: MAIN, needle: /\.PartCount>1&&\[\w+\.\w+\.Episode,\w+\.\w+\.Movie\]\.includes\(\w+\.Type\)/ },
    { what: 'the green of the subtitle settings of a TV', files: ANY, needle: '<option value="#008000">${SubtitleGreen}</option>' },

    { what: 'a new playback stops the current player before it asks the server for the stream', files: MAIN, needle: /_playNextAfterEnded=!1,[\s\S]{0,300}?\.stop\(!1\)[\s\S]{0,1500}?Promise\.all\(\[(\w),\w\.getDeviceProfile\(/ },
    { what: 'a stopped player has no stream until the next one is known: a second command then is lost, waitForPlayer', files: MAIN, needle: /\.stop\(!1\)[^]{0,120}?\.streamInfo=null/ },
    { what: 'the player has its stream before it loads the source (loadstart): the next command works from then on', files: MAIN, needle: /\.streamInfo=(\w+),\w+\.play\(\1\)\.then/ },
    { what: 'a stopped video player removes its source (emptied)', files: ANY, needle: /\.src="",\w\.innerHTML="",\w\.removeAttribute\("src"\)/ },

    // Volume commands of the remote control apps (src/volume.ts)
    { what: 'jellyfin-apiclient opens its socket with new WebSocket on the socket endpoint of the server', files: ANY, needle: /this\.getUrl\("socket"\)[\s\S]{0,300}?new WebSocket\(/ },
    { what: 'the SDK socket is on the socket endpoint of the server', files: ANY, needle: /this\.webSocket=new \w+\.\w+\(this\.accessToken\?this\.getUri\((?:"socket"|\w+\.MD),/ },
    { what: 'the socket endpoint of the SDK is "socket"', files: ANY, needle: /this\.getUri\("socket",|MD:(?:function\(\)\{return |\(\)=>)(\w)\b[\s\S]{0,1500}?(?:var|const|let) \1="socket"/ },
    { what: 'the SDK opens its socket with new WebSocket', files: ANY, needle: 'this.socket=new WebSocket(this.url.toString())' },
    { what: 'a GeneralCommand message has the command (Name) in its Data', files: MAIN, needle: /\.GeneralCommand\],\(?(?:function\(\w\)\{return function(?=[\s\S]{0,4000}?\}\(\w\.Data,\w\)\}\)\))|\(\{Data:(\w)\}\)=>function(?=[\s\S]{0,4000}?\}\(\1,\w\)\)))\(\w,\w\)\{switch\(console\.debug\("Received command: "\+\w\.Name\),\w\.Name\)/ },
    { what: 'SetVolume has its volume in Arguments.Volume', files: MAIN, needle: /case"SetVolume":(?:\w+\(\),)?\w+\.\w+\.setVolume\(\w+\.Arguments\.Volume\)/ },
    { what: 'a local player with PhysicalVolumeControl has no volume of its own', files: MAIN, needle: /function \w+\(\w\)\{return \w\.isLocalPlayer&&\w+\.\w+\.supports\(\w+\.\w+\.PhysicalVolumeControl\)\}/ },
    { what: 'setVolume is ignored for such a player: the adapter applies it to the TV', files: MAIN, needle: /\.setVolume=function\(\w,\w\)\{\(\w=\w\|\|\w\._currentPlayer\)&&!\w+\(\w\)&&\w\.setVolume\(\w\)\}/ },
    { what: 'volumeUp is ignored for such a player: the adapter applies it to the TV', files: MAIN, needle: /\.volumeUp=function\(\w\)\{\(\w=\w\|\|\w\._currentPlayer\)&&!\w+\(\w\)&&\w\.volumeUp/ },
    { what: 'setMute is not: the adapter keeps the mute commands it applies from jellyfin-web', files: MAIN, needle: /setMute(?:",value:function\(\w\)\{var \w=arguments\.length>1&&void 0!==arguments\[1\]\?arguments\[1\]:|\(\w,\w=)this\._currentPlayer(?:;|\)\{)\w&&\w\.setMute\(\w\)\}/ },
    { what: 'a message of the server has a MessageId, the same on each socket (jellyfin-apiclient skips the copies)', files: ANY, needle: /(\w)=\w\.MessageId;if\(\1\)\{if\(\w\[\1\]\)return;/ },
    { what: 'the video player follows the volumechange of its element (a report)', files: ANY, needle: /\.addEventListener\("volumechange",this\.onVolumeChange\)/ },
    { what: 'the playback reports carry VolumeLevel and IsMuted of the player', files: MAIN, needle: /PlayState\.VolumeLevel=\w\.getVolume\(\),\w\.PlayState\.IsMuted=\w\.isMuted\(\)/ },

    // Tizen entry of the Settings menu (src/settings.ts)
    { what: 'route mypreferencesmenu is the React page user/settings', files: MAIN, needle: '{path:"mypreferencesmenu",page:"user/settings"}' },
    { what: 'the Settings page element has the id myPreferencesMenuPage', files: 'user-settings.*.js', needle: 'id:"myPreferencesMenuPage"' },
    { what: 'the preferences of the user are the first .verticalSection of the Settings page', files: 'user-settings.*.js', needle: /^(?:(?!className:"[^"]*verticalSection)[\s\S])*className:"verticalSection verticalSection-extrabottompadding",children:\[[^\]]*?className:"lnkUserProfile listItem-border"/ },
    { what: 'the Settings entries are LinkButtons with the class listItem-border', files: 'user-settings.*.js', needle: 'className:"lnkDisplayPreferences listItem-border",style:{display:"block",margin:0,padding:0}' },
    { what: 'a Settings entry: .listItem, a material icon .listItemIcon.listItemIcon-transparent, .listItemBody .listItemBodyText', files: 'user-settings.*.js', needle: /className:"listItem",children:\[\(0,\w+\.jsx\)\("span",\{className:"material-icons listItemIcon listItemIcon-transparent tv","aria-hidden":"true"\}\),\(0,\w+\.jsx\)\("div",\{className:"listItemBody",children:\(0,\w+\.jsx\)\("div",\{className:"listItemBodyText"/ },
    { what: 'a LinkButton is an a.emby-button, show-focus on TV', files: MAIN, needle: /\("emby-button",\w+,\{"show-focus":\w+\.\w+\.tv\}\);return\(0,\w+\.jsx\)\("a"/ },
    { what: 'the Page component dispatches a bubbling viewshow on the page element', files: MAIN, needle: /\{bubbles:!0,cancelable:!1,detail:\{isRestored:!1,options:\{[^}]*\}\}\};[^;]*dispatchEvent\(new CustomEvent\("viewshow",\w+\)\)/ },
    { what: 'the focus manager moves to links (A)', files: MAIN, needle: '"TEXTAREA","SELECT","BUTTON","A"]' },
    { what: 'emby-checkbox markup: .checkboxLabel then .checkboxOutline with the checked and unchecked icons', files: MAIN, needle: '\'<span class="material-icons checkboxIcon checkboxIcon-checked \'' },
    { what: 'the keyboard navigation listens to keydown on the window (bubble phase), the dialog keys are stopped before', files: MAIN, needle: /window\.addEventListener\("keydown",/ },

    // YouTube trailers (src/youtube.ts): the plugin uses the window.YT of the adapter
    { what: 'the YouTube plugin sets window.onYouTubeIframeAPIReady, and calls it itself when YT is already there', files: YOUTUBE, needle: /window\.onYouTubeIframeAPIReady=function\(\)\{[^]*?window\.YT\W{0,3}window\.onYouTubeIframeAPIReady\(\)/ },
    { what: 'the YouTube plugin loads the script of YouTube only without a window.YT', files: YOUTUBE, needle: /window\.YT\)window\.onYouTubeIframeAPIReady\(\);else\{[^]{0,120}?"https:\/\/www\.youtube\.com\/iframe_api"/ },
    { what: 'the YouTube plugin creates new YT.Player("player") with a video id and the onReady, onStateChange and onError events', files: YOUTUBE, needle: /new YT\.Player\("player",\{[^]{0,200}?videoId:[^]{0,200}?events:\{onReady:[^]{0,300}?onStateChange:[^]{0,400}?onError:/ },
    { what: 'its onReady plays the video of the target of the event (the bridge)', files: YOUTUBE, needle: /\.target\.playVideo\(\)/ },
    { what: 'its onError knows 2, 5, 100, 101 and 150 only, any other code is ErrorDefault', files: YOUTUBE, needle: /\{2:"YoutubeBadRequest",5:"YoutubePlaybackError",100:"YoutubeNotFound",101:"YoutubeDenied",150:"YoutubeDenied"\}[^]*?\[\w+\.data\]\|\|"ErrorDefault"/ },
    { what: 'its onStateChange compares the data with YT.PlayerState PLAYING, ENDED and PAUSED', files: YOUTUBE, needle: /YT\.PlayerState\.PLAYING[^]{0,100}?YT\.PlayerState\.ENDED[^]{0,100}?YT\.PlayerState\.PAUSED/ },
    { what: 'paused() is getPlayerState() 2', files: YOUTUBE, needle: /2===\w\.getPlayerState\(\)/ },
    { what: 'currentTime(ms) seeks to seconds', files: YOUTUBE, needle: /\.seekTo\(\w\/1e3,!0\)/ },
    ...YOUTUBE_PLAYER_METHODS.map((name) => ({ what: 'the YouTube plugin calls ' + name + ' of its player', files: YOUTUBE, needle: '.' + name + '(' })),

    // Known jellyfin-web limit: no audio track switch on Tizen 8+, so any audio but the first is remuxed
    { what: 'secondary audio limit (IsSecondaryAudio): check the audio support on Tizen 8+ when it goes', files: MAIN, needle: 'IsSecondaryAudio' }
];

/** Version of jellyfin-web in the main bundle, as it gives it to getDeviceProfile */
