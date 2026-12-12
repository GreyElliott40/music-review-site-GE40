/* ============================================================
   album.js — the album page (album.html).
   Reads the album id from the address, asks MusicBrainz for the album
   and its tracklist, builds the page, and runs the "Your review" box.
   Shared helpers (fetchFromMusicBrainz, getArtistName, getYear,
   createCoverImage) live in musicbrainz.js, and saveReview / loadAllReviews /
   deleteReview live in reviews.js. Both load before this file.
   ============================================================ */


/* ---------- 1. Find the parts of the page we need ---------- */
const albumHeaderArea = document.getElementById("album-header-area");
const tracklistArea = document.getElementById("tracklist-area");
const statusMessage = document.getElementById("status-message");
const backLink = document.getElementById("back-link");

function showMessage(text) {
  statusMessage.textContent = text;
}


/* ---------- 2. Read the address ----------
   For the address  album.html?id=abc123&q=radiohead
   window.location.search is "?id=abc123&q=radiohead", and
   URLSearchParams lets us pull out each value by name. */
const addressParams = new URLSearchParams(window.location.search);
const albumId = addressParams.get("id");     // "abc123"
const searchText = addressParams.get("q");   // "radiohead" (or null if it's missing)

// If we know what you searched, "Back to search" brings those results back.
if (searchText) {
  backLink.href = "index.html?" + new URLSearchParams({ q: searchText });
}


/* ---------- 3. Pick which edition to get the tracklist from ----------
   One album (a "release group") has many editions ("releases"): the original
   vinyl, CD reissues, deluxe versions... Their tracklists can differ.
   We pick the EARLIEST OFFICIAL edition, which is usually the original album. */
function pickOriginalRelease(releases) {
  // Keep only official releases (no bootlegs). If there are none, use them all.
  let candidates = [];
  for (const release of releases) {
    if (release.status === "Official") {
      candidates.push(release);
    }
  }
  if (candidates.length === 0) {
    candidates = releases;
  }

  // Find the earliest date. Dates are text like "1969-09-26", and comparing
  // text with < works for dates in this format: "1969-09-26" < "1987-01-01".
  // A release with no date counts as "9999", so it only wins if nothing else has a date.
  let earliest = null;
  for (const release of candidates) {
    const date = release.date || "9999";
    if (earliest === null || date < (earliest.date || "9999")) {
      earliest = release;
    }
  }
  return earliest; // null if the album has no releases at all
}


/* ---------- 4. Turn milliseconds into "4:21" ----------
   MusicBrainz gives track lengths in milliseconds (261000 = 261 seconds). */
function formatLength(milliseconds) {
  if (!milliseconds) {
    return ""; // some tracks have no length listed
  }
  const totalSeconds = Math.round(milliseconds / 1000);
  const minutes = Math.floor(totalSeconds / 60); // Math.floor rounds DOWN: 4.35 → 4
  const seconds = totalSeconds % 60;             // % is "remainder": 261 % 60 = 21
  // padStart adds a 0 in front if needed, so 5 seconds shows as "05", not "5".
  return minutes + ":" + String(seconds).padStart(2, "0");
}

// For the whole album: "47 min", or "2 hr 36 min" for long ones.
function formatTotalLength(milliseconds) {
  const totalMinutes = Math.round(milliseconds / 60000); // 60,000 ms in a minute
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours === 0) {
    return minutes + " min";
  }
  return hours + " hr " + minutes + " min";
}


/* ---------- 5. Build the page ---------- */

// The top part: cover on the left, title / artist / year on the right.
function createAlbumHeader(album, trackCount, totalLength) {
  const header = document.createElement("div");
  header.className = "album-page-header";

  const cover = createCoverImage(album, 500); // bigger 500px cover, from musicbrainz.js
  // The cover goes in a "sleeve" box; style.css draws a record sliding out of it.
  const sleeve = document.createElement("div");
  sleeve.className = "album-sleeve";
  sleeve.append(cover);

  const info = document.createElement("div");
  info.className = "album-page-info";

  const title = document.createElement("h1");
  title.className = "album-page-title";
  title.textContent = fixCapitalization(album.title); // fixes sentence-case titles (musicbrainz.js)

  const artist = document.createElement("p");
  artist.className = "album-page-artist";
  artist.textContent = getArtistName(album);

  // e.g. "1969 · 17 tracks · 47 min"
  const details = [getYear(album)];
  if (trackCount > 0) {
    details.push(trackCount + (trackCount === 1 ? " track" : " tracks"));
  }
  if (totalLength > 0) {
    details.push(formatTotalLength(totalLength));
  }
  const meta = document.createElement("p");
  meta.className = "album-page-meta";
  meta.textContent = details.join(" · ");

  // Everyone's ratings of this album (filled in by showCommunityRatings, section 7).
  const community = document.createElement("div");
  community.className = "album-community";
  const summary = document.createElement("p");
  summary.className = "community-summary";
  summary.id = "community-summary";
  summary.textContent = "Loading ratings...";
  const chart = document.createElement("div");
  chart.className = "histogram community-histogram";
  chart.id = "community-chart";
  chart.hidden = true;
  const low = document.createElement("span");
  low.className = "histogram-end";
  low.setAttribute("aria-hidden", "true");
  low.textContent = "★";
  const bars = document.createElement("ol");
  bars.className = "histogram-bars";
  bars.id = "community-histogram";
  bars.setAttribute("aria-label", "How everyone rated this album");
  const high = document.createElement("span");
  high.className = "histogram-end";
  high.setAttribute("aria-hidden", "true");
  high.textContent = "★★★★★";
  chart.append(low, bars, high);
  community.append(summary, chart);

  // "Add to list" (signed in only; set up by setUpAddToList, section 7b).
  const actions = document.createElement("div");
  actions.className = "album-actions";
  actions.id = "album-actions";
  actions.hidden = true;
  const addButton = document.createElement("button");
  addButton.type = "button";
  addButton.className = "button button-plain";
  addButton.id = "add-to-list-button";
  addButton.textContent = "+ Add to list";
  addButton.setAttribute("aria-expanded", "false");
  addButton.setAttribute("aria-controls", "list-picker");
  const picker = document.createElement("div");
  picker.className = "list-picker";
  picker.id = "list-picker";
  picker.hidden = true;
  actions.append(addButton, picker);

  info.append(title, artist, meta, community, actions);
  header.append(sleeve, info);
  return header;
}

