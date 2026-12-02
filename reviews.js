/* ============================================================
   reviews.js — loading, saving and deleting reviews.
   Signed in: everything goes to the Supabase "reviews" table (one row per user
   + album; see supabase/schema.sql). Signed out: nothing is saved (you have to
   log in to rate).
   Reviews saved in this browser before accounts existed stay in localStorage
   ("spin-reviews") as a backup. This file only READS them, to offer adding them
   to your account; it never changes or deletes them.

   Load order on a page: supabase.js → auth.js → reviews.js → the page's script.
   The functions that talk to the database are "async": call them with await.
   ============================================================ */


/* ---------- 1. A review, as the pages see it ----------
   Pages always work with this shape (the same as the old localStorage one):
     {
       albumId:  "9162580e-...",   // MusicBrainz release-group id
       title:    "Abbey Road",     // as MusicBrainz has it (run fixCapitalization() when showing it)
       artist:   "The Beatles",
       year:     "1969",           // "" if unknown
       coverUrl: "https://coverartarchive.org/release-group/9162580e-.../front-250",
       rating:   4.5,              // 0.5 to 5 in steps of 0.5, or 0 for "no rating"
       liked:    true,             // the heart
       text:     "Side two...",    // the written review ("" if none)
       savedAt:  "2026-11-14T18:22:05.123Z"   // when it was last saved
     }
   Like Letterboxd, any ONE of rating, heart or text is enough for a review.
   The database stores "no rating" as null and an unknown year as null; the two
   functions below translate between the shapes. */

// "spin" is the site's old name; the key is kept on purpose so reviews saved before the rename still load.
const REVIEWS_KEY = "spin-reviews";   // where the old, browser-only reviews live
const REVIEW_MAX_LENGTH = 1000;       // character limit for the written review (same as the database)

// The columns we read from the reviews table.
const REVIEW_COLUMNS = "album_id, title, artist, year, cover_url, rating, liked, text, created_at, updated_at";

// Database row → review for the page.
function rowToReview(row) {
  return {
    albumId: row.album_id,
    title: row.title,
    artist: row.artist,
    year: row.year || "",
    coverUrl: row.cover_url || "",
    rating: row.rating === null ? 0 : Number(row.rating),
    liked: row.liked,
    text: row.text || "",
    savedAt: row.updated_at,
  };
}

// Review from the page → database row for the signed-in user.
function reviewToRow(review) {
  return {
    user_id: currentUser.id,               // auth.js
    album_id: review.albumId,
    title: review.title,
    artist: review.artist,
    year: review.year || null,
    cover_url: review.coverUrl || null,
    rating: review.rating > 0 ? review.rating : null,
    liked: Boolean(review.liked),
    text: review.text || "",
  };
}


/* ---------- 2. Errors ----------
   When a function below fails, it returns null (or false) and puts a sentence
   for the page in lastReviewsError, e.g. "Your log-in has expired...". */
let lastReviewsError = "";

function describeDatabaseError(error, status) {
  if (isNetworkError(error, status)) { // auth.js
    return "Can't reach the database right now. Check your connection and try again. " +
           "(If it keeps happening, the Supabase project may be paused.)";
  }
  if (status === 401 || /jwt/i.test(error.message || "")) {
    return "Your log-in has expired. Please log in again.";
  }
  if (error.code === "42501") {
    return "The database refused this change. Please log in again.";
  }
  if (error.code === "23514" || error.code === "22P02") {
    return "The database didn't accept this review, so it wasn't saved.";
  }
  return error.message || "Something went wrong. Please try again.";
}

function requireSignedIn() {
  if (!supabaseClient || !currentUser) {
    lastReviewsError = "Please log in first.";
    return false;
  }
  return true;
}


/* ---------- 3. Load reviews ----------
   Both return an object keyed by album id: { "9162580e-...": review, ... }
   ({} if there are none), or null if it failed (reason in lastReviewsError).
   Reviews are public, so every query MUST say whose reviews it wants. */

