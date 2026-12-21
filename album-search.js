/* ============================================================
   album-search.js — finding albums by what someone typed. Shared by the
   search page (script.js) and the favorites picker on profiles (profile.js).
   Load it after musicbrainz.js (fetchFromMusicBrainz, getArtistName) and
   listenbrainz.js (fetchAlbumListeners).
     buildQuery(text, matchEveryWord)  the MusicBrainz search query
     searchAlbums(text, matchEveryWord) up to 100 albums from MusicBrainz (1 request)
     rankResults(albums, text, howMany) the best howMany, by match + popularity
   ============================================================ */


/* ---------- 1. Build the search query ----------
   MusicBrainz uses a special search language. By default it only searches
   album TITLES, so typing "radiohead" would find albums named "Radiohead".
   These functions build a query that matches the title OR the artist,
   forgives small typos, and keeps only studio albums
   (no singles, live albums or compilations).
   Capital letters and accents don't matter: MusicBrainz already
   treats "DeBÍ" and "debi" as the same word. */

// Characters like  ( ) : " ~ / *  are commands in the search language.
// To search for them as plain text, each one needs a backslash in front.
// "$&" in the replacement means "the character that was matched".
function escapeWord(word) {
  return word.replace(/[+\-&|!(){}\[\]^"~*?:\\\/]/g, "\\$&");
}

// Builds the query for ONE word: it can be in the title or the artist name.
function buildWordPart(word) {
  const safeWord = escapeWord(word);

  // ^2 is a "boost": the exactly spelled word counts double when ranking results.
  let part = `releasegroup:${safeWord}^2 OR artist:${safeWord}^2`;

  // TYPO TOLERANCE: "word~" means "this word, or one up to 2 letters different".
  // So "kendrik~" finds "kendrick" and "buterfly~" finds "butterfly".
  // We skip it for short words: for "ok" or "mas", 2 letters off matches almost anything.
  if (word.length >= 4) {
    part += ` OR releasegroup:${safeWord}~ OR artist:${safeWord}~`;
  }

  return "(" + part + ")";
}

// Builds the full query. There are two modes:
//   matchEveryWord = true  → STRICT: every word must match (allowing small typos).
//   matchEveryWord = false → LOOSE: albums matching SOME of the words count too.
//                            We only use this if the strict search finds nothing.
function buildQuery(text, matchEveryWord) {
  // Lowercase everything. Otherwise typing "AND", "OR" or "NOT" in capitals
  // would be read as a command instead of a word.
  const lowerText = text.toLowerCase();

  // One query part per word, glued together with AND (strict) or OR (loose).
  // "ok computer" in strict mode becomes roughly:
  //   (releasegroup:ok OR artist:ok) AND (releasegroup:computer~ OR artist:computer~ ...)
  const words = lowerText.split(/\s+/); // split on spaces
  const wordParts = [];
  for (const word of words) {
    wordParts.push(buildWordPart(word));
  }
  const glue = matchEveryWord ? " AND " : " OR ";
  // ↑ This is a "ternary": condition ? valueIfTrue : valueIfFalse. A one-line if/else.
  const wordsQuery = wordParts.join(glue);

  // Only studio albums: no singles, EPs, live albums, compilations, etc.
  const albumsOnly = " AND primarytype:album AND NOT secondarytype:*";

  if (!matchEveryWord) {
    return "(" + wordsQuery + ")" + albumsOnly;
  }

  // Strict mode also checks the whole phrase in quotes, with a big boost (^3, ^2).
  // That puts Radiohead's albums near the top when you search "radiohead",
  // and keeps "AC/DC" from being split into "AC" and "DC".
  // Inside quotes, only backslashes and quote marks need a backslash in front.
  const safePhrase = lowerText.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
  return `(artist:"${safePhrase}"^3 OR releasegroup:"${safePhrase}"^2 OR (${wordsQuery}))` + albumsOnly;
}


/* ---------- 2. Ask MusicBrainz for albums ---------- */
async function searchAlbums(text, matchEveryWord) {
  // "release-group/" is the search for release groups (= albums). A release group
  // bundles every version of an album (CD, vinyl, deluxe...) so each album shows up once.
  const data = await fetchFromMusicBrainz("release-group/", {
    query: buildQuery(text, matchEveryWord),
    // Up to 100 candidates (still one request). rankResults() below re-orders
    // them by match + popularity and keeps the best few.
    limit: "100",
  });
  return data["release-groups"]; // the list (array) of albums
}


/* ---------- 3. Rank the results: how well they match + how popular they are ----------
   MusicBrainz ranks by text match only, so for "dude ranch" a little-known
   cover album can come before blink-182's Dude Ranch: the titles match equally.
   The fix: ask ListenBrainz how many people listen to each album, and rank by
     1. how many of the words you typed the album has (title or artist). More words
        always wins, so a famous album that's a weaker match can't jump ahead.
     2. then: match score + POPULARITY_WEIGHT × log10(listeners + 1)
        "match score" is MusicBrainz's 0–100 score, raised to 100 when the title or
        the artist is exactly what you typed (MusicBrainz scores Nirvana's
        "Nevermind" only 51 for "nevermind": albums BY a band called Nevermind
        score higher because of the artist boost in buildQuery()).
        log10 squeezes big numbers: 10 listeners → +15, 1,000 → +45,
        100,000 → +75. So popularity decides between similar matches but can't
        bury a much better one.
   Albums ListenBrainz has no data for get +0: they keep their match order and
   land just below equally matching albums that have data. */

const POPULARITY_WEIGHT = 15;

// Splits text into simple lowercase words for comparing what you typed with titles:
// accents removed ("DeBÍ" → "debi"), "&" read as "and", apostrophes dropped
// ("What's" → "whats"), and anything that isn't a letter or digit is a gap
// ("blink‐182" → "blink", "182").
// \p{M} = accent marks, \p{L} = any letter (any alphabet), \p{N} = any digit.
// The "u" flag is needed for these \p{...} patterns.
function searchWords(text) {
  return text.toLowerCase()
    .normalize("NFD")               // "í" becomes "i" + a separate accent mark...
    .replace(/\p{M}/gu, "")         // ...and this deletes the accent marks
    .replace(/&/g, " and ")
    .replace(/['’‘`]/g, "")
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);               // drop empty strings left by leading/trailing gaps
}

// Re-orders the albums (best first) and returns the best howMany (24 on the
// search page, fewer in the favorites picker). If popularity data isn't
// available, returns MusicBrainz's own order (the search worked before
// popularity existed, so it still does without it).
async function rankResults(albums, text, howMany) {
  const listeners = await fetchAlbumListeners(albums.map(function (album) { return album.id; })); // listenbrainz.js
  if (listeners === null) {
    return albums.slice(0, howMany);
  }

  // try/catch: popularity is an extra. If anything here goes wrong,
  // show the plain MusicBrainz order instead of breaking the search.
  try {
    const typedWords = searchWords(text);
    const typedPhrase = typedWords.join(" ");

    const scored = albums.map(function (album, index) {
      const titleWords = searchWords(album.title);
      const artistWords = searchWords(getArtistName(album));
      const albumWords = titleWords.concat(artistWords);

      // 1. How many typed words the album has. startsWith, so a half-typed
      //    "radioh" still counts for "radiohead".
      const wordsFound = typedWords.filter(function (typed) {
        return albumWords.some(function (word) { return word.startsWith(typed); });
      }).length;

      // 2. Match score (100 for an exact title or artist) + popularity.
      const isExact = titleWords.join(" ") === typedPhrase || artistWords.join(" ") === typedPhrase;
      const match = isExact ? 100 : (album.score || 0);
      const popularity = POPULARITY_WEIGHT * Math.log10((listeners[album.id] || 0) + 1);

      return { album: album, index: index, wordsFound: wordsFound, total: match + popularity };
    });

    // sort() compares two items at a time: a negative number puts a first.
    // "||" moves on to the next rule only when the one before is a tie (0).
    scored.sort(function (a, b) {
      return (b.wordsFound - a.wordsFound)  // more typed words found first
        || (b.total - a.total)              // then higher match + popularity
        || (a.index - b.index);             // then MusicBrainz's order
    });
    return scored.slice(0, howMany).map(function (item) { return item.album; });
  } catch (error) {
    console.warn("Ranking by popularity failed:", error);
    return albums.slice(0, howMany);
  }
}
