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
