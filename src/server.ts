// The requests to the Jellyfin server, through the client of jellyfin-web (window.ApiClient)

const normalizeId = (id: string): string => id.replaceAll('-', '').toLowerCase();

// The id of an item: a version of a movie is one, the media source of a live stream is not
const ITEM_ID = /^[\da-f]{32}$/;

// A request without an answer (a connection dead since a standby) fails after this: jellyfin-apiclient
// has no limit of its own. Every request of the adapter goes through answerInTime
const REQUEST_TIMEOUT = 10000;

function answerInTime<T>(request: Promise<T>, ms = REQUEST_TIMEOUT): Promise<T> {
    return new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('No answer of the server in ' + ms + ' ms')), ms);
        void request.then(resolve, reject).finally(() => clearTimeout(timer));
    });
}

// The session of this TV on the server: undefined when the server has none (yet)
async function getOwnSession(api: JellyfinApiClient, ms?: number): Promise<JellyfinSession | undefined> {
    const [session] = await answerInTime(api.getSessions({ deviceId: api.deviceId() }), ms);
    return session;
}

// A PlayNow command of the server to this TV, as from a phone
function playOnSession(api: JellyfinApiClient, session: JellyfinSession, query: Record<string, string | number>): Promise<unknown> {
    return answerInTime(api.ajax({ type: 'POST', url: api.getUrl(`Sessions/${session.Id}/Playing`, { playCommand: 'PlayNow', ...query }) }));
}