// The album's own colors glowing behind the top of the page (style.css blurs
// the image until only its colors are left). It uses the same address as the
// cover, so the browser reuses the image it already downloaded. It only appears
// once the image has loaded: albums without a cover simply have no glow.
function showAlbumGlow(album) {
  const glow = document.getElementById("album-glow");
  const image = document.getElementById("album-glow-image");
  // { once: true }: run the listener the first time only, then forget it.
  image.addEventListener("load", function () { glow.hidden = false; }, { once: true });
  image.addEventListener("error", function () { glow.hidden = true; }, { once: true });
  image.src = getCoverUrl(album.id, 500); // musicbrainz.js
}

// One entry per track, used by the song ratings (section 7).
const trackRows = [];

// The tracklist. "media" is the list of discs (most albums have just one).
function createTracklist(media) {
  const section = document.createElement("section");
  section.className = "tracklist-section";

  const heading = document.createElement("h2");
  heading.textContent = "Tracklist";
  section.append(heading);

  // Signed out: "Log in to rate songs" (setUpTrackRatings shows it).
  const note = document.createElement("p");
  note.className = "track-rate-note";
  note.id = "track-rate-note";
  note.hidden = true;
  section.append(note);

  if (media.length === 0) {
    const empty = document.createElement("p");
    empty.className = "status-message";
    empty.textContent = "MusicBrainz doesn't have a tracklist for this album yet.";
    section.append(empty);
    return section;
  }

  for (const disc of media) {
    // Only label discs when there's more than one ("Disc 1", "Disc 2").
    if (media.length > 1) {
      const discHeading = document.createElement("h3");
      discHeading.className = "disc-heading";
      discHeading.textContent = "Disc " + disc.position + (disc.title ? ": " + fixCapitalization(disc.title) : "");
      section.append(discHeading);
    }

    // <ol> = "ordered list", a numbered list. Each <li> is one track.
    const list = document.createElement("ol");
    list.className = "tracklist";

    for (const track of disc.tracks || []) {
      const item = document.createElement("li");

      const number = document.createElement("span");
      number.className = "track-number";
      number.textContent = track.position; // 1, 2, 3... (restarts on each disc)

      const name = document.createElement("span");
      name.className = "track-title";
      name.textContent = fixCapitalization(track.title);

      const length = document.createElement("span");
      length.className = "track-length";
      length.textContent = formatLength(track.length);

      // "Rate" / "★ 4.5" button for song ratings (section 7). Hidden until we
      // know you're signed in. A track always has a "recording" (the song).
      const rateButton = document.createElement("button");
      rateButton.type = "button";
      rateButton.className = "track-rate";
      rateButton.hidden = true;

      item.append(number, name, rateButton, length);
      list.append(item);
      if (track.recording && track.recording.id) {
        trackRows.push({
          recordingId: track.recording.id,
          title: fixCapitalization(track.title),
          item: item,
          button: rateButton,
          rating: 0,
          editor: null,
          timer: null,
        });
      }
    }

    section.append(list);
  }

  return section;
}


/* ---------- 6. Your review: stars, heart, text, Save and Delete ----------
   Works like Letterboxd:
     - You must be logged in to rate. Signed-out visitors see a "Log in" prompt.
     - Clicking a star or the heart saves to the database right away.
     - The written review has its own "Save review" button, so a half-written
       review is never saved by accident.
     - Any one of rating, heart or text is enough to keep the album in your
       reviews. Clear all three and it's removed.
   STATE: the variables below describe what the box should show; every listener
   changes them and then calls updateReviewBox() to redraw.
   Saving talks to the database, which takes a moment, so the functions that save
   are "async" and the page shows "Saving..." until the answer comes back. */