// Anyone's reviews (for profile pages). Works signed out too.
async function loadReviewsForUser(userId, onlyAlbumId) {
  if (!supabaseClient) {
    lastReviewsError = "The Supabase library didn't load. Try reloading the page.";
    return null;
  }
  let query = supabaseClient.from("reviews").select(REVIEW_COLUMNS).eq("user_id", userId);
  if (onlyAlbumId) {
    query = query.eq("album_id", onlyAlbumId);
  }
  const { data, error, status } = await query;
  if (error) {
    console.error("Couldn't load reviews:", error);
    lastReviewsError = describeDatabaseError(error, status);
    return null;
  }
  const reviews = {};
  for (const row of data) {
    reviews[row.album_id] = rowToReview(row);
  }
  return reviews;
}

// The newest entries (reviews, ratings, hearts) by any of these users, newest
// change first, for the Feed page: the usual review fields plus userId and
// author { username, displayName } (embedded, like loadAlbumReviews below).
// Returns an array or null.
async function loadRecentReviewsByUsers(userIds, limit) {
  if (!supabaseClient) {
    lastReviewsError = "The Supabase library didn't load. Try reloading the page.";
    return null;
  }
  if (userIds.length === 0) {
    return [];
  }
  const { data, error, status } = await supabaseClient.from("reviews")
    .select(REVIEW_COLUMNS + ", user_id, profiles(username, display_name)")
    .in("user_id", userIds)
    .order("updated_at", { ascending: false })
    .limit(limit);
  if (error) {
    console.error("Couldn't load recent reviews:", error);
    lastReviewsError = describeDatabaseError(error, status);
    return null;
  }
  return data.map(function (row) {
    const review = rowToReview(row);
    const profile = row.profiles || {};
    review.userId = row.user_id;
    review.author = { username: profile.username || "", displayName: profile.display_name || "" };
    return review;
  });
}

// Everyone's entries for ONE album (anyone may read them), newest change first,
// each with its author, for the album page's review list:
//   [{ userId, username, displayName, rating (0 = none), liked, text, savedAt }]
// or null on failure. One request: "profiles(username, display_name)" tells the
// database to follow each review's user_id to that person's row in profiles and
// send it along (an "embedded" table). username is "" if someone hasn't chosen one.
// At most 1,000 entries (Supabase's limit per request).
async function loadAlbumReviews(albumId) {
  if (!supabaseClient) {
    lastReviewsError = "The Supabase library didn't load. Try reloading the page.";
    return null;
  }
  const { data, error, status } = await supabaseClient.from("reviews")
    .select("user_id, rating, liked, text, updated_at, profiles(username, display_name)")
    .eq("album_id", albumId)
    .order("updated_at", { ascending: false });
  if (error) {
    console.error("Couldn't load the album's reviews:", error);
    lastReviewsError = describeDatabaseError(error, status);
    return null;
  }
  return data.map(function (row) {
    const profile = row.profiles || {}; // {} if the profile couldn't be read
    return {
      userId: row.user_id,
      username: profile.username || "",
      displayName: profile.display_name || "",
      rating: row.rating === null ? 0 : Number(row.rating),
      liked: row.liked,
      text: row.text || "",
      savedAt: row.updated_at,
    };
  });
}

// The signed-in user's own reviews. Pass an album id to load just that album's review.
async function loadAllReviews(onlyAlbumId) {
  if (!requireSignedIn()) {
    return null;
  }
  return loadReviewsForUser(currentUser.id, onlyAlbumId);
}


/* ---------- 4. Save (or update) one review ----------
   "upsert" = insert a new row, or update the existing one for the same
   user + album (that pair is unique in the table). Returns the saved review
   (with the database's savedAt), or null if it failed. */
async function saveReview(review) {
  if (!requireSignedIn()) {
    return null;
  }
  const { data, error, status } = await supabaseClient
    .from("reviews")
    .upsert(reviewToRow(review), { onConflict: "user_id,album_id" })
    .select(REVIEW_COLUMNS)
    .single(); // send back the saved row
  if (error) {
    console.error("Couldn't save review:", error);
    lastReviewsError = describeDatabaseError(error, status);
    return null;
  }
  return rowToReview(data);
}


