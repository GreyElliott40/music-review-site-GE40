/* ============================================================
   profile.js — a user's public profile (profile.html?u=username).
   Looks the username up in the profiles table, loads that user's reviews with
   loadReviewsForUser() (reviews.js), and shows stats, a rating histogram, and a
   sortable, filterable grid of cards. Anyone can view it, signed in or not.
   On your OWN profile it also offers to add reviews saved in this browser.
   "My reviews" (my-reviews.html) forwards here.
   It also shows the user's four favorite albums (section 9d).
   Everything users typed (usernames, display names, review text) goes into the
   page with textContent, never innerHTML.
   MusicBrainz is only asked when you search in the favorites editor on your
   own profile; viewing a profile makes no MusicBrainz requests.
   ============================================================ */


/* ---------- 1. Page parts and constants ---------- */
const profileHeader = document.getElementById("profile-header");
const profileAvatar = document.getElementById("profile-avatar");
const profileName = document.getElementById("profile-name");
const profileMeta = document.getElementById("profile-meta");
const ownerNote = document.getElementById("owner-note");
const notFound = document.getElementById("not-found");
const statusMessage = document.getElementById("status-message");
const emptyState = document.getElementById("empty-state");
const signedOutPanel = document.getElementById("signed-out");
const importBar = document.getElementById("import-bar");
const importText = document.getElementById("import-text");
const importButton = document.getElementById("import-button");
const importMessage = document.getElementById("import-message");
const statsSection = document.getElementById("stats");
const statCount = document.getElementById("stat-count");
const statAverage = document.getElementById("stat-average");
const statLiked = document.getElementById("stat-liked");
const histogram = document.getElementById("histogram");
const controlsSection = document.getElementById("review-controls");
const filterText = document.getElementById("filter-text");
const sortSelect = document.getElementById("sort-select");
const minRatingSelect = document.getElementById("min-rating-select");
const likedOnlyBox = document.getElementById("liked-only");
const resultsCount = document.getElementById("results-count");
const noMatches = document.getElementById("no-matches");
const clearFiltersButton = document.getElementById("clear-filters");
const reviewGrid = document.getElementById("review-grid");

const USERNAME_FORMAT = /^[a-z0-9_]{3,20}$/; // same rule as supabase/schema.sql

// Whose profile? From the address: profile.html?u=grey_40 (usernames are lowercase).
const requestedUsername = (new URLSearchParams(window.location.search).get("u") || "").trim().toLowerCase();

// Which tab: profile.html?u=grey_40&tab=lists shows the Lists tab (also
// "followers" and "following"). Anything else means Reviews.
const TABS = ["reviews", "lists", "followers", "following"];
const tabInAddress = new URLSearchParams(window.location.search).get("tab");
let currentTab = TABS.includes(tabInAddress) ? tabInAddress : "reviews";
const profileTabs = document.getElementById("profile-tabs");
const reviewsPanel = document.getElementById("reviews-panel");
const listsPanel = document.getElementById("lists-panel");
const SORT_OPTIONS = ["recent", "highest", "lowest", "artist", "year"];

// Every possible rating: 0.5, 1, 1.5 ... 5.
const HALF_STEPS = [];
for (let step = 0.5; step <= 5; step += 0.5) {
  HALF_STEPS.push(step);
}


/* ---------- 2. State ----------
   profileUser: the profiles row being shown ({ id, username, display_name, created_at }).
   allReviews: every saved review, as a list.
   view: the current sort and filters. It's read from the address on load and
   written back to the address whenever it changes, so refresh and Back keep it. */
let profileUser = null;
let allReviews = [];
let view = readViewFromAddress();

// profile.html?u=grey_40&sort=highest&liked=1&min=3.5&q=beatles
function readViewFromAddress() {
  const params = new URLSearchParams(window.location.search);
  const sort = params.get("sort");
  const min = Number(params.get("min"));
  return {
    // Anything unexpected in the address falls back to the default.
    sort: SORT_OPTIONS.includes(sort) ? sort : "recent",
    likedOnly: params.get("liked") === "1",
    minRating: HALF_STEPS.includes(min) ? min : 0,
    text: params.get("q") || "",
  };
}

// The username always stays in the address; sort and filters only when they're
// not the default. replaceState changes the address without reloading or adding a Back step.
function saveViewToAddress() {
  const params = new URLSearchParams();
  params.set("u", profileUser ? profileUser.username : requestedUsername);
  if (currentTab !== "reviews") params.set("tab", currentTab);
  if (view.sort !== "recent") params.set("sort", view.sort);
  if (view.likedOnly) params.set("liked", "1");
  if (view.minRating > 0) params.set("min", view.minRating);
  if (view.text) params.set("q", view.text);
  history.replaceState(null, "", "?" + params.toString());
}

// Make the controls match the view (on load, and after "Clear filters").
function showViewInControls() {
  sortSelect.value = view.sort;
  minRatingSelect.value = String(view.minRating);
  likedOnlyBox.checked = view.likedOnly;
  filterText.value = view.text;
}


/* ---------- 3. Reading the reviews ----------
   accountReviews: the object loadReviewsForUser() returned ({ albumId: review }),
   kept so the "add reviews from this browser" bar can compare against it.
   Object.values turns { id1: review1, id2: review2 } into [review1, review2]. */
let accountReviews = {};

function toList(reviewsObject) {
  return Object.values(reviewsObject).filter(function (review) {
    return review !== null && typeof review === "object" &&
           Boolean(review.albumId) && typeof review.rating === "number";
  });
}


/* ---------- 4. Stats and histogram (always for ALL reviews) ----------
   An album can be in your list with no rating (just a heart or a written review),
   stored as rating 0. Those count as albums, but not toward the average or histogram. */