// 6a. The parts of the review box (all in album.html)
const reviewBox = document.getElementById("review-box");
const reviewControls = document.getElementById("review-controls");
const reviewLogin = document.getElementById("review-login");
const starRating = document.getElementById("star-rating");
const stars = starRating.querySelectorAll(".star"); // all 5 star <span>s, as a list
const ratingLabel = document.getElementById("rating-label");
const likeButton = document.getElementById("like-button");
const likeLabel = document.getElementById("like-label");
const reviewText = document.getElementById("review-text");
const charCount = document.getElementById("char-count");
const saveButton = document.getElementById("save-button");
const deleteButton = document.getElementById("delete-button");
const reviewMessage = document.getElementById("review-message");
const quickMessage = document.getElementById("quick-message"); // "Saved ✓" next to the stars
const deleteConfirm = document.getElementById("delete-confirm");
const confirmDeleteButton = document.getElementById("confirm-delete-button");
const cancelDeleteButton = document.getElementById("cancel-delete-button");
const reviewedDate = document.getElementById("reviewed-date");

// 6b. The state
let currentRating = 0;        // what the stars show: 0 (no rating), 0.5, 1, 1.5 ... 5
let currentLiked = false;     // is the heart on?
let savedReview = null;       // this album's review as it is in the database (null = none)
let albumForReview = null;    // the album's MusicBrainz data, saved along with the review
let canSave = false;          // true once you're signed in and your review has loaded
let isSavingText = false;     // true while "Save review" is waiting for the database
let savedMessageTimer = null; // lets us cancel the timer that hides "Saved ✓" by the Save button
let quickMessageTimer = null; // same, for the "Saved ✓" next to the stars
let quickSaveTimer = null;    // waits for you to stop clicking stars before saving
let saveQueue = Promise.resolve(); // saves run one after another, never at the same time

// 6c. Drawing the stars
// For a rating like 3.5: stars 1–3 are full, star 4 is half, star 5 is empty.
// paintStars, describeRating and formatReviewDate are in reviews.js, shared with
// the My reviews page so stars and dates look the same everywhere.
function drawStars(rating) {
  paintStars(stars, rating);
  ratingLabel.textContent = rating === 0 ? "Rate this album" : rating + " out of 5";
}

// Puts a message next to the Save button. kind is "success", "error", or "" (plain).
function showReviewMessage(text, kind) {
  reviewMessage.textContent = text;
  reviewMessage.className = "review-message " + (kind || "");
}

// Puts a short message next to the stars. "Saved ✓" fades after 2 seconds;
// "Saving..." and errors stay until the next message.
function showQuickMessage(text, kind) {
  clearTimeout(quickMessageTimer);
  quickMessage.textContent = text;
  quickMessage.className = "quick-message " + (kind || "");
  if (kind === "success") {
    quickMessageTimer = setTimeout(function () {
      quickMessage.textContent = "";
    }, 2000);
  }
}

// 6d. Saving
// Writes rating + heart + text to the database. If all three are empty, the
// album's review is deleted instead. Returns true if it worked; if not, the
// reason is in lastReviewsError (reviews.js).
async function storeReview(rating, liked, text) {
  if (!canSave) {
    lastReviewsError = "Please log in to rate this album.";
    return false;
  }

  if (rating === 0 && !liked && text === "") {
    if (savedReview === null) {
      return true; // nothing saved and nothing to save
    }
    if (!(await deleteReview(albumForReview.id))) { // reviews.js
      return false;
    }
    savedReview = null;
    return true;
  }

  const saved = await saveReview({ // reviews.js: the saved review, or null if it failed
    albumId: albumForReview.id,
    title: albumForReview.title,
    artist: getArtistName(albumForReview),
    // Just the year, or "" if MusicBrainz doesn't know it.
    year: (albumForReview["first-release-date"] || "").slice(0, 4),
    coverUrl: getCoverUrl(albumForReview.id, 250),
    rating: rating,
    liked: liked,
    text: text,
  });
  if (saved === null) {
    return false;
  }
  savedReview = saved;
  return true;
}

// Puts a save at the end of the line: it starts only when the previous one has
// finished. Without this, two quick clicks could reach the database in the wrong
// order and leave the older rating saved.
function queueSave(task) {
  saveQueue = saveQueue.then(task, task);
  return saveQueue;
}

// The text that's currently saved ("" if none).
function getSavedText() {
  return savedReview ? savedReview.text : "";
}

// Called after a star or heart change. Waits until you've stopped clicking for
// a moment (so tapping through five stars is one save, not five), then saves
// the rating and heart together with the ALREADY-saved text: a half-written
// review in the box stays unsaved until you click "Save review".
function saveRatingAndHeart() {
  updateReviewBox();
  showQuickMessage("Saving...");
  clearTimeout(quickSaveTimer);
  quickSaveTimer = setTimeout(function () {
    queueSave(async function () {
      const rating = currentRating;
      const liked = currentLiked;
      if (await storeReview(rating, liked, getSavedText())) {
        showQuickMessage(savedReview ? "Saved ✓" : "Removed from your reviews", "success");
        showCommunityRatings(); // your rating changed the average
      } else {
        // Not saved: put the stars and heart back to what IS saved, and say why.
        currentRating = savedReview ? savedReview.rating : 0;
        currentLiked = savedReview ? savedReview.liked : false;
        showQuickMessage("Not saved. " + lastReviewsError, "error");
      }
      updateReviewBox();
    });
  }, 350);
}