/* ---------- 5. Delete one review ----------
   Returns true if it worked, false if not. */
async function deleteReview(albumId) {
  if (!requireSignedIn()) {
    return false;
  }
  const { error, status } = await supabaseClient
    .from("reviews")
    .delete()
    .eq("user_id", currentUser.id)
    .eq("album_id", albumId);
  if (error) {
    console.error("Couldn't delete review:", error);
    lastReviewsError = describeDatabaseError(error, status);
    return false;
  }
  return true;
}


/* ---------- 5b. Reviews saved in this browser before accounts ----------
   READ-ONLY. These are kept as a backup forever; nothing here writes to or
   deletes "spin-reviews". */

// Returns the old reviews as an object keyed by album id ({} if none), or null
// if they can't be read (storage blocked or damaged). JSON.parse turns the saved
// text back into an object.
function loadLocalReviews() {
  try {
    const savedText = localStorage.getItem(REVIEWS_KEY);
    if (savedText === null) {
      return {};
    }
    const reviews = JSON.parse(savedText);
    if (typeof reviews !== "object" || reviews === null || Array.isArray(reviews)) {
      throw new Error("Saved reviews aren't in the expected format");
    }
    return reviews;
  } catch (error) {
    console.error("Couldn't read the reviews saved in this browser:", error);
    return null;
  }
}

// Would the database accept this old review? (Same rules as supabase/schema.sql.)
function isImportable(review) {
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  return Boolean(review) && typeof review === "object" &&
    uuid.test(review.albumId || "") &&
    typeof review.title === "string" && review.title.length >= 1 && review.title.length <= 500 &&
    typeof review.artist === "string" && review.artist.length >= 1 && review.artist.length <= 500 &&
    (!review.year || /^[0-9]{4}$/.test(review.year)) &&
    (!review.coverUrl || review.coverUrl.startsWith("https://coverartarchive.org/")) &&
    typeof review.rating === "number" && review.rating >= 0 && review.rating <= 5 && review.rating * 2 === Math.floor(review.rating * 2) &&
    (typeof review.text === "string" ? review.text.length <= REVIEW_MAX_LENGTH : review.text === undefined) &&
    (review.rating > 0 || review.liked === true || Boolean(review.text));
}

// Works out what adding the old reviews would do, compared with what's already
// in the account: new albums are added; if an album is in both, the version
// saved more recently wins. Returns { add: [...], update: [...], keptAccountVersion, skipped }.
function planImport(localReviews, accountReviews) {
  const plan = { add: [], update: [], keptAccountVersion: 0, skipped: 0 };
  for (const review of Object.values(localReviews || {})) {
    if (!isImportable(review)) {
      plan.skipped += 1;
      continue;
    }
    const existing = accountReviews[review.albumId];
    if (!existing) {
      plan.add.push(review);
    } else if (String(review.savedAt || "") > String(existing.savedAt || "")) {
      plan.update.push(review);
    } else {
      plan.keptAccountVersion += 1;
    }
  }
  return plan;
}

// Copies the old reviews into the account (the browser copy stays as it is).
// Returns { added, updated, keptAccountVersion, skipped }, or null if it failed.
async function importLocalReviews() {
  if (!requireSignedIn()) {
    return null;
  }
  const local = loadLocalReviews();
  if (local === null) {
    lastReviewsError = "The reviews saved in this browser couldn't be read.";
    return null;
  }
  const account = await loadAllReviews();
  if (account === null) {
    return null;
  }
  const plan = planImport(local, account);

  // New albums keep their original date, so "Recently reviewed" stays in order.
  // (Two separate requests: every row in one request must have the same columns.)
  const steps = [
    plan.add.map(function (review) {
      return { ...reviewToRow(review), created_at: review.savedAt, updated_at: review.savedAt };
    }),
    plan.update.map(reviewToRow),
  ];
  for (const rows of steps) {
    if (rows.length === 0) {
      continue;
    }
    const { error, status } = await supabaseClient.from("reviews").upsert(rows, { onConflict: "user_id,album_id" });
    if (error) {
      console.error("Couldn't add reviews:", error);
      lastReviewsError = describeDatabaseError(error, status);
      return null;
    }
  }
  setImportChoice("done");
  return { added: plan.add.length, updated: plan.update.length, keptAccountVersion: plan.keptAccountVersion, skipped: plan.skipped };
}

