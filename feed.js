/* ============================================================
   feed.js — the Feed page (feed.html).
   1. Who do you follow? (loadFollowing in follows.js)
   2. Their newest reviews / ratings / likes (loadRecentReviewsByUsers in
      reviews.js) and their newest public lists (loadPublicListsByUsers in
      lists.js), asked for at the same time.
   3. Mix both into one list, newest first, and show 20 at a time.
   A review that's edited later moves back to the top with its new rating/text:
   the feed shows each album's latest state, not a history of every change.
   User-typed text (names, reviews, list titles) goes in with textContent.
   ============================================================ */

const statusMessage = document.getElementById("status-message");
const signedOutPanel = document.getElementById("feed-signed-out");
const emptyPanel = document.getElementById("feed-empty");
const emptyText = document.getElementById("feed-empty-text");
const feedList = document.getElementById("feed-list");
const moreButton = document.getElementById("more-feed-button");

const FEED_REVIEWS_LIMIT = 100;  // newest entries asked for
const FEED_LISTS_LIMIT = 30;     // newest lists asked for
const FEED_PAGE_SIZE = 20;       // items shown per "Show more"
const FEED_PREVIEW_LENGTH = 300; // review characters before "Read more"

let feedLoadNumber = 0; // newer loads win if you log in/out while one is running

function setStatus(text, isError) {
  statusMessage.textContent = text;
  statusMessage.classList.toggle("error", Boolean(isError));
}


/* ---------- Building the items ---------- */

// The top line of every item: initial, name (link to their profile), what they
// did, and when. e.g. "(G) @grey_40 reviewed · Nov 25, 2026"
function createItemLine(person, action, isoDate) {
  const line = document.createElement("p");
  line.className = "feed-line";
  const name = createUserName(person); // auth.js
  const what = document.createElement("span");
  what.className = "feed-action";
  what.textContent = action;
  const date = document.createElement("span");
  date.className = "feed-date";
  date.textContent = formatReviewDate(isoDate); // reviews.js
  line.append(createUserInitial(person), name, what, date); // auth.js
  return line;
}

// A review, rating or like. What it says depends on what's there:
// text → "reviewed", else a rating → "rated", else only the heart → "liked".
function createReviewItem(review) {
  const item = document.createElement("li");
  item.className = "feed-item";

  const action = review.text ? "reviewed" : review.rating > 0 ? "rated" : "liked";
  item.append(createItemLine(review.author, action, review.savedAt));

  const albumAddress = "album.html?" + new URLSearchParams({ id: review.albumId });
  const title = fixCapitalization(review.title); // musicbrainz.js

  const content = document.createElement("div");
  content.className = "feed-content";

  const coverLink = document.createElement("a");
  coverLink.className = "feed-cover";
  coverLink.href = albumAddress;
  coverLink.tabIndex = -1;                     // the title link goes to the same place
  coverLink.setAttribute("aria-hidden", "true");
  const cover = createCoverFromUrl(review.coverUrl, "Cover of " + title); // musicbrainz.js
  if (cover.tagName === "IMG") cover.loading = "lazy";
  coverLink.append(cover);

  const details = document.createElement("div");
  details.className = "feed-details";

  const titleLink = document.createElement("a");
  titleLink.className = "feed-album-title";
  titleLink.href = albumAddress;
  titleLink.textContent = title;

  const artist = document.createElement("p");
  artist.className = "feed-album-artist";
  artist.textContent = review.year ? review.artist + " · " + review.year : review.artist;
  details.append(titleLink, artist);

  // Stars (if rated) and the heart (if liked) on one line.
  if (review.rating > 0 || review.liked) {
    const ratingLine = document.createElement("p");
    ratingLine.className = "feed-rating";
    if (review.rating > 0) {
      ratingLine.append(createStarDisplay(review.rating)); // reviews.js
    }
    if (review.liked) {
      const heart = document.createElement("span");
      heart.className = "review-card-heart";
      heart.textContent = "♥";
      heart.setAttribute("role", "img");
      heart.setAttribute("aria-label", "Liked");
      ratingLine.append(heart);
    }
    details.append(ratingLine);
  }

  const text = createReviewText(review.text, FEED_PREVIEW_LENGTH); // reviews.js (null if no text)
  if (text) {
    details.append(text);
  }

  content.append(coverLink, details);
  item.append(content);
  return item;
}

// A new public list: "@grey_40 made a list", then the same card as on profiles.
function createListItem(list) {
  const item = document.createElement("li");
  item.className = "feed-item";
  item.append(createItemLine(list.owner, "made a list", list.createdAt), createListCard(list)); // lists.js
  return item;
}


/* ---------- Loading ---------- */

function showEmpty(text) {
  emptyText.textContent = text;
  emptyPanel.hidden = false;
}

async function loadFeed() {
  const thisLoad = ++feedLoadNumber;
  signedOutPanel.hidden = true;
  emptyPanel.hidden = true;
  feedList.replaceChildren();
  moreButton.hidden = true;

  await authReady; // auth.js
  if (!currentUser) {
    setStatus("");
    signedOutPanel.hidden = false;
    return;
  }

  setStatus("Loading...");
  const following = await loadFollowing(currentUser.id); // follows.js
  if (thisLoad !== feedLoadNumber) return; // a newer load started meanwhile
  if (following === null) {
    setStatus("The feed couldn't be loaded. " + lastFollowsError, true);
    return;
  }
  if (following.length === 0) {
    setStatus("");
    showEmpty("You're not following anyone yet. Find people through the reviews on any album page, open their profile and press Follow.");
    return;
  }

  // Both requests at the same time (Promise.all waits for both).
  const ids = following.map(function (person) { return person.id; });
  const [reviews, lists] = await Promise.all([
    loadRecentReviewsByUsers(ids, FEED_REVIEWS_LIMIT), // reviews.js
    loadPublicListsByUsers(ids, FEED_LISTS_LIMIT),     // lists.js
  ]);
  if (thisLoad !== feedLoadNumber) return;
  if (reviews === null || lists === null) {
    setStatus("The feed couldn't be loaded. " + (reviews === null ? lastReviewsError : lastListsError), true);
    return;
  }

  // One list with both kinds of items, each with the time it happened.
  const items = [];
  for (const review of reviews) {
    items.push({ time: review.savedAt, create: function () { return createReviewItem(review); } });
  }
  for (const list of lists) {
    items.push({ time: list.createdAt, create: function () { return createListItem(list); } });
  }
  // Newest first. Dates in this format ("2026-11-25T12:00:00Z") sort correctly as text.
  items.sort(function (a, b) { return a.time < b.time ? 1 : a.time > b.time ? -1 : 0; });

  setStatus("");
  if (items.length === 0) {
    const count = following.length === 1 ? "the 1 person" : `the ${following.length} people`;
    showEmpty(`Nothing here yet. When ${count} you follow rate, review or like an album, or make a public list, it shows up here.`);
    return;
  }

  // 20 at a time. "onclick =" replaces any earlier handler (the feed reloads on log-in/out).
  let shown = 0;
  function showNextPage() {
    for (const item of items.slice(shown, shown + FEED_PAGE_SIZE)) {
      feedList.append(item.create());
    }
    shown = Math.min(shown + FEED_PAGE_SIZE, items.length);
    moreButton.hidden = shown >= items.length;
  }
  moreButton.onclick = showNextPage;
  showNextPage();
}

loadFeed();

// Logged in or out in the header menu (or another tab): load again.
document.addEventListener("authchange", loadFeed);