function showStats(reviews) {
  let ratingTotal = 0;
  let ratedCount = 0;
  let likedCount = 0;
  for (const review of reviews) {
    if (review.rating > 0) {
      ratingTotal += review.rating;
      ratedCount += 1;
    }
    if (review.liked) {
      likedCount += 1;
    }
  }
  statCount.textContent = reviews.length;
  // toFixed(1) rounds to one decimal place and always shows it: 4 → "4.0", 3.75 → "3.8".
  statAverage.textContent = ratedCount === 0 ? "–" : (ratingTotal / ratedCount).toFixed(1) + " ★";
  statLiked.textContent = likedCount;
}

// One bar per half star (countRatings and fillHistogram are in reviews.js,
// shared with the album page). Unrated reviews (rating 0) aren't counted.
function showHistogram(reviews) {
  const ratings = reviews.map(function (review) { return review.rating; });
  fillHistogram(histogram, countRatings(ratings), "album");
}


/* ---------- 5. Filtering and sorting ---------- */

// Lowercase and remove accents, so "debi" matches "DeBÍ".
// normalize("NFD") splits "Í" into "I" + an accent mark; the replace removes the marks.
function simplifyText(text) {
  return String(text || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
}

function matchesFilters(review) {
  if (view.likedOnly && !review.liked) return false;
  if (review.rating < view.minRating) return false;
  if (view.text) {
    const searchable = simplifyText(fixCapitalization(review.title || "") + " " + (review.artist || ""));
    if (!searchable.includes(simplifyText(view.text.trim()))) return false;
  }
  return true;
}

// Compares text A–Z, ignoring capitals and accents.
function compareText(a, b) {
  return String(a || "").localeCompare(String(b || ""), undefined, { sensitivity: "base" });
}

// For Artist A–Z, ignore a leading "The", like music apps do: "The Beatles" sorts under B.
function artistSortName(artist) {
  return String(artist || "").replace(/^the\s+/i, ""); // ^ = start, \s+ = spaces, i = any capitals
}

// Albums with no rating go after rated ones (used by the Highest/Lowest sorts).
function compareUnratedLast(a, b) {
  const aUnrated = a.rating === 0 ? 1 : 0;
  const bUnrated = b.rating === 0 ? 1 : 0;
  return aUnrated - bUnrated;
}

// A sort "compare function" gets two reviews and returns a negative number if
// a should come first, positive if b should, or 0 if it doesn't matter.
// "x || y" means: use x, but if it's 0 (a tie), use y instead.
function compareReviews(a, b) {
  const newestFirst = String(b.savedAt).localeCompare(String(a.savedAt)); // dates in ISO text sort correctly
  switch (view.sort) {
    case "highest":
      return compareUnratedLast(a, b) || b.rating - a.rating || newestFirst;
    case "lowest":
      return compareUnratedLast(a, b) || a.rating - b.rating || newestFirst;
    case "artist":
      return compareText(artistSortName(a.artist), artistSortName(b.artist)) || compareText(a.title, b.title);
    case "year": {
      const yearA = a.year || "";
      const yearB = b.year || "";
      if (yearA !== yearB) {
        if (!yearA) return 1;  // no year: goes last
        if (!yearB) return -1;
        return yearB.localeCompare(yearA); // newest year first
      }
      return compareText(a.artist, b.artist) || compareText(a.title, b.title);
    }
    default: // "recent"
      return newestFirst;
  }
}


/* ---------- 6. Building a review card ---------- */

// One card:
//   <article class="review-card">
//     <a class="review-card-cover"> cover </a>
//     <div class="review-card-info"> title (link), artist, year, stars + heart, text, date </div>
//   </article>
function createReviewCard(review) {
  const albumAddress = "album.html?" + new URLSearchParams({ id: review.albumId });
  const title = fixCapitalization(review.title || "Untitled");

  const card = document.createElement("article");
  card.className = "review-card";

  // The cover links to the album page too. tabIndex -1 and aria-hidden keep it out of
  // the Tab order and screen readers, since the title link right below goes to the same place.
  const coverLink = document.createElement("a");
  coverLink.className = "review-card-cover";
  coverLink.href = albumAddress;
  coverLink.tabIndex = -1;
  coverLink.setAttribute("aria-hidden", "true");
  const cover = createCoverFromUrl(review.coverUrl, "Cover of " + title); // musicbrainz.js
  if (cover.tagName === "IMG") {
    cover.loading = "lazy";
  }
  coverLink.append(cover);

  const info = document.createElement("div");
  info.className = "review-card-info";

  const heading = document.createElement("h3");
  heading.className = "album-title";
  const titleLink = document.createElement("a");
  titleLink.className = "review-card-title-link";
  titleLink.href = albumAddress;
  titleLink.textContent = title;
  heading.append(titleLink);

  const artist = document.createElement("p");
  artist.className = "album-artist";
  artist.textContent = review.artist || "Unknown artist";
  info.append(heading, artist);

  if (review.year) {
    const year = document.createElement("p");
    year.className = "album-year";
    year.textContent = review.year;
    info.append(year);
  }

  // Stars (if rated) and the heart (if liked). An album with neither has no row.
  const ratingRow = document.createElement("div");
  ratingRow.className = "review-card-rating";
  if (review.rating > 0) {
    ratingRow.append(createStarDisplay(review.rating)); // reviews.js, same stars as the album page
  }
  if (review.liked) {
    const heart = document.createElement("span");
    heart.className = "review-card-heart";
    heart.textContent = "♥";
    heart.setAttribute("role", "img");
    heart.setAttribute("aria-label", "Liked");
    ratingRow.append(heart);
  }
  if (ratingRow.children.length > 0) {
    info.append(ratingRow);
  }

  const text = createReviewText(review.text); // reviews.js
  if (text) {
    info.append(text);
  }

  const date = document.createElement("p");
  date.className = "review-card-date";
  date.textContent = "Reviewed " + formatReviewDate(review.savedAt); // reviews.js
  info.append(date);

  card.append(coverLink, info);
  return card;
}


/* ---------- 7. Drawing the list ---------- */
function render() {
  // filter() makes a new list, so sorting it doesn't reorder allReviews.
  const shown = allReviews.filter(matchesFilters).sort(compareReviews);

  reviewGrid.innerHTML = "";
  for (const review of shown) {
    reviewGrid.append(createReviewCard(review));
  }

  noMatches.hidden = shown.length > 0;
  if (shown.length === 0) {
    resultsCount.textContent = "";
  } else if (shown.length === allReviews.length) {
    resultsCount.textContent = shown.length + (shown.length === 1 ? " review" : " reviews");
  } else {
    resultsCount.textContent = `Showing ${shown.length} of ${allReviews.length} reviews`;
  }
}

// Called whenever a control changes.
function onViewChanged() {
  saveViewToAddress();
  render();
}


/* ---------- 8. Controls ---------- */

// Fill the rating filter: "Any rating", "0.5★ and up" ... "5★ only".
function fillMinRatingOptions() {
  minRatingSelect.append(new Option("Any rating", "0")); // new Option(text, value) makes an <option>
  for (const step of HALF_STEPS) {
    const label = step === 5 ? "5★ only" : step + "★ and up";
    minRatingSelect.append(new Option(label, String(step)));
  }
}

// "change" fires when you pick a different option or tick the box.
sortSelect.addEventListener("change", function () {
  view.sort = sortSelect.value;
  onViewChanged();
});

minRatingSelect.addEventListener("change", function () {
  view.minRating = Number(minRatingSelect.value);
  onViewChanged();
});

likedOnlyBox.addEventListener("change", function () {
  view.likedOnly = likedOnlyBox.checked;
  onViewChanged();
});

// "input" fires on every keystroke, so the list filters as you type.
filterText.addEventListener("input", function () {
  view.text = filterText.value;
  onViewChanged();
});

// Clears the filters but keeps the sort.
clearFiltersButton.addEventListener("click", function () {
  view.likedOnly = false;
  view.minRating = 0;
  view.text = "";
  showViewInControls();
  onViewChanged();
});


/* ---------- 8b. The profile's header ---------- */

// "Nov 2026"-style "member since" date.
function formatMemberSince(isoText) {
  return new Date(isoText).toLocaleDateString("en-US", { month: "long", year: "numeric" });
}

function showProfileHeader() {
  const username = profileUser.username;
  const displayName = profileUser.display_name;
  profileAvatar.textContent = username.charAt(0).toUpperCase();
  profileName.textContent = displayName || "@" + username;
  profileMeta.textContent = (displayName ? "@" + username + " · " : "") + "Member since " + formatMemberSince(profileUser.created_at);
  profileHeader.hidden = false;
  document.title = "@" + username + " — Flipside";
}

function showNotFound() {
  hideEverything();
  setStatus("");
  notFound.hidden = false;
  document.getElementById("not-found-text").textContent = USERNAME_FORMAT.test(requestedUsername)
    ? `Nobody on Flipside goes by @${requestedUsername}. Check the spelling, or the link may be out of date.`
    : "That link doesn't contain a valid username.";
  document.title = "User not found — Flipside";
}

// Is the profile on screen the signed-in user's own?
function isMyProfile() {
  return Boolean(currentUser && profileUser && currentUser.id === profileUser.id);
}


/* ---------- 8c. Tabs: Reviews | Lists | Followers | Following ---------- */

// Marks the current tab as selected and shows only its panel.
// Each tab's button is "tab-<name>" and its panel "<name>-panel".
function drawTabs() {
  for (const tab of TABS) {
    document.getElementById("tab-" + tab).setAttribute("aria-selected", String(tab === currentTab));
    document.getElementById(tab + "-panel").hidden = tab !== currentTab;
  }
}

function showTab(tab) {
  currentTab = tab;
  drawTabs();
  saveViewToAddress();
  if (tab === "lists") {
    loadListsPanel();
  }
}

for (const tab of TABS) {
  document.getElementById("tab-" + tab).addEventListener("click", function () { showTab(tab); });
}

async function loadListsPanel() {
  const status = document.getElementById("lists-status");
  const cards = document.getElementById("list-cards");
  document.getElementById("new-list-form").hidden = !isMyProfile();
  status.textContent = "Loading lists...";
  status.classList.remove("error");
  const lists = await loadListsForUser(profileUser.id); // lists.js (private ones only if they're yours)
  cards.replaceChildren();
  if (lists === null) {
    status.textContent = "The lists couldn't be loaded. " + lastListsError;
    status.classList.add("error");
    return;
  }
  status.textContent = lists.length > 0 ? "" : (isMyProfile()
    ? "You haven't made any lists yet. Make one above, or from any album page."
    : `@${profileUser.username} hasn't made any public lists yet.`);
  for (const list of lists) {
    cards.append(createListCard(list)); // lists.js
  }
}

// New list (your own profile): create it, then open it.
document.getElementById("new-list-form").addEventListener("submit", async function (event) {
  event.preventDefault();
  const message = document.getElementById("new-list-message");
  const title = document.getElementById("new-list-title").value.trim();
  if (!title) return;
  message.textContent = "Creating...";
  message.className = "form-message";
  const list = await createList({ // lists.js
    title: title,
    isRanked: document.getElementById("new-list-ranked").checked,
    isPublic: document.getElementById("new-list-public").checked,
  });
  if (list) {
    window.location.href = getListHref(list.id);
  } else {
    message.textContent = "Not created. " + lastListsError;
    message.className = "form-message error";
  }
});


/* ---------- 9. Reviews saved in this browser before accounts ----------
   If there are any that aren't in your account yet, show a bar offering to add
   them. Adding them copies them; the browser copy is never changed or deleted. */
function showImportBar() {
  const local = loadLocalReviews(); // reviews.js, read-only
  const plan = local ? planImport(local, accountReviews) : null;
  const count = plan ? plan.add.length + plan.update.length : 0;
  importBar.hidden = count === 0;
  if (count > 0) {
    const one = count === 1;
    importText.textContent = `This browser has ${count} ${one ? "review" : "reviews"} from before you had an account ` +
                             `that ${one ? "isn't" : "aren't"} in your account yet. The copy in this browser stays as a backup.`;
  }
}

importButton.addEventListener("click", async function () {
  importButton.disabled = true;
  importButton.textContent = "Adding...";
  const result = await importLocalReviews(); // reviews.js (only offered on your own profile)
  importButton.disabled = false;
  importButton.textContent = "Add them to my account";
  if (result === null) {
    importMessage.textContent = "Couldn't add them. " + lastReviewsError;
    importMessage.className = "form-message error";
    return;
  }
  await loadPage();
  importMessage.textContent = `Added ${result.added + result.updated} ✓`;
  importMessage.className = "form-message success";
});


/* ---------- 9b. Following: Follow button, counts, Followers / Following tabs ---------- */

const followArea = document.getElementById("follow-area");
const followButton = document.getElementById("follow-button");
const followLoginLink = document.getElementById("follow-login-link");
const followMessage = document.getElementById("follow-message");
const followCounts = document.getElementById("follow-counts");

let followers = [];       // people who follow this profile: [{ id, username, displayName }]
let following = [];       // people this profile follows
let followBusy = false;   // true while a follow/unfollow is being saved

// Do I (the signed-in user) follow the person whose profile this is?
function iFollowThem() {
  return Boolean(currentUser) && followers.some(function (person) { return person.id === currentUser.id; });
}

// "1 follower · 8 following", and the Follow button's look.
function drawFollowState() {
  document.getElementById("followers-count").textContent =
    followers.length + (followers.length === 1 ? " follower" : " followers");
  document.getElementById("following-count").textContent = following.length + " following";
  followCounts.hidden = false;

  // Your own profile: no button. Signed out: "Log in to follow".
  followArea.hidden = isMyProfile();
  followLoginLink.hidden = Boolean(currentUser);
  followLoginLink.href = "login.html?" + new URLSearchParams({ next: getProfileHref(profileUser.username) }); // auth.js
  followButton.hidden = !currentUser;
  const on = iFollowThem();
  followButton.textContent = on ? "Following ✓" : "Follow";
  followButton.setAttribute("aria-pressed", String(on)); // screen readers: a toggle that's on/off
  followButton.classList.toggle("button-primary", !on);
  followButton.classList.toggle("button-plain", on);
  followButton.title = on ? "Click to unfollow" : "";
}

// Fills one of the two people tabs.
function drawPeople(listElement, statusElement, people, emptyText) {
  listElement.replaceChildren();
  for (const person of people) {
    listElement.append(createPersonRow(person)); // follows.js
  }
  statusElement.textContent = people.length === 0 ? emptyText : "";
  statusElement.classList.remove("error");
}

function drawPeopleTabs() {
  const name = "@" + profileUser.username;
  drawPeople(document.getElementById("followers-list"), document.getElementById("followers-status"), followers,
    isMyProfile() ? "No one follows you yet." : `No one follows ${name} yet.`);
  drawPeople(document.getElementById("following-list"), document.getElementById("following-status"), following,
    isMyProfile() ? "You're not following anyone yet. Find people through the reviews on album pages." : `${name} isn't following anyone yet.`);
}

// Loads both lists (2 requests), then draws the counts, the button and the tabs.
async function loadFollowData() {
  const shownProfile = profileUser;
  const [loadedFollowers, loadedFollowing] = await Promise.all([ // both requests at once
    loadFollowers(shownProfile.id), // follows.js
    loadFollowing(shownProfile.id),
  ]);
  if (shownProfile !== profileUser) {
    return; // the page moved on while we were waiting
  }
  if (loadedFollowers === null || loadedFollowing === null) {
    followCounts.hidden = true;
    followArea.hidden = true;
    for (const id of ["followers-status", "following-status"]) {
      const status = document.getElementById(id);
      status.textContent = "This couldn't be loaded. " + lastFollowsError;
      status.classList.add("error");
    }
    return;
  }
  followers = loadedFollowers;
  following = loadedFollowing;
  drawFollowState();
  drawPeopleTabs();
}

followButton.addEventListener("click", async function () {
  if (followBusy || !profileUser) {
    return;
  }
  followBusy = true;
  followButton.disabled = true;
  const wasFollowing = iFollowThem();
  followMessage.textContent = "Saving...";
  followMessage.className = "review-message";
  const ok = wasFollowing ? await unfollowUser(profileUser.id) : await followUser(profileUser.id); // follows.js
  if (ok) {
    // Update the follower list here instead of asking the database again.
    if (wasFollowing) {
      followers = followers.filter(function (person) { return person.id !== currentUser.id; });
    } else {
      followers.unshift({ // unshift = add to the front (newest first)
        id: currentUser.id,
        username: currentProfile ? currentProfile.username || "" : "",
        displayName: currentProfile ? currentProfile.display_name || "" : "",
      });
    }
    followMessage.textContent = "";
    drawFollowState();
    drawPeopleTabs();
  } else {
    followMessage.textContent = "Not saved. " + lastFollowsError;
    followMessage.className = "review-message error";
  }
  followBusy = false;
  followButton.disabled = false;
});

document.getElementById("followers-count").addEventListener("click", function () { showTab("followers"); });
document.getElementById("following-count").addEventListener("click", function () { showTab("following"); });


/* ---------- 9c. Edit profile: your display name (your own profile only) ---------- */

const editProfileArea = document.getElementById("edit-profile-area");
const editProfileButton = document.getElementById("edit-profile-button");
const editProfileForm = document.getElementById("edit-profile-form");
const displayNameInput = document.getElementById("display-name-input");
const editProfileMessage = document.getElementById("edit-profile-message");
const DISPLAY_NAME_MAX = 50; // same limit as supabase/schema.sql

function showEditMessage(text, kind) {
  editProfileMessage.textContent = text;
  editProfileMessage.className = "form-message " + (kind || "");
}

// The button only appears on your own profile.
function drawEditProfile() {
  editProfileArea.hidden = !isMyProfile();
  if (!isMyProfile()) {
    closeEditProfile();
  }
}

function openEditProfile() {
  displayNameInput.value = profileUser.display_name || "";
  document.getElementById("display-name-hint").textContent =
    `Shown instead of @${profileUser.username} on your profile, your reviews and the feed. ` +
    `Leave it empty to show @${profileUser.username}. Your @username stays the same.`;
  showEditMessage("");
  showEditNote("");
  editProfileForm.hidden = false;
  editProfileButton.setAttribute("aria-expanded", "true");
  displayNameInput.focus();
}

function closeEditProfile() {
  editProfileForm.hidden = true;
  editProfileButton.setAttribute("aria-expanded", "false");
}

// Tidies what was typed: runs of spaces become one, spaces at the ends go.
// Returns { name } (null = no display name) or { error } with what to fix.
// The database checks the same rules (display_name_format in schema.sql).
function cleanDisplayName(text) {
  const name = text.replace(/\s+/g, " ").trim();
  if (name === "") {
    return { name: null };
  }
  if (name.startsWith("@")) {
    return { error: "A display name can't start with @ (that's how usernames look, so it could be mistaken for someone else)." };
  }
  if (/[\u0000-\u001f\u007f-\u009f]/.test(name)) { // invisible "control" characters
    return { error: "That name contains hidden characters. Try typing it again." };
  }
  if (name.length > DISPLAY_NAME_MAX) {
    return { error: `Keep it to ${DISPLAY_NAME_MAX} characters or fewer.` };
  }
  return { name: name };
}

editProfileButton.addEventListener("click", function () {
  if (editProfileForm.hidden) {
    openEditProfile();
  } else {
    closeEditProfile();
  }
});

document.getElementById("cancel-edit-profile").addEventListener("click", function () {
  closeEditProfile();
  editProfileButton.focus();
});

editProfileForm.addEventListener("submit", async function (event) {
  event.preventDefault();
  const cleaned = cleanDisplayName(displayNameInput.value);
  if (cleaned.error) {
    showEditMessage(cleaned.error, "error");
    return;
  }
  showEditMessage("Saving...");
  // .select().single() asks for the saved row back: if Row Level Security
  // refused (not your profile), no row comes back and that counts as an error.
  const { data, error, status } = await supabaseClient.from("profiles")
    .update({ display_name: cleaned.name })
    .eq("id", currentUser.id)
    .select("display_name")
    .single();
  if (error) {
    showEditMessage("Not saved. " + describeDatabaseError(error, status), "error"); // reviews.js
    return;
  }
  profileUser.display_name = data.display_name;
  showProfileHeader();  // the big name at the top changes right away
  refreshProfile();     // auth.js: keeps currentProfile up to date for other code
  closeEditProfile();
  setStatus("");
  editProfileButton.focus();
  showEditNote("Saved ✓");
});

// A short "Saved ✓" next to the Edit profile button (cleared when the form opens again).
function showEditNote(text) {
  document.getElementById("edit-profile-note").textContent = text;
}


/* ---------- 9d. Four favorites ----------
   A row of up to four covers under the profile's header, in the owner's order.
   Your own profile also gets an editor: your favorites with ↑ ↓ × buttons, and
   a search box (the same search as the search page, from album-search.js) to
   add albums. Every change saves the whole new list at once with
   saveFavorites() (favorites.js). If saving fails, the old list stays. */

const favoritesSection = document.getElementById("favorites");
const favoritesRow = document.getElementById("favorites-row");
const favoritesStatus = document.getElementById("favorites-status");
const editFavoritesButton = document.getElementById("edit-favorites-button");
const favoritesEditor = document.getElementById("favorites-editor");
const favoritesEditList = document.getElementById("favorites-edit-list");
const favoritesFullNote = document.getElementById("favorites-full-note");
const favoritesSearchForm = document.getElementById("favorites-search-form");
const favoritesSearchInput = document.getElementById("favorites-search-input");
const favoritesSearchButton = favoritesSearchForm.querySelector("button");
const favoritesSearchStatus = document.getElementById("favorites-search-status");
const favoritesResults = document.getElementById("favorites-results");
const favoritesMessage = document.getElementById("favorites-message");
const FAVORITES_RESULTS_SHOWN = 8; // search results in the editor
const APPLE_WAIT_MS = 1500;        // adding an album waits this long, at most, for Apple's capitals

let favorites = [];               // this profile's favorites, in order: [{ albumId, title, artist, year, coverUrl }]
let favoritesBusy = false;        // true while a change is being saved
let favoritesSearching = false;   // true while a search is running
let favoritesSearchResults = [];  // the MusicBrainz albums found by the last search

function albumAddress(albumId) {
  return "album.html?" + new URLSearchParams({ id: albumId });
}

function showFavoritesMessage(text, kind) {
  favoritesMessage.textContent = text;
  favoritesMessage.className = "review-message" + (kind ? " " + kind : "");
}

// One favorite in the row: cover, title and artist, linking to the album page.
function createFavoriteTile(album) {
  const item = document.createElement("li");
  item.className = "favorite";
  const link = document.createElement("a");
  link.className = "favorite-link";
  link.href = albumAddress(album.albumId);
  const cover = createCoverFromUrl(album.coverUrl, ""); // musicbrainz.js; "" because the title below says what it is
  const title = document.createElement("p");
  title.className = "favorite-title";
  title.textContent = fixCapitalization(album.title);
  const artist = document.createElement("p");
  artist.className = "favorite-artist";
  artist.textContent = album.artist;
  link.append(cover, title, artist);
  item.append(link);
  return item;
}

// An empty slot (your own profile only): a "+" that opens the editor's search.
function createEmptySlot() {
  const item = document.createElement("li");
  item.className = "favorite";
  const button = document.createElement("button");
  button.type = "button";
  button.className = "favorite-empty";
  button.textContent = "+";
  button.setAttribute("aria-label", "Add a favorite album");
  button.addEventListener("click", function () { openFavoritesEditor(true); });
  item.append(button);
  return item;
}

// Draws the row: the favorites, plus "+" slots up to four on your own profile.
// Visitors don't see a section at all if there are no favorites.
function drawFavoritesRow() {
  const mine = isMyProfile();
  favoritesRow.replaceChildren();
  for (const album of favorites) {
    favoritesRow.append(createFavoriteTile(album));
  }
  if (mine) {
    for (let slot = favorites.length; slot < FAVORITES_MAX; slot++) {
      favoritesRow.append(createEmptySlot());
    }
  }
  favoritesSection.hidden = !mine && favorites.length === 0;
  editFavoritesButton.hidden = !mine;
  favoritesStatus.classList.remove("error");
  favoritesStatus.textContent = mine && favorites.length === 0
    ? "Pick up to four albums that say the most about your taste."
    : "";
}

async function loadFavoritesSection() {
  const loaded = await loadFavorites(profileUser.id); // favorites.js
  if (loaded === null) {
    favorites = [];
    closeFavoritesEditor(false);
    if (isMyProfile()) {
      // Tell the owner; visitors simply don't see the section.
      favoritesRow.replaceChildren();
      editFavoritesButton.hidden = true;
      favoritesStatus.textContent = "Your favorites couldn't be loaded. " + lastFavoritesError;
      favoritesStatus.classList.add("error");
      favoritesSection.hidden = false;
    } else {
      console.warn("Favorites not shown:", lastFavoritesError);
      favoritesSection.hidden = true;
    }
    return;
  }
  favorites = loaded;
  drawFavoritesRow();
  if (!isMyProfile()) {
    closeFavoritesEditor(false); // e.g. you logged out while editing
  } else if (!favoritesEditor.hidden) {
    drawFavoritesEditor();
  }
}

// ----- The editor (your own profile) -----

function openFavoritesEditor(focusSearch) {
  favoritesEditor.hidden = false;
  editFavoritesButton.setAttribute("aria-expanded", "true");
  showFavoritesMessage("", "");
  drawFavoritesEditor();
  if (focusSearch && favorites.length < FAVORITES_MAX) {
    favoritesSearchInput.focus();
  }
}

function closeFavoritesEditor(returnFocus) {
  favoritesEditor.hidden = true;
  editFavoritesButton.setAttribute("aria-expanded", "false");
  if (returnFocus) {
    editFavoritesButton.focus();
  }
}

// A small ↑ / ↓ / × button (same look as the ones on ranked lists).
function createToolButton(symbol, label, action, albumId, disabled, onClick) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "list-item-button";
  button.textContent = symbol;
  button.setAttribute("aria-label", label);
  // data-* attributes: our own notes on the element, used to find this
  // button again after the list is redrawn (to put the keyboard focus back).
  button.dataset.action = action;
  button.dataset.albumId = albumId;
  button.disabled = disabled || favoritesBusy;
  button.addEventListener("click", onClick);
  return button;
}