// Remembers (per user, in this browser) whether they added or declined the old
// reviews, so the log-in page only asks once. "done", "later", or null.
function getImportChoice() {
  try {
    return currentUser ? localStorage.getItem("flipside-import-" + currentUser.id) : null;
  } catch (error) {
    return null;
  }
}

function setImportChoice(choice) {
  try {
    if (currentUser) {
      localStorage.setItem("flipside-import-" + currentUser.id, choice);
    }
  } catch (error) {
    // Storage blocked: the question may come back next time. Not worth an error.
  }
}


/* ---------- 6. Showing ratings and dates ----------
   Shared by the album page and the My reviews page so both look the same.
   A star is a <span class="star">★</span>. style.css draws it gray, and draws a
   gold ★ on top when it has the class "full" (whole star) or "half" (left half). */

// Colors in a row of 5 star elements for a rating, e.g. 3.5 → 3 full, 1 half, 1 empty.
function paintStars(starElements, rating) {
  starElements.forEach(function (star, index) {
    const starNumber = index + 1; // the first star (index 0) is star 1
    // classList.toggle("full", true) adds the class; with false it removes it.
    star.classList.toggle("full", rating >= starNumber);
    star.classList.toggle("half", rating === starNumber - 0.5);
  });
}

// "3.5 out of 5 stars", or "No rating" for 0. Used for screen readers.
function describeRating(rating) {
  return rating === 0 ? "No rating" : rating + " out of 5 stars";
}

// Builds a small read-only row of stars, e.g. for a review card.
// role="img" + aria-label: screen readers say "3.5 out of 5 stars" once,
// instead of reading out five "★" characters.
function createStarDisplay(rating) {
  const row = document.createElement("span");
  row.className = "star-display";
  row.setAttribute("role", "img");
  row.setAttribute("aria-label", describeRating(rating));

  const stars = [];
  for (let i = 0; i < 5; i++) {
    const star = document.createElement("span");
    star.className = "star";
    star.textContent = "★";
    stars.push(star);
  }
  paintStars(stars, rating);
  row.append(...stars); // "..." spreads the list out: append(star1, star2, star3, ...)
  return row;
}