// 6e. Redraw the whole box from the state
// Is the text in the box different from the saved text? This decides whether
// "Save review" is clickable. (.trim(): extra spaces at the ends don't count.)
function hasUnsavedText() {
  return reviewText.value.trim() !== getSavedText();
}

function updateReviewBox() {
  drawStars(currentRating);
  // setAttribute changes an attribute in the HTML, like aria-valuetext="3.5 out of 5 stars".
  starRating.setAttribute("aria-valuenow", currentRating);
  starRating.setAttribute("aria-valuetext", describeRating(currentRating));

  likeButton.setAttribute("aria-pressed", currentLiked); // true becomes "true"
  likeLabel.textContent = currentLiked ? "Liked" : "Like";

  const length = reviewText.value.length;
  charCount.textContent = length + " / " + REVIEW_MAX_LENGTH;
  charCount.classList.toggle("near-limit", length > REVIEW_MAX_LENGTH - 100); // last 100 characters

  saveButton.disabled = !canSave || isSavingText || !hasUnsavedText();

  deleteButton.hidden = savedReview === null; // Delete only makes sense if something is saved
  reviewedDate.textContent = savedReview ? "Reviewed " + formatReviewDate(savedReview.savedAt) : "";
}

// 6f. The mouse and the stars
// Which rating is the mouse pointing at? The left half of star 3 means 2.5,
// the right half means 3.
function ratingFromMouse(star, event) {
  const starNumber = Number(star.dataset.star);
  // getBoundingClientRect() tells us where the star is on the screen (its left edge
  // and width). event.clientX is the mouse's position, measured the same way.
  const box = star.getBoundingClientRect();
  const onLeftHalf = event.clientX < box.left + box.width / 2;
  return onLeftHalf ? starNumber - 0.5 : starNumber;
}

for (const star of stars) {
  // "mousemove" fires again and again as the mouse moves over a star.
  // We PREVIEW that rating (draw it) without changing the state.
  star.addEventListener("mousemove", function (event) {
    drawStars(ratingFromMouse(star, event));
  });

  // "click" sets the rating and saves it. Clicking the rating you already have clears it.
  // On a phone, a tap counts as a click, so this handles taps too.
  star.addEventListener("click", function (event) {
    const clickedRating = ratingFromMouse(star, event);
    currentRating = clickedRating === currentRating ? 0 : clickedRating;
    saveRatingAndHeart();
  });
}

// "mouseleave" fires when the mouse leaves the stars: stop previewing, show the real rating.
starRating.addEventListener("mouseleave", function () {
  drawStars(currentRating);
});

// 6g. The keyboard and the stars
// After you Tab to the stars, "keydown" fires for every key you press.
// event.key is the name of the key, e.g. "ArrowRight".
starRating.addEventListener("keydown", function (event) {
  let newRating;
  if (event.key === "ArrowRight" || event.key === "ArrowUp") {
    newRating = Math.min(5, currentRating + 0.5); // Math.min keeps it from going above 5
  } else if (event.key === "ArrowLeft" || event.key === "ArrowDown") {
    newRating = Math.max(0, currentRating - 0.5); // Math.max keeps it from going below 0
  } else if (event.key === "Home") {
    newRating = 0; // Home clears the rating
  } else if (event.key === "End") {
    newRating = 5;
  } else {
    return; // any other key (like Tab): ignore it and let the browser do its normal thing
  }
  event.preventDefault(); // stop the arrow keys from ALSO scrolling the page
  if (newRating === currentRating) {
    return; // e.g. ArrowRight at 5: nothing changed, nothing to save
  }
  currentRating = newRating;
  saveRatingAndHeart();
});

// 6h. The heart and the text box
likeButton.addEventListener("click", function () {
  currentLiked = !currentLiked; // "!" flips it: true becomes false, false becomes true
  saveRatingAndHeart();
});

// "input" fires every time the text changes: typing, pasting, deleting.
// Typing doesn't save; it just turns "Save review" on.
reviewText.addEventListener("input", function () {
  clearTimeout(savedMessageTimer);
  if (canSave) {
    showReviewMessage("");
  }
  updateReviewBox();
});

// 6i. Save the written review (along with the current rating and heart)
saveButton.addEventListener("click", function () {
  isSavingText = true;
  saveButton.textContent = "Saving...";
  updateReviewBox();
  queueSave(async function () {
    const ok = await storeReview(currentRating, currentLiked, reviewText.value.trim());
    isSavingText = false;
    saveButton.textContent = "Save review";
    if (!ok) {
      showReviewMessage("Couldn't save your review. " + lastReviewsError, "error");
      updateReviewBox();
      return;
    }
    reviewText.value = getSavedText(); // show exactly what was saved (without extra spaces)
    updateReviewBox();
    showReviewMessage(savedReview ? "Saved ✓" : "Removed from your reviews", "success");
    // Hide the message after 3 seconds; typing again cancels the timer.
    clearTimeout(savedMessageTimer);
    savedMessageTimer = setTimeout(function () {
      showReviewMessage("");
    }, 3000);
  });
});

// 6j. Delete everything for this album, with a confirmation on the page
deleteButton.addEventListener("click", function () {
  deleteConfirm.hidden = false;
  cancelDeleteButton.focus(); // move keyboard focus to the safe choice
});