// One favorite in the editor: small cover, "1. Title", artist, and ↑ ↓ ×.
function createFavoriteEditRow(album, index) {
  const row = document.createElement("li");
  row.className = "favorite-edit-row";
  const shownTitle = fixCapitalization(album.title);

  const text = document.createElement("div");
  text.className = "favorite-edit-text";
  const title = document.createElement("p");
  title.className = "favorite-edit-title";
  title.textContent = `${index + 1}. ${shownTitle}`;
  const artist = document.createElement("p");
  artist.className = "favorite-edit-artist";
  artist.textContent = album.artist;
  text.append(title, artist);

  const tools = document.createElement("div");
  tools.className = "list-item-tools";
  tools.append(
    createToolButton("↑", `Move ${shownTitle} up`, "up", album.albumId, index === 0,
      function () { moveFavorite(index, -1); }),
    createToolButton("↓", `Move ${shownTitle} down`, "down", album.albumId, index === favorites.length - 1,
      function () { moveFavorite(index, 1); }),
    createToolButton("×", `Remove ${shownTitle} from favorites`, "remove", album.albumId, false,
      function () { removeFavorite(index); })
  );

  row.append(createCoverFromUrl(album.coverUrl, ""), text, tools);
  return row;
}

function drawFavoritesEditor() {
  favoritesEditList.replaceChildren();
  favorites.forEach(function (album, index) {
    favoritesEditList.append(createFavoriteEditRow(album, index));
  });
  // Four already: no search box, just a note.
  const full = favorites.length >= FAVORITES_MAX;
  favoritesFullNote.hidden = !full;
  favoritesSearchForm.hidden = full;
  favoritesSearchStatus.hidden = full;
  favoritesResults.hidden = full;
  drawFavoritesResults();
}

