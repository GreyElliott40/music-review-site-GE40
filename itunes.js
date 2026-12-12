/* ============================================================
   itunes.js — how Apple Music capitalizes an album's title and songs.
   MusicBrainz writes many titles in plain sentence case ("Un verano sin ti",
   "Me porto bonito") and doesn't keep the artist's own styling. Apple's free
   iTunes Search API (no key, browsers may call it) usually has the official
   capitals. The album page (album.js) asks Apple once per album and uses
   Apple's capital letters, but ONLY when Apple's title is the same text
   apart from capitals. Anything else keeps fixCapitalization() (musicbrainz.js).

   Docs: https://performance-partners.apple.com/search-api
   Apple allows roughly 20 requests a minute per visitor. One album needs 3,
   so answers are remembered for the rest of the visit (sessionStorage), and
   any failure just means the usual capitalization is shown.
   ============================================================ */

const ITUNES_URL = "https://itunes.apple.com/";
const ITUNES_TIMEOUT_MS = 4000;   // give up on Apple after 4 seconds in total
const APOSTROPHES = "'’‘`";       // these count as the same character

// "Bad Bunny & J Balvin" → "badbunnyandjbalvin": lowercase, no accents, no
// spaces or punctuation. Only used to FIND the right artist and album.
function looseKey(text) {
  return text.toLowerCase()
    .normalize("NFD").replace(/\p{M}/gu, "")   // accents off
    .replace(/&/g, "and")
    .replace(/[^\p{L}\p{N}]/gu, "");           // keep letters and digits only
}

// Apple adds edition notes to names: "Abbey Road (2019 Mix)", "Hey Ya! - Single",
// "Song (feat. Someone)". This removes " - Single" / " - EP" and any (...) or
// [...] at the end, leaving the title itself.
function appleBaseTitle(name) {
  let title = name.replace(/\s+-\s+(Single|EP)$/i, "");
  let shorter = title.replace(/\s*[(\[][^()\[\]]*[)\]]$/, "");
  while (shorter !== title) {         // repeat for "Title (Deluxe) [Remastered]"
    title = shorter;
    shorter = title.replace(/\s*[(\[][^()\[\]]*[)\]]$/, "");
  }
  return title.trim();
}

// Copies the capital letters of `styled` onto `original`, but only if the two
// are the same text apart from capitals (and apostrophe style). Otherwise null.
// So this can never change a title's spelling, accents or punctuation.
// Array.from splits text into characters properly (emoji and accented letters
// count as one character each).
function transferCapitals(original, styled) {
  const from = Array.from(original);
  const to = Array.from(styled);
  if (from.length !== to.length) {
    return null;
  }
  let result = "";
  for (let i = 0; i < from.length; i++) {
    if (from[i].toLowerCase() === to[i].toLowerCase()) {
      result += to[i];                  // same letter: take Apple's capital or small
    } else if (APOSTROPHES.includes(from[i]) && APOSTROPHES.includes(to[i])) {
      result += from[i];                // keep MusicBrainz's apostrophe
    } else {
      return null;                      // different text: don't touch it
    }
  }
  return result;
}

// The best Apple capitalization for one title, from a list of Apple's names,
// or null if none of them is the same text. Tries each full name first
// ("Exit Music (For a Film)"), then without Apple's edition notes.
function appleCapitalsFor(original, appleNames) {
  for (const name of appleNames) {
    const exact = transferCapitals(original, name);
    if (exact) return exact;
  }
  for (const name of appleNames) {
    const base = transferCapitals(original, appleBaseTitle(name));
    if (base) return base;
  }
  return null;
}

// One request to Apple, with the shared time limit. Throws if it fails.
async function askApple(path, params, signal) {
  const response = await fetch(ITUNES_URL + path + "?" + new URLSearchParams(params), { signal: signal });
  if (!response.ok) {
    throw new Error("Apple answered " + response.status);
  }
  const data = await response.json();
  return data.results || [];
}

// Asks Apple how it writes this album's title and songs. Three requests:
//   1. find the artist ("search", entity=musicArtist),
//   2. list that artist's albums and pick the one with the same title
//      (Apple's normal search ranks cover versions above the real album),
//   3. list that album's songs.
// Returns { albumTitle, songTitles } (Apple's names, edition notes removed from
// the album title) or null if Apple doesn't have it or didn't answer in time.
// Never throws. Remembered for the rest of the visit, so going back to an album
// costs no requests.
async function fetchAppleTitles(albumId, artistName, albumTitle) {
  const cacheKey = "flipside-apple-" + albumId;
  try {
    const saved = sessionStorage.getItem(cacheKey);
    if (saved) {
      return JSON.parse(saved).found || null;
    }
  } catch (error) {
    // sessionStorage can be blocked (private mode): just ask Apple
  }

  const controller = new AbortController();
  const timer = setTimeout(function () { controller.abort(); }, ITUNES_TIMEOUT_MS);
  let found = null;
  let finished = false;  // only remember answers, not timeouts or errors
  try {
    // 1. The artist. Keep every Apple artist whose name matches (two artists can
    //    share a name; the albums in step 2 tell them apart).
    const artists = await askApple("search", { term: artistName.replace(/‐/g, "-"), entity: "musicArtist", limit: "5" }, controller.signal);
    const artistIds = artists
      .filter(function (artist) { return looseKey(artist.artistName || "") === looseKey(artistName); })
      .map(function (artist) { return artist.artistId; });

    if (artistIds.length > 0) {
      // 2. Their albums, keeping those with the same title (ignoring capitals,
      //    accents, punctuation and edition notes).
      const results = await askApple("lookup", { id: artistIds.join(","), entity: "album", limit: "200" }, controller.signal);
      const albums = results.filter(function (item) {
        return item.wrapperType === "collection" && looseKey(appleBaseTitle(item.collectionName)) === looseKey(albumTitle);
      });
      // Best first: same text apart from capitals, then the plain edition
      // (no "(Deluxe)" notes), then the one with the most songs.
      albums.sort(function (a, b) {
        const aExact = transferCapitals(albumTitle, appleBaseTitle(a.collectionName)) ? 0 : 1;
        const bExact = transferCapitals(albumTitle, appleBaseTitle(b.collectionName)) ? 0 : 1;
        const aPlain = a.collectionName === appleBaseTitle(a.collectionName) ? 0 : 1;
        const bPlain = b.collectionName === appleBaseTitle(b.collectionName) ? 0 : 1;
        return (aExact - bExact) || (aPlain - bPlain) || ((b.trackCount || 0) - (a.trackCount || 0));
      });

      if (albums.length > 0) {
        // 3. That album's songs.
        const songs = await askApple("lookup", { id: albums[0].collectionId, entity: "song", limit: "200" }, controller.signal);
        found = {
          albumTitle: appleBaseTitle(albums[0].collectionName),
          songTitles: songs.filter(function (item) { return item.wrapperType === "track"; })
                           .map(function (song) { return song.trackName; }),
        };
      }
    }
    finished = true;
  } catch (error) {
    console.warn("Apple capitalization not available:", error.name === "AbortError" ? "timed out" : error);
  } finally {
    clearTimeout(timer);
  }

  if (finished) {
    try {
      sessionStorage.setItem(cacheKey, JSON.stringify({ found: found }));
    } catch (error) {
      // can't remember it: fine, the next visit asks again
    }
  }
  return found;
}