cancelDeleteButton.addEventListener("click", function () {
  deleteConfirm.hidden = true;
});

confirmDeleteButton.addEventListener("click", function () {
  deleteConfirm.hidden = true;
  showReviewMessage("Deleting...");
  queueSave(async function () {
    if (!(await deleteReview(albumForReview.id))) {
      showReviewMessage("Couldn't delete your review. " + lastReviewsError, "error");
      return;
    }
    // Back to an empty, never-reviewed box.
    savedReview = null;
    currentRating = 0;
    currentLiked = false;
    reviewText.value = "";
    updateReviewBox();
    showReviewMessage("Review deleted.");
    showCommunityRatings();
  });
});

// 6k. Set up the box once the album has loaded (called from loadAlbum below),
// and again whenever you log in or out ("authchange", from auth.js).
async function setUpReviewBox(album) {
  albumForReview = album;
  reviewText.maxLength = REVIEW_MAX_LENGTH; // the browser stops typing at 1000 characters

  // Start from an empty box.
  canSave = false;
  savedReview = null;
  currentRating = 0;
  currentLiked = false;
  reviewText.value = "";
  showReviewMessage("");
  showQuickMessage("");
  deleteConfirm.hidden = true;
  reviewBox.hidden = false;

  await authReady; // auth.js: wait until we know who's signed in
  if (!currentUser) {
    // Signed out: no stars, just a way to log in that comes back to this album.
    reviewControls.hidden = true;
    reviewLogin.hidden = false;
    const here = "album.html?" + new URLSearchParams({ id: album.id });
    document.getElementById("review-login-link").href = "login.html?" + new URLSearchParams({ next: here });
    document.getElementById("review-signup-link").href = "login.html?" + new URLSearchParams({ mode: "signup", next: here });
    return;
  }

  reviewLogin.hidden = true;
  reviewControls.hidden = false;
  updateReviewBox();
  showReviewMessage("Loading your review...");

  const reviews = await loadAllReviews(album.id); // reviews.js: just this album's review
  if (reviews === null) {
    showReviewMessage("Your review couldn't be loaded. " + lastReviewsError + " Reload the page to try again.", "error");
    updateReviewBox();
    return;
  }

  canSave = true;
  savedReview = reviews[album.id] || null; // undefined (not reviewed yet) becomes null
  if (savedReview) {
    currentRating = savedReview.rating;
    currentLiked = savedReview.liked;
    reviewText.value = savedReview.text;
  }
  showReviewMessage("");
  updateReviewBox();
}

// Logged in or out in the header menu (or another tab): redraw the box.
document.addEventListener("authchange", function () {
  if (albumForReview) {
    setUpReviewBox(albumForReview);
  }
});


/* ---------- 7. Everyone's ratings, and your song ratings ---------- */

// "★ 3.8 average · 12 ratings · ♥ 5" plus a small histogram, under the album info.
async function showCommunityRatings() {
  const summary = document.getElementById("community-summary");
  const chart = document.getElementById("community-chart");
  if (!summary || !albumForReview) {
    return;
  }
  const stats = await loadAlbumRatingStats(albumForReview.id); // reviews.js
  if (stats === null) {
    summary.textContent = "Other listeners' ratings couldn't be loaded.";
    chart.hidden = true;
    return;
  }
  if (stats.ratings === 0 && stats.likes === 0) {
    summary.textContent = "No ratings yet.";
    chart.hidden = true;
    return;
  }
  const parts = [];
  if (stats.ratings > 0) {
    parts.push(`★ ${stats.average.toFixed(1)} average`, `${stats.ratings} ${stats.ratings === 1 ? "rating" : "ratings"}`);
  }
  if (stats.likes > 0) {
    parts.push(`♥ ${stats.likes}`);
  }
  summary.textContent = parts.join(" · ");
  chart.hidden = stats.ratings === 0;
  fillHistogram(document.getElementById("community-histogram"), stats.counts, "rating"); // reviews.js
}

// What a track's button says: "Rate", or your rating like "★ 4.5".
function drawTrackButton(row) {
  const open = Boolean(row.editor);
  row.button.textContent = row.rating > 0 ? "★ " + row.rating : "Rate";
  row.button.classList.toggle("rated", row.rating > 0);
  row.button.setAttribute("aria-expanded", String(open));
  row.button.setAttribute("aria-label", row.rating > 0
    ? `Your rating for ${row.title}: ${describeRating(row.rating)}. Change it`
    : `Rate ${row.title}`);
}

function closeTrackEditor(row) {
  if (row.editor) {
    row.editor.remove();
    row.editor = null;
    drawTrackButton(row);
  }
}