// While a change is being saved, every button in the editor waits.
function disableFavoritesButtons() {
  for (const button of favoritesEditor.querySelectorAll(".list-item-button, .favorite-add")) {
    button.disabled = true;
  }
}

// Saves a new list of favorites. If it works, it becomes the list on screen;
// if not, the old list stays and the reason is shown. Returns true / false.
async function changeFavorites(newList) {
  favoritesBusy = true;
  disableFavoritesButtons();
  showFavoritesMessage("Saving...", "");
  const saved = await saveFavorites(newList); // favorites.js
  favoritesBusy = false;
  if (saved) {
    favorites = newList;
    showFavoritesMessage("Saved ✓", "success");
  } else {
    showFavoritesMessage("Not saved. " + lastFavoritesError, "error");
  }
  drawFavoritesRow();
  drawFavoritesEditor();
  return saved;
}

// Puts the keyboard focus on one album's ↑ / ↓ / × button after a redraw
// (the old buttons were replaced, so the focus would otherwise be lost).
function focusToolButton(albumId, actions) {
  for (const action of actions) {
    const button = favoritesEditList.querySelector(`[data-album-id="${albumId}"][data-action="${action}"]`);
    if (button && !button.disabled) {
      button.focus();
      return;
    }
  }
}

async function moveFavorite(index, step) {
  if (favoritesBusy) return;
  // slice() makes a copy, so the list on screen only changes if saving works.
  const newList = favorites.slice();
  const other = index + step;
  const moving = newList[index];
  newList[index] = newList[other];
  newList[other] = moving;
  await changeFavorites(newList);
  // Keep the focus on the album that moved: the same arrow if it can go
  // further, otherwise the other one.
  focusToolButton(moving.albumId, step < 0 ? ["up", "down"] : ["down", "up"]);
}