// "2026-11-14T18:22:05.123Z" → "Nov 14, 2026"
function formatReviewDate(isoText) {
  const date = new Date(isoText); // turn the saved text back into a date
  return date.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

// Shortens long text at a word boundary: "...the best 16 minutes in…"
function shortenText(text, previewLength) {
  let short = text.slice(0, previewLength);
  const lastSpace = short.lastIndexOf(" ");
  if (lastSpace > previewLength - 30) {
    short = short.slice(0, lastSpace); // don't cut a word in half
  }
  return short.trimEnd() + "…";
}

// The review text, with "Read more" / "Show less" if it's longer than
// previewLength characters (150 unless you say otherwise). null if there's no text.
// Used by review cards on profiles and on album pages.
function createReviewText(text, previewLength = 150) {
  if (!text) {
    return null;
  }
  const paragraph = document.createElement("p");
  paragraph.className = "review-card-text";

  if (text.length <= previewLength) {
    paragraph.textContent = text;
    return paragraph;
  }

  const shortText = shortenText(text, previewLength);
  const textPart = document.createElement("span");
  textPart.textContent = shortText;

  const toggle = document.createElement("button");
  toggle.type = "button";
  toggle.className = "read-more";
  toggle.textContent = "Read more";
  toggle.setAttribute("aria-expanded", "false"); // tells screen readers whether it's open

  let expanded = false;
  toggle.addEventListener("click", function () {
    expanded = !expanded;
    textPart.textContent = expanded ? text : shortText;
    toggle.textContent = expanded ? "Show less" : "Read more";
    toggle.setAttribute("aria-expanded", String(expanded));
  });

  paragraph.append(textPart, " ", toggle);
  return paragraph;
}

// Every possible rating: 0.5, 1, 1.5 ... 5.
const RATING_STEPS = [0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5];

// Counts how many of a list of ratings fall on each half star: { 0.5: 0, 1: 2, ... }.
// Ratings of 0 (no rating) aren't counted.
function countRatings(ratings) {
  const counts = {};
  for (const step of RATING_STEPS) {
    counts[step] = 0;
  }
  for (const rating of ratings) {
    const step = Math.round(rating * 2) / 2; // snap to the nearest half, just in case
    if (step in counts) {
      counts[step] += 1;
    }
  }
  return counts;
}

// Fills an <ol class="histogram-bars"> with one bar per half star. The tallest bar is
// the most common rating; the others are sized relative to it.
// noun: what's being counted, e.g. "album" or "rating" (for the hover text).
function fillHistogram(listElement, counts, noun) {
  const biggest = Math.max(...Object.values(counts)); // "..." spreads the numbers out
  listElement.innerHTML = "";
  for (const step of RATING_STEPS) {
    const count = counts[step];
    const bar = document.createElement("li");
    bar.className = "histogram-bar";
    bar.classList.toggle("empty", count === 0);
    bar.style.height = (count === 0 ? 0 : (count / biggest) * 100) + "%";
    // Hover text, plus hidden text for screen readers.
    const label = `${step} stars: ${count} ${count === 1 ? noun : noun + "s"}`;
    bar.title = label;
    const hiddenLabel = document.createElement("span");
    hiddenLabel.className = "visually-hidden";
    hiddenLabel.textContent = label;
    bar.append(hiddenLabel);
    listElement.append(bar);
  }
}

// An interactive half-star rating control, like the album review's stars, for
// song ratings. Same mouse, tap and keyboard behavior:
//   hover previews, click sets, clicking the current rating clears it (0);
//   arrow keys ±0.5, Home clears, End = 5.
// options: { rating, label, onChange(newRating) }.
// Returns { element, setRating(rating) }.
function createStarInput(options) {
  const row = document.createElement("span");
  row.className = "star-input";
  row.tabIndex = 0;
  row.setAttribute("role", "slider");
  row.setAttribute("aria-label", options.label);
  row.setAttribute("aria-valuemin", "0");
  row.setAttribute("aria-valuemax", "5");

  const stars = [];
  for (let i = 0; i < 5; i++) {
    const star = document.createElement("span");
    star.className = "star";
    star.textContent = "★";
    stars.push(star);
  }
  row.append(...stars);

  let current = 0;
  function setRating(rating) {
    current = rating;
    paintStars(stars, rating);
    row.setAttribute("aria-valuenow", rating);
    row.setAttribute("aria-valuetext", describeRating(rating));
  }
  function change(rating) {
    setRating(rating);
    options.onChange(rating);
  }

  // Left half of star 3 → 2.5, right half → 3.
  function ratingFromMouse(star, event) {
    const starNumber = stars.indexOf(star) + 1;
    const box = star.getBoundingClientRect();
    return event.clientX < box.left + box.width / 2 ? starNumber - 0.5 : starNumber;
  }
  for (const star of stars) {
    star.addEventListener("mousemove", function (event) {
      paintStars(stars, ratingFromMouse(star, event)); // preview only
    });
    star.addEventListener("click", function (event) {
      const clicked = ratingFromMouse(star, event);
      change(clicked === current ? 0 : clicked);
    });
  }
  row.addEventListener("mouseleave", function () {
    paintStars(stars, current);
  });
  row.addEventListener("keydown", function (event) {
    let next;
    if (event.key === "ArrowRight" || event.key === "ArrowUp") next = Math.min(5, current + 0.5);
    else if (event.key === "ArrowLeft" || event.key === "ArrowDown") next = Math.max(0, current - 0.5);
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = 5;
    else return; // other keys (Tab...) work as usual
    event.preventDefault();
    if (next !== current) change(next);
  });

  setRating(options.rating || 0);
  return { element: row, setRating: setRating };
}


/* ---------- 7. Everyone's ratings of an album ----------
   Reviews are public, so these work signed out too. */

// For search results: { albumId: { average, ratings, likes, reviews }, ... } for
// the given albums (albums nobody reviewed are missing), or null if it failed.
// Reads the album_ratings view (supabase/schema.sql), which adds reviews up per album.
async function loadAlbumAverages(albumIds) {
  if (!supabaseClient) {
    lastReviewsError = "The Supabase library didn't load.";
    return null;
  }
  if (albumIds.length === 0) {
    return {};
  }
  const { data, error, status } = await supabaseClient
    .from("album_ratings")
    .select("album_id, average, ratings, likes, reviews")
    .in("album_id", albumIds); // in = "any of these ids"
  if (error) {
    console.error("Couldn't load averages:", error);
    lastReviewsError = describeDatabaseError(error, status);
    return null;
  }
  const averages = {};
  for (const row of data) {
    averages[row.album_id] = {
      average: row.average === null ? null : Number(row.average),
      ratings: row.ratings,
      likes: row.likes,
      reviews: row.reviews,
    };
  }
  return averages;
}

// For an album page: { average, ratings, likes, counts } from everyone's reviews of
// one album (counts = per half star, for the histogram), or null if it failed.
async function loadAlbumRatingStats(albumId) {
  if (!supabaseClient) {
    lastReviewsError = "The Supabase library didn't load.";
    return null;
  }
  const { data, error, status } = await supabaseClient
    .from("reviews")
    .select("rating, liked")
    .eq("album_id", albumId);
  if (error) {
    console.error("Couldn't load album ratings:", error);
    lastReviewsError = describeDatabaseError(error, status);
    return null;
  }
  const ratings = data.filter(function (row) { return row.rating !== null; }).map(function (row) { return Number(row.rating); });
  let total = 0;
  for (const rating of ratings) {
    total += rating;
  }
  return {
    average: ratings.length ? total / ratings.length : null,
    ratings: ratings.length,
    likes: data.filter(function (row) { return row.liked; }).length,
    counts: countRatings(ratings),
  };
}


/* ---------- 8. Song ratings (the signed-in user's) ----------
   Table track_ratings: one row per user + song (MusicBrainz "recording" id,
   the same on every edition). No rating = no row. */

// { recordingId: rating, ... } for the given songs (unrated ones are missing),
// or null if it failed.
async function loadMyTrackRatings(recordingIds) {
  if (!requireSignedIn()) {
    return null;
  }
  if (recordingIds.length === 0) {
    return {};
  }
  const { data, error, status } = await supabaseClient
    .from("track_ratings")
    .select("recording_id, rating")
    .eq("user_id", currentUser.id)
    .in("recording_id", recordingIds);
  if (error) {
    console.error("Couldn't load song ratings:", error);
    lastReviewsError = describeDatabaseError(error, status);
    return null;
  }
  const ratings = {};
  for (const row of data) {
    ratings[row.recording_id] = Number(row.rating);
  }
  return ratings;
}

// Saves (or changes) a song rating: { albumId, recordingId, trackTitle, rating }.
// A rating of 0 deletes it instead. Returns true if it worked.
async function saveTrackRating(track) {
  if (!requireSignedIn()) {
    return false;
  }
  let result;
  if (track.rating > 0) {
    result = await supabaseClient.from("track_ratings").upsert({
      user_id: currentUser.id,
      recording_id: track.recordingId,
      album_id: track.albumId,
      track_title: track.trackTitle,
      rating: track.rating,
    }, { onConflict: "user_id,recording_id" });
  } else {
    result = await supabaseClient.from("track_ratings").delete()
      .eq("user_id", currentUser.id)
      .eq("recording_id", track.recordingId);
  }
  if (result.error) {
    console.error("Couldn't save song rating:", result.error);
    lastReviewsError = describeDatabaseError(result.error, result.status);
    return false;
  }
  return true;
}