// Opens big stars under a track (only one track at a time).
function openTrackEditor(row) {
  for (const other of trackRows) {
    if (other !== row) closeTrackEditor(other);
  }
  const editor = document.createElement("li");
  editor.className = "track-editor";
  const status = document.createElement("span");
  status.className = "track-editor-status";
  status.setAttribute("aria-live", "polite");

  const input = createStarInput({ // reviews.js
    rating: row.rating,
    label: "Your rating for " + row.title,
    onChange: function (rating) {
      // Like the album stars: wait until you stop clicking, then save in order.
      const previous = row.rating;
      row.rating = rating;
      drawTrackButton(row);
      status.textContent = "Saving...";
      status.className = "track-editor-status";
      clearTimeout(row.timer);
      row.timer = setTimeout(function () {
        const rating = row.rating;
        queueSave(async function () {
          const ok = await saveTrackRating({ // reviews.js
            albumId: albumForReview.id,
            recordingId: row.recordingId,
            trackTitle: row.title,
            rating: rating,
          });
          if (ok) {
            status.textContent = rating > 0 ? "Saved ✓" : "Removed";
            status.className = "track-editor-status success";
          } else {
            row.rating = previous; // put it back to what's actually saved
            input.setRating(previous);
            status.textContent = "Not saved. " + lastReviewsError;
            status.className = "track-editor-status error";
          }
          drawTrackButton(row);
        });
      }, 350);
    },
  });

  editor.append(input.element, status);
  row.item.after(editor); // right under the track
  row.editor = editor;
  drawTrackButton(row);
  input.element.focus();
}

// Shows the "Rate" buttons when you're signed in (with your saved ratings),
// or "Log in to rate songs" when you're not. Runs again on log-in/out.
async function setUpTrackRatings() {
  const note = document.getElementById("track-rate-note");
  if (!note || trackRows.length === 0) {
    return;
  }
  await authReady; // auth.js
  for (const row of trackRows) {
    closeTrackEditor(row);
    row.rating = 0;
  }

  if (!currentUser) {
    for (const row of trackRows) row.button.hidden = true;
    note.hidden = false;
    note.replaceChildren();
    const link = document.createElement("a");
    link.href = "login.html?" + new URLSearchParams({ next: "album.html?" + new URLSearchParams({ id: albumId }) });
    link.textContent = "Log in";
    note.append(link, " to rate songs.");
    return;
  }

  const ratings = await loadMyTrackRatings(trackRows.map(function (row) { return row.recordingId; })); // reviews.js
  if (ratings === null) {
    note.hidden = false;
    note.textContent = "Your song ratings couldn't be loaded. " + lastReviewsError;
    for (const row of trackRows) row.button.hidden = true;
    return;
  }
  note.hidden = true;
  for (const row of trackRows) {
    row.rating = ratings[row.recordingId] || 0;
    row.button.hidden = false;
    drawTrackButton(row);
  }
}

// Track buttons: open or close that track's stars. (Set up once.)
function listenToTrackButtons() {
  for (const row of trackRows) {
    row.button.addEventListener("click", function () {
      if (row.editor) closeTrackEditor(row);
      else openTrackEditor(row);
    });
  }
}

document.addEventListener("authchange", setUpTrackRatings);


/* ---------- 7b. "Add to list" ----------
   A box with a checkbox for each of your lists (ticked = this album is in it).
   Ticking or unticking saves right away. "New list" makes a list with this album. */

// The album, in the shape lists.js wants (the same fields a review has).
function albumForList() {
  return {
    albumId: albumForReview.id,
    title: albumForReview.title,
    artist: getArtistName(albumForReview),
    year: (albumForReview["first-release-date"] || "").slice(0, 4),
    coverUrl: getCoverUrl(albumForReview.id, 250),
  };
}

function setPickerMessage(text, kind) {
  const message = document.getElementById("list-picker-message");
  if (message) {
    message.textContent = text;
    message.className = "form-message " + (kind || "");
  }
}

// One "☐ Top 10 of 2025 (private)" row.
function createListCheckbox(list) {
  const label = document.createElement("label");
  label.className = "check-field";
  const box = document.createElement("input");
  box.type = "checkbox";
  box.checked = list.hasAlbum;
  const name = document.createElement("span");
  name.textContent = list.title + (list.isPublic ? "" : " (private)");
  label.append(box, " ", name);

  box.addEventListener("change", function () {
    const wanted = box.checked;
    box.disabled = true;
    setPickerMessage("Saving...");
    queueSave(async function () { // same one-at-a-time queue as the review
      const ok = wanted
        ? await addAlbumToList(list.id, albumForList())        // lists.js
        : await removeAlbumFromList(list.id, albumForReview.id);
      box.disabled = false;
      if (ok) {
        setPickerMessage(wanted ? `Added to “${list.title}” ✓` : `Removed from “${list.title}”`, "success");
      } else {
        box.checked = !wanted; // put the tick back the way it really is
        setPickerMessage("Not saved. " + lastListsError, "error");
      }
    });
  });
  return label;
}