async function removeFavorite(index) {
  if (favoritesBusy) return;
  const removed = favorites[index];
  // filter() keeps every album except the removed one.
  const newList = favorites.filter(function (album) { return album !== removed; });
  const saved = await changeFavorites(newList);
  if (!saved) {
    focusToolButton(removed.albumId, ["remove"]);
  } else if (favorites[index]) {
    focusToolButton(favorites[index].albumId, ["remove"]); // the album that took its place
  } else if (favorites.length > 0) {
    focusToolButton(favorites[favorites.length - 1].albumId, ["remove"]);
  } else {
    favoritesSearchInput.focus();
  }
}

// ----- Searching for albums to add -----

// One search result: small cover, title, "Artist · 1997", and an Add button
// ("Added ✓" if it's already a favorite).
function createResultRow(album) {
  const row = document.createElement("li");
  row.className = "favorite-edit-row";
  const shownTitle = fixCapitalization(album.title);

  const cover = createCoverImage(album, 250); // musicbrainz.js
  cover.alt = "";
  if (cover.tagName === "IMG") cover.loading = "lazy";

  const text = document.createElement("div");
  text.className = "favorite-edit-text";
  const title = document.createElement("p");
  title.className = "favorite-edit-title";
  title.textContent = shownTitle;
  const meta = document.createElement("p");
  meta.className = "favorite-edit-artist";
  const year = (album["first-release-date"] || "").slice(0, 4);
  meta.textContent = getArtistName(album) + (year ? " · " + year : "");
  text.append(title, meta);

  const button = document.createElement("button");
  button.type = "button";
  button.className = "button button-plain favorite-add";
  const alreadyAdded = favorites.some(function (favorite) { return favorite.albumId === album.id; });
  button.textContent = alreadyAdded ? "Added ✓" : "Add";
  button.setAttribute("aria-label", alreadyAdded ? `${shownTitle} is a favorite` : `Add ${shownTitle} to favorites`);
  button.disabled = alreadyAdded || favoritesBusy || favorites.length >= FAVORITES_MAX;
  button.addEventListener("click", function () { addFavorite(album); });

  row.append(cover, text, button);
  return row;
}

