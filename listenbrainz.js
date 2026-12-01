/* ============================================================
   listenbrainz.js — how many people listen to an album.
   ListenBrainz (a MetaBrainz project, like MusicBrainz) counts what its users
   play, keyed by the same MusicBrainz ids we already use. Free, no key.
   Used by the search page (script.js) to put popular albums first; any page
   can use it. Load it before the page's own script.
   ============================================================ */

// POST a list of release-group ids, get back listen counts for each.
// Docs: https://listenbrainz.readthedocs.io/en/latest/users/api/popularity.html
// It accepts up to 1,000 ids per request and allows any website to call it (CORS).
const LISTENBRAINZ_POPULARITY_URL = "https://api.listenbrainz.org/1/popularity/release-group";

// Popularity is a nice extra, never worth a long wait: give up after 5 seconds.
const LISTENBRAINZ_TIMEOUT_MS = 5000;

// Returns { "<release-group id>": number of listeners, ... } for the albums
// ListenBrainz knows (albums it has no data for are left out), or null if the
// request failed or took too long. Never throws, so callers can simply check
// for null and carry on without popularity.
//
// Why listeners (total_user_count) and not listens (total_listen_count)?
// One person playing an album 5,000 times adds 5,000 listens but only 1 listener.
async function fetchAlbumListeners(releaseGroupIds) {
  if (releaseGroupIds.length === 0) {
    return {};
  }

  // AbortController lets us cancel a fetch: after 5 seconds, controller.abort()
  // makes the fetch (or the .json() reading its answer) fail with an AbortError.
  // One controller for both tries, so the whole thing never takes more than 5 s.
  const controller = new AbortController();
  const timer = setTimeout(function () { controller.abort(); }, LISTENBRAINZ_TIMEOUT_MS);

  try {
    try {
      return await askListenBrainz(releaseGroupIds, controller.signal);
    } catch (error) {
      if (error.name === "AbortError") {
        throw error; // out of time: don't try again
      }
      // One more try: a dropped connection or a "busy" answer is often fine a moment later.
      return await askListenBrainz(releaseGroupIds, controller.signal);
    }
  } catch (error) {
    console.warn("Popularity data not available:", error.name === "AbortError" ? "timed out" : error);
    return null;
  } finally {
    clearTimeout(timer); // "finally" runs whether it worked or not
  }
}

// One request to ListenBrainz. Throws if it fails; fetchAlbumListeners() handles that.
async function askListenBrainz(releaseGroupIds, signal) {
  const response = await fetch(LISTENBRAINZ_POPULARITY_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ release_group_mbids: releaseGroupIds }),
    signal: signal,
  });
  if (!response.ok) {
    throw new Error("ListenBrainz answered " + response.status);
  }
  // The answer is a list in the same order as our ids, e.g.
  // [{ release_group_mbid: "...", total_listen_count: 1781830, total_user_count: 25280 }, ...]
  // Counts are null for albums with no data.
  const rows = await response.json();
  const listeners = {};
  for (const row of rows) {
    if (typeof row.total_user_count === "number") {
      listeners[row.release_group_mbid] = row.total_user_count;
    }
  }
  return listeners;
}