async function openListPicker() {
  const picker = document.getElementById("list-picker");
  picker.hidden = false;
  document.getElementById("add-to-list-button").setAttribute("aria-expanded", "true");
  picker.replaceChildren();
  const loading = document.createElement("p");
  loading.className = "form-message";
  loading.textContent = "Loading your lists...";
  picker.append(loading);

  const lists = await loadMyListsForAlbum(albumForReview.id); // lists.js
  picker.replaceChildren();
  const message = document.createElement("p");
  message.className = "form-message";
  message.id = "list-picker-message";
  message.setAttribute("aria-live", "polite");

  if (lists === null) {
    picker.append(message);
    setPickerMessage("Your lists couldn't be loaded. " + lastListsError, "error");
    return;
  }
  if (lists.length === 0) {
    const none = document.createElement("p");
    none.className = "list-picker-empty";
    none.textContent = "You don't have any lists yet.";
    picker.append(none);
  }
  for (const list of lists) {
    picker.append(createListCheckbox(list));
  }

  // New list, with this album in it.
  const form = document.createElement("form");
  form.className = "list-picker-new";
  const input = document.createElement("input");
  input.type = "text";
  input.maxLength = LIST_TITLE_MAX; // lists.js
  input.required = true;
  input.placeholder = "New list name";
  input.setAttribute("aria-label", "New list name");
  const create = document.createElement("button");
  create.type = "submit";
  create.className = "button button-primary";
  create.textContent = "Create";
  form.append(input, create);
  form.addEventListener("submit", async function (event) {
    event.preventDefault();
    const title = input.value.trim();
    if (!title) return;
    create.disabled = true;
    setPickerMessage("Creating...");
    const list = await createList({ title: title, isRanked: false, isPublic: true }); // lists.js
    if (list && await addAlbumToList(list.id, albumForList())) {
      list.hasAlbum = true;
      form.before(createListCheckbox(list));
      const none = picker.querySelector(".list-picker-empty");
      if (none) none.remove();
      input.value = "";
      setPickerMessage(`Created “${title}” with this album ✓`, "success");
    } else {
      setPickerMessage("Not created. " + lastListsError, "error");
    }
    create.disabled = false;
  });
  picker.append(form, message);
}

function closeListPicker() {
  document.getElementById("list-picker").hidden = true;
  document.getElementById("add-to-list-button").setAttribute("aria-expanded", "false");
}

// Shows "+ Add to list" when you're signed in. Runs again on log-in/out.
async function setUpAddToList() {
  const actions = document.getElementById("album-actions");
  if (!actions) return;
  await authReady;
  closeListPicker();
  actions.hidden = !currentUser;
}

function listenToAddToList() {
  document.getElementById("add-to-list-button").addEventListener("click", function () {
    if (document.getElementById("list-picker").hidden) openListPicker();
    else closeListPicker();
  });
}

document.addEventListener("authchange", setUpAddToList);


/* ---------- 7c. Other people's reviews (below the tracklist) ----------
   Everyone's entries for this album come in ONE request (loadAlbumReviews in
   reviews.js). Split into:
     - written reviews (with text): newest first, as cards
     - rated without text: "Also rated by", a compact list
   Left out: your own entry (it's in "Your review" above) and heart-only entries
   (hearts aren't shown here, so there'd be nothing to show; Grey's choice:
   you see who liked an album on their profile). Shown 10 / 20 at a time. */

const REVIEWS_PER_PAGE = 10;
const RATINGS_PER_PAGE = 20;
const REVIEW_PREVIEW_LENGTH = 300; // characters before "Read more"

// Each load gets a number. If you log in or out while one is still loading,
// the older one's answer is thrown away when it arrives (it's out of date).
let reviewsLoadNumber = 0;

// The line on top of every entry: round initial, name, stars (if rated), date.
function createEntryHeader(entry) {
  const header = document.createElement("div");
  header.className = "community-entry-header";

  const name = createUserName(entry); // auth.js: display name or "@username", linking to their profile
  name.classList.add("community-author");
  header.append(createUserInitial(entry), name); // auth.js

  if (entry.rating > 0) {
    header.append(createStarDisplay(entry.rating)); // reviews.js
  }

  const date = document.createElement("span");
  date.className = "community-date";
  date.textContent = formatReviewDate(entry.savedAt); // reviews.js
  header.append(date);
  return header;
}

// A written review: header line + the text (with "Read more" if it's long).
function createCommunityReview(entry) {
  const item = document.createElement("li");
  item.className = "community-review";
  item.append(createEntryHeader(entry), createReviewText(entry.text, REVIEW_PREVIEW_LENGTH)); // reviews.js
  return item;
}

// A rating without text: just the header line.
function createRatedByRow(entry) {
  const item = document.createElement("li");
  item.className = "rated-by-row";
  item.append(createEntryHeader(entry));
  return item;
}

// Puts the first `perPage` entries in the list, and makes the button add the
// next `perPage` each time it's clicked (it hides once everything is shown).
function showInPages(list, button, entries, perPage, createItem) {
  list.replaceChildren();
  let shown = 0;
  function showNextPage() {
    for (const entry of entries.slice(shown, shown + perPage)) {
      list.append(createItem(entry));
    }
    shown = Math.min(shown + perPage, entries.length);
    button.hidden = shown >= entries.length;
  }
  // "onclick =" (not addEventListener) REPLACES the button's previous handler,
  // so reloading the list after logging in doesn't stack up old handlers.
  button.onclick = showNextPage;
  showNextPage();
}

