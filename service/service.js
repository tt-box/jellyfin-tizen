// Player page of the YouTube trailers of the Tizen app (src/youtube.ts): a web service of the
// package (the <tizen:service> of config.xml), started by the app with tizen.application.launch.
//
// YouTube refuses its embedded player in a page without an http(s) origin (the file:// page of the
// app: error 153). This page, served on the loopback, has one: the app shows it in an iframe, gives
// it a MessagePort with its first message (to this origin only) and drives it through that port.
//
// Plain ES5 for the Node.js of the Tizen web service runtime. It listens on 127.0.0.1 only, serves
// GET /player.html and nothing else (404), keeps no logs, sends no request of its own.
'use strict';

var http = require('http');
var crypto = require('crypto');

// The origin of the page: YOUTUBE_ORIGIN of src/youtube.ts
var HOST = '127.0.0.1';
var PORT = 8128;
var PATH = '/player.html';

// The script of the page, run in the browser of the TV (Chromium): it waits for the init of the
// app (from its parent frame, with one port and a video id), answers hello, loads the iframe API
// of YouTube (unavailable after API_TIMEOUT) and sends the events and the status of its player.
function pageScript() {
    var API = 'https://www.youtube.com/iframe_api';
    var API_TIMEOUT = 10000;
    var STATUS_INTERVAL = 500;
    var VIDEO_ID = /^[\w-]{11}$/;
    // The commands of the app: the methods of the player, with a number or nothing
    var COMMANDS = { playVideo: false, pauseVideo: false, stopVideo: false, mute: false, unMute: false, seekTo: true, setVolume: true };
    var port = null;
    var player = null;
    var ready = false;
    var apiTimer = 0;

    function send(message) {
        port.postMessage(message);
    }

    // A message with the status of the player
    function status(type, data) {
        var message = {
            type: type,
            time: player.getCurrentTime(),
            duration: player.getDuration(),
            state: player.getPlayerState(),
            volume: player.getVolume(),
            muted: player.isMuted()
        };
        if (data !== undefined) message.data = data;
        send(message);
    }

    function unavailable() {
        clearTimeout(apiTimer);
        if (!ready) send({ type: 'unavailable' });
    }

    function onCommand(event) {
        var message = event.data;
        if (!ready || !message || !Object.prototype.hasOwnProperty.call(COMMANDS, message.command)) return;
        if (!COMMANDS[message.command]) {
            player[message.command]();
        } else if (typeof message.value === 'number' && isFinite(message.value)) {
            if (message.command === 'seekTo') player.seekTo(message.value, true);
            else player.setVolume(message.value);
        }
    }

    function load(videoId) {
        window.onYouTubeIframeAPIReady = function () {
            clearTimeout(apiTimer);
            player = new window.YT.Player('player', {
                width: '100%',
                height: '100%',
                videoId: videoId,
                // The ones of jellyfin-web, with the origin of this page
                playerVars: { controls: 0, enablejsapi: 1, modestbranding: 1, rel: 0, fs: 0, playsinline: 1, origin: window.location.origin },
                events: {
                    onReady: function () {
                        ready = true;
                        status('ready');
                        setInterval(function () { status('status'); }, STATUS_INTERVAL);
                    },
                    onStateChange: function (event) { status('state', event.data); },
                    onError: function (event) { send({ type: 'error', data: event.data }); }
                }
            });
        };
        var script = document.createElement('script');
        script.src = API;
        script.onerror = unavailable;
        apiTimer = setTimeout(unavailable, API_TIMEOUT);
        document.head.appendChild(script);
    }

    window.addEventListener('message', function (event) {
        var message = event.data;
        // Once, from the app that shows the page only
        if (port || event.source !== window.parent || !event.ports || event.ports.length !== 1) return;
        if (!message || message.type !== 'init' || typeof message.videoId !== 'string' || !VIDEO_ID.test(message.videoId)) return;
        port = event.ports[0];
        port.onmessage = onCommand;
        send({ type: 'hello' });
        load(message.videoId);
    });
}

// The page, its inline script and style allowed by their nonce
function page(nonce) {
    return '<!DOCTYPE html>\n<html><head><meta charset="utf-8"><title>YouTube</title>'
        + '<style nonce="' + nonce + '">html,body{margin:0;height:100%;overflow:hidden;background:#000}#player{width:100%;height:100%}</style>'
        + '</head><body><div id="player"></div>'
        + '<script nonce="' + nonce + '">(' + pageScript.toString() + ')();</script>'
        + '</body></html>\n';
}

// The iframe API: its scripts from www.youtube.com (s.ytimg.com for older ones), its player in a
// frame of www.youtube.com; nothing else
function policy(nonce) {
    return "default-src 'none'; script-src 'nonce-" + nonce + "' https://www.youtube.com https://s.ytimg.com; "
        + "style-src 'nonce-" + nonce + "'; frame-src https://www.youtube.com https://www.youtube-nocookie.com; "
        + "base-uri 'none'; form-action 'none'";
}

function handle(request, response) {
    // The host checked too: a page of another site resolved to 127.0.0.1 gets nothing (DNS rebinding)
    if (request.method !== 'GET' || request.url !== PATH || request.headers.host !== HOST + ':' + PORT) {
        response.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
        response.end('Not found\n');
        return;
    }
    start();
    var nonce = crypto.randomBytes(16).toString('base64');
    response.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-store',
        'Content-Security-Policy': policy(nonce),
        // YouTube gets the origin of the page as its Referer
        'Referrer-Policy': 'strict-origin-when-cross-origin',
        'X-Content-Type-Options': 'nosniff'
    });
    response.end(page(nonce));
}

var server = null;
var idleTimer = null;

// Without a request for this long, the service ends (the page needs it only to load): the app launches
// it again at the next trailer
var IDLE_TIMEOUT = 300000;

function idle() {
    stop();
    try {
        tizen.application.getCurrentApplication().exit();
    } catch (error) {
        // The process stays, without its server: a launch opens it again
        console.error('YouTube player service: ' + error.message);
    }
}

function start() {
    clearTimeout(idleTimer);
    idleTimer = setTimeout(idle, IDLE_TIMEOUT);
    if (server) return;
    server = http.createServer(handle);
    server.on('error', function (error) {
        // The port taken: the page does not answer, the app says that the trailer cannot start
        console.error('YouTube player service: ' + error.message);
        server = null;
    });
    server.listen(PORT, HOST);
}

function stop() {
    clearTimeout(idleTimer);
    if (!server) return;
    server.close();
    server = null;
}

// The callbacks of a Tizen web service: started at once too, a later launch finds it running
module.exports.onStart = start;
module.exports.onRequest = start;
module.exports.onStop = stop;
module.exports.onExit = stop;
// For the tests (test/service.test.ts)
module.exports.handle = handle;
start();