function drawFavoritesResults() {
  favoritesResults.replaceChildren();
  for (const album of favoritesSearchResults) {
    favoritesResults.append(createResultRow(album));
  }
}

function setSearchStatus(text, isError) {
  favoritesSearchStatus.textContent = text;
  favoritesSearchStatus.classList.toggle("error", Boolean(isError));
}

// The same steps as the search page: every word must match; if nothing does,
// accept albums with only some of the words; then rank by match + popularity.
async function searchForFavorites(text) {
  favoritesSearching = true;
  favoritesSearchButton.disabled = true;
  favoritesSearchResults = [];
  drawFavoritesResults();
  setSearchStatus("Searching...");
  try {
    let albums = await searchAlbums(text, true); // album-search.js
    let closeMatches = false;
    if (albums.length === 0) {
      setSearchStatus("No exact matches. Looking for close matches...");
      albums = await searchAlbums(text, false);
      closeMatches = true;
    }
    if (albums.length === 0) {
      setSearchStatus(`No albums found for "${text}". Try different words.`);
      return;
    }
    favoritesSearchResults = await rankResults(albums, text, FAVORITES_RESULTS_SHOWN); // album-search.js
    setSearchStatus(closeMatches ? `No exact matches for "${text}". Here are the closest matches:` : "");
    drawFavoritesResults();
  } catch (error) {
    console.error(error);
    setSearchStatus("Sorry, the search didn't work. MusicBrainz may be busy. Wait a few seconds and try again.", true);
  } finally {
    favoritesSearching = false;
    favoritesSearchButton.disabled = false;
  }
}