async function showCommunityReviews() {
  const section = document.getElementById("community-reviews");
  const heading = document.getElementById("community-reviews-heading");
  const status = document.getElementById("community-reviews-status");
  const reviewList = document.getElementById("community-review-list");
  const moreReviewsButton = document.getElementById("more-reviews-button");
  const ratedBy = document.getElementById("rated-by");
  if (!albumForReview) {
    return; // the album hasn't loaded
  }

  const thisLoad = ++reviewsLoadNumber;
  section.hidden = false;
  status.textContent = "Loading reviews...";
  status.classList.remove("error");

  await authReady; // auth.js: we need to know who you are to leave your own review out
  const entries = await loadAlbumReviews(albumForReview.id); // reviews.js
  if (thisLoad !== reviewsLoadNumber) {
    return; // a newer load started while this one was waiting
  }

  if (entries === null) {
    heading.textContent = "Reviews";
    status.textContent = "Reviews couldn't be loaded. " + lastReviewsError;
    status.classList.add("error");
    reviewList.replaceChildren();
    moreReviewsButton.hidden = true;
    ratedBy.hidden = true;
    return;
  }

  // filter() keeps the entries for which the function returns true.
  const others = entries.filter(function (entry) {
    return !(currentUser && entry.userId === currentUser.id);
  });
  const written = others.filter(function (entry) { return entry.text !== ""; });
  const ratedOnly = others.filter(function (entry) { return entry.text === "" && entry.rating > 0; });

  heading.textContent = written.length > 0 ? `Reviews (${written.length})` : "Reviews";
  if (written.length > 0) {
    status.textContent = "";
  } else if (ratedOnly.length > 0) {
    status.textContent = "No written reviews yet.";
  } else {
    status.textContent = currentUser ? "No one else has reviewed this album yet." : "No one has reviewed this album yet.";
  }
  showInPages(reviewList, moreReviewsButton, written, REVIEWS_PER_PAGE, createCommunityReview);

  ratedBy.hidden = ratedOnly.length === 0;
  document.getElementById("rated-by-heading").textContent = `Also rated by (${ratedOnly.length})`;
  showInPages(document.getElementById("rated-by-list"), document.getElementById("more-ratings-button"),
    ratedOnly, RATINGS_PER_PAGE, createRatedByRow);
}

// Logged in or out: your own entry moves out of (or back into) the list.
document.addEventListener("authchange", showCommunityReviews);


/* ---------- 8. Load everything ----------
   Two requests, one after the other (the rate limiter spaces them 1 second apart):
     1. The album ("release group"), plus the list of its editions.
     2. The tracklist of the edition we picked. */
async function loadAlbum() {
  if (!albumId) {
    showMessage("No album was picked. Go back and search for one.");
    return; // stop here
  }

  try {
    // inc = "include": extra information to send along with the album.
    const album = await fetchFromMusicBrainz("release-group/" + albumId, {
      inc: "artist-credits releases",
    });

    // Ask Apple how it capitalizes this album (itunes.js). This starts now and
    // runs while MusicBrainz sends the tracklist below, so it rarely adds waiting.
    const appleTitlesRequest = fetchAppleTitles(album.id, getArtistName(album), album.title);

    let media = [];
    const release = pickOriginalRelease(album.releases || []);
    if (release) {
      showMessage("Loading tracklist...");
      const releaseData = await fetchFromMusicBrainz("release/" + release.id, {
        inc: "recordings", // "recordings" = include the tracks
      });
      media = releaseData.media || [];
    }

    // Use Apple's capitals where Apple has the same title (only capitals can
    // change, never spelling). Wait at most 1.5 seconds more for Apple:
    // Promise.race takes whichever finishes first, Apple or the timer.
    const appleTitles = await Promise.race([
      appleTitlesRequest,
      new Promise(function (resolve) { setTimeout(function () { resolve(null); }, 1500); }),
    ]);
    if (appleTitles) {
      album.title = appleCapitalsFor(album.title, [appleTitles.albumTitle]) || album.title;
      for (const disc of media) {
        for (const track of disc.tracks || []) {
          track.title = appleCapitalsFor(track.title, appleTitles.songTitles) || track.title;
        }
      }
    }

    // The browser tab shows the album name, e.g. "Abbey Road by The Beatles — Flipside".
    document.title = `${fixCapitalization(album.title)} by ${getArtistName(album)} — Flipside`;

    // Count the tracks and add up their lengths for the "17 tracks · 47 min" line.
    let trackCount = 0;
    let totalLength = 0;
    for (const disc of media) {
      for (const track of disc.tracks || []) {
        trackCount += 1;
        totalLength += track.length || 0;
      }
    }

    showMessage(""); // clear "Loading..."
    albumHeaderArea.append(createAlbumHeader(album, trackCount, totalLength));
    showAlbumGlow(album);
    setUpReviewBox(album); // section 6: show the review box, filled in if you reviewed this before
    tracklistArea.append(createTracklist(media));
    showCommunityRatings(); // section 7: everyone's average + histogram
    listenToAddToList();
    setUpAddToList();       // section 7b: "+ Add to list" when signed in
    listenToTrackButtons();
    setUpTrackRatings();    // section 7: your song ratings
    showCommunityReviews(); // section 7c: other people's reviews, below the tracklist
  } catch (error) {
    console.error(error);
    // 404 = no album with that id. 400 = the id isn't even in the right format.
    if (error.status === 404 || error.status === 400) {
      showMessage("We couldn't find that album. The link might be broken.");
    } else {
      showMessage("Sorry, the album didn't load. MusicBrainz may be busy. Wait a few seconds and refresh the page.");
    }
  }
}

loadAlbum();