async function addFavorite(album) {
  if (favoritesBusy || favorites.length >= FAVORITES_MAX) return;
  favoritesBusy = true;
  disableFavoritesButtons();
  showFavoritesMessage("Saving...", "");

  // Apple's official capitals, like on the album page (itunes.js). Wait at most
  // 1.5 seconds: Promise.race takes whichever finishes first, Apple or the timer.
  const artist = getArtistName(album);
  const apple = await Promise.race([
    fetchAppleTitles(album.id, artist, album.title),
    new Promise(function (resolve) { setTimeout(function () { resolve(null); }, APPLE_WAIT_MS); }),
  ]);
  const title = (apple && appleCapitalsFor(album.title, [apple.albumTitle])) || album.title;

  const saved = await changeFavorites(favorites.concat([{
    albumId: album.id,
    title: title,
    artist: artist,
    year: (album["first-release-date"] || "").slice(0, 4), // "" if unknown
    coverUrl: getCoverUrl(album.id, 250),                   // musicbrainz.js
  }]));
  // Next: search again, or Done once there are four.
  if (saved && favorites.length >= FAVORITES_MAX) {
    document.getElementById("close-favorites-editor").focus();
  } else {
    favoritesSearchInput.focus();
  }
}

favoritesSearchForm.addEventListener("submit", function (event) {
  event.preventDefault(); // stay on this page
  const text = favoritesSearchInput.value.trim();
  if (text === "" || favoritesSearching) return;
  searchForFavorites(text);
});

editFavoritesButton.addEventListener("click", function () {
  if (favoritesEditor.hidden) {
    openFavoritesEditor(false);
  } else {
    closeFavoritesEditor(false);
  }
});

document.getElementById("close-favorites-editor").addEventListener("click", function () {
  closeFavoritesEditor(true);
});


/* ---------- 10. Load the page ---------- */
function hideEverything() {
  profileHeader.hidden = true;
  profileTabs.hidden = true;
  listsPanel.hidden = true;
  document.getElementById("followers-panel").hidden = true;
  document.getElementById("following-panel").hidden = true;
  followCounts.hidden = true;
  followArea.hidden = true;
  editProfileArea.hidden = true;
  editProfileForm.hidden = true;
  favoritesSection.hidden = true;
  ownerNote.hidden = true;
  notFound.hidden = true;
  signedOutPanel.hidden = true;
  importBar.hidden = true;
  emptyState.hidden = true;
  statsSection.hidden = true;
  controlsSection.hidden = true;
  noMatches.hidden = true;
  resultsCount.textContent = "";
  reviewGrid.innerHTML = "";
}

function setStatus(text, isError) {
  statusMessage.textContent = text;
  statusMessage.classList.toggle("error", Boolean(isError));
}

async function loadPage() {
  await authReady; // auth.js: wait until we know who's signed in

  if (!supabaseClient) {
    hideEverything();
    setStatus("Profiles aren't available right now (the Supabase library didn't load). Try reloading the page.", true);
    return;
  }

  // No ?u= in the address: show your own profile, or ask you to log in.
  if (!requestedUsername) {
    if (currentUser && currentProfile && currentProfile.username) {
      window.location.replace("profile.html?" + new URLSearchParams({ u: currentProfile.username }));
      return;
    }
    hideEverything();
    signedOutPanel.hidden = false;
    return;
  }

  if (!USERNAME_FORMAT.test(requestedUsername)) {
    showNotFound();
    return;
  }

  // Look the username up (once; reloads after log-in/out reuse it).
  if (!profileUser) {
    setStatus("Loading profile...");
    const { data, error, status } = await supabaseClient
      .from("profiles")
      .select("id, username, display_name, created_at")
      .eq("username", requestedUsername)
      .maybeSingle(); // one row or null
    if (error) {
      hideEverything();
      setStatus("This profile couldn't be loaded. " + describeDatabaseError(error, status), true); // reviews.js
      return;
    }
    if (!data) {
      showNotFound();
      return;
    }
    profileUser = data;
  }
  showProfileHeader();
  profileTabs.hidden = false;
  drawTabs();
  if (currentTab === "lists") {
    loadListsPanel();
  }
  loadFollowData(); // section 9b: counts, Follow button, Followers / Following (not awaited: runs alongside)
  drawEditProfile(); // section 9c: "Edit profile" on your own profile
  loadFavoritesSection(); // section 9d: the four favorites (not awaited)

  if (allReviews.length === 0) {
    setStatus("Loading reviews...");
  }
  const stored = await loadReviewsForUser(profileUser.id); // reviews.js
  if (stored === null) {
    emptyState.hidden = true;
    statsSection.hidden = true;
    controlsSection.hidden = true;
    reviewGrid.innerHTML = "";
    setStatus("The reviews couldn't be loaded. " + lastReviewsError, true);
    return;
  }
  setStatus("");

  // Your own profile: say so, highlight "My reviews" in the header, and offer
  // to add reviews saved in this browser. Someone else's: none of that.
  const mine = isMyProfile();
  ownerNote.hidden = !mine;
  const myReviewsLink = document.querySelector('nav a.nav-link[href="my-reviews.html"]');
  if (myReviewsLink) {
    if (mine) myReviewsLink.setAttribute("aria-current", "page");
    else myReviewsLink.removeAttribute("aria-current");
  }

  accountReviews = stored;
  allReviews = toList(stored);
  if (mine) {
    showImportBar();
  } else {
    importBar.hidden = true;
  }

  const hasReviews = allReviews.length > 0;
  document.getElementById("empty-text").textContent = mine
    ? "You haven't reviewed any albums yet."
    : `@${profileUser.username} hasn't reviewed any albums yet.`;
  emptyState.hidden = hasReviews;
  statsSection.hidden = !hasReviews;
  controlsSection.hidden = !hasReviews;

  if (!hasReviews) {
    noMatches.hidden = true;
    resultsCount.textContent = "";
    reviewGrid.innerHTML = "";
    return;
  }

  showStats(allReviews);
  showHistogram(allReviews);
  render();
}

fillMinRatingOptions();
showViewInControls();
loadPage();

// If you edit a review on the album page and press Back, the browser may show this
// page from memory without rerunning the script. "pageshow" with persisted = true
// means that happened, so reload the reviews to show your changes.
window.addEventListener("pageshow", function (event) {
  if (event.persisted) {
    loadPage();
  }
});

// Logged in or out from the header menu (or another tab): reload the list.
document.addEventListener("authchange", function () {
  allReviews = [];
  loadPage();
});
