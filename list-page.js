/* ============================================================
   list-page.js — one album list (list.html?id=<list id>).
   Loads the list, its owner and its albums with loadList() (lists.js) and shows
   them. The list's owner also gets: Edit (title, description, ranked, public),
   Delete, ↑ / ↓ to reorder a ranked list, and × to remove an album.
   User-typed text (titles, descriptions, usernames) goes in with textContent.
   ============================================================ */

const statusMessage = document.getElementById("status-message");
const notFound = document.getElementById("list-not-found");
const listView = document.getElementById("list-view");
const ownerTools = document.getElementById("list-owner-tools");
const ownerMessage = document.getElementById("owner-message");
const editForm = document.getElementById("list-edit-form");
const deleteConfirm = document.getElementById("delete-list-confirm");
const itemsList = document.getElementById("list-items");
const emptyNote = document.getElementById("list-empty");

const listId = new URLSearchParams(window.location.search).get("id") || "";
const UUID_FORMAT = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// State: what's on screen.
let shownList = null;   // { id, userId, title, description, isRanked, isPublic, updatedAt }
let shownOwner = null;  // { username, display_name }
let shownItems = [];    // albums, in order
let busy = false;       // true while a change is being saved (buttons ignore clicks)

function isMine() {
  return Boolean(currentUser && shownList && currentUser.id === shownList.userId);
}

function setStatus(text, isError) {
  statusMessage.textContent = text;
  statusMessage.classList.toggle("error", Boolean(isError));
}

function showOwnerMessage(text, kind) {
  ownerMessage.textContent = text;
  ownerMessage.className = "review-message " + (kind || "");
}


/* ---------- Drawing ---------- */

function drawHeader() {
  const byline = document.getElementById("list-byline");
  byline.replaceChildren();
  if (shownOwner && shownOwner.username) {
    byline.append("A list by ", createProfileLink(shownOwner.username)); // auth.js
  }
  document.getElementById("list-title").textContent = shownList.title;
  document.title = shownList.title + " — Flipside";

  const meta = [];
  if (shownList.isRanked) meta.push("Ranked");
  if (!shownList.isPublic) meta.push("Private (only you can see it)");
  meta.push(shownItems.length + (shownItems.length === 1 ? " album" : " albums"));
  meta.push("Updated " + formatReviewDate(shownList.updatedAt)); // reviews.js
  document.getElementById("list-meta").textContent = meta.join(" · ");

  const description = document.getElementById("list-description");
  description.textContent = shownList.description;
  description.hidden = !shownList.description;

  ownerTools.hidden = !isMine();
}

// One album in the list: rank number (ranked lists), cover, title, artist, year,
// and for the owner: ↑ ↓ (ranked) and ×.
function createItemCard(item, index) {
  const card = document.createElement("li");
  card.className = "list-item";
  const address = "album.html?" + new URLSearchParams({ id: item.albumId });
  const title = fixCapitalization(item.title); // musicbrainz.js

  if (shownList.isRanked) {
    const rank = document.createElement("span");
    rank.className = "list-rank";
    rank.textContent = index + 1;
    card.append(rank);
  }

  const coverLink = document.createElement("a");
  coverLink.className = "review-card-cover";
  coverLink.href = address;
  coverLink.tabIndex = -1;                     // the title link below goes to the same place
  coverLink.setAttribute("aria-hidden", "true");
  const cover = createCoverFromUrl(item.coverUrl, "Cover of " + title); // musicbrainz.js
  if (cover.tagName === "IMG") cover.loading = "lazy";
  coverLink.append(cover);

  const heading = document.createElement("h3");
  heading.className = "album-title";
  const titleLink = document.createElement("a");
  titleLink.className = "review-card-title-link";
  titleLink.href = address;
  titleLink.textContent = title;
  heading.append(titleLink);

  const artist = document.createElement("p");
  artist.className = "album-artist";
  artist.textContent = item.artist;
  card.append(coverLink, heading, artist);

  if (item.year) {
    const year = document.createElement("p");
    year.className = "album-year";
    year.textContent = item.year;
    card.append(year);
  }

  if (isMine()) {
    const tools = document.createElement("div");
    tools.className = "list-item-tools";
    if (shownList.isRanked) {
      tools.append(
        itemButton("↑", `Move ${title} up`, index === 0, function () { moveItem(index, -1); }),
        itemButton("↓", `Move ${title} down`, index === shownItems.length - 1, function () { moveItem(index, 1); })
      );
    }
    tools.append(itemButton("×", `Remove ${title} from this list`, false, function () { removeItem(item); }));
    card.append(tools);
  }
  return card;
}

function itemButton(symbol, label, disabled, onClick) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "list-item-button";
  button.textContent = symbol;
  button.setAttribute("aria-label", label);
  button.title = label;
  button.disabled = disabled;
  button.addEventListener("click", onClick);
  return button;
}

function drawItems() {
  itemsList.replaceChildren();
  shownItems.forEach(function (item, index) {
    itemsList.append(createItemCard(item, index));
  });
  emptyNote.hidden = shownItems.length > 0;
  emptyNote.textContent = isMine()
    ? "No albums yet. Open any album and use “Add to list”."
    : "This list is empty.";
  itemsList.classList.toggle("ranked", shownList.isRanked);
}

function drawAll() {
  drawHeader();
  drawItems();
}


/* ---------- Owner changes ---------- */

async function moveItem(index, direction) {
  const other = index + direction;
  if (busy || other < 0 || other >= shownItems.length) return;
  busy = true;
  showOwnerMessage("Saving...");
  const a = shownItems[index];
  const b = shownItems[other];
  if (await swapListItems(a, b)) { // lists.js
    // Swap them here too (positions and places), then redraw.
    const position = a.position;
    a.position = b.position;
    b.position = position;
    shownItems[index] = b;
    shownItems[other] = a;
    showOwnerMessage("Saved ✓", "success");
    drawItems();
    // Keep keyboard focus on the moved album's same button.
    const buttons = itemsList.children[other].querySelectorAll(".list-item-button");
    const button = buttons[direction < 0 ? 0 : 1];
    if (button && !button.disabled) button.focus();
  } else {
    showOwnerMessage("Not saved. " + lastListsError, "error");
  }
  busy = false;
}

async function removeItem(item) {
  if (busy) return;
  busy = true;
  showOwnerMessage("Removing...");
  if (await removeAlbumFromList(shownList.id, item.albumId)) { // lists.js
    shownItems = shownItems.filter(function (other) { return other !== item; });
    showOwnerMessage("Removed ✓", "success");
    drawAll();
  } else {
    showOwnerMessage("Not removed. " + lastListsError, "error");
  }
  busy = false;
}

document.getElementById("edit-list-button").addEventListener("click", function () {
  document.getElementById("edit-title").value = shownList.title;
  document.getElementById("edit-description").value = shownList.description;
  document.getElementById("edit-ranked").checked = shownList.isRanked;
  document.getElementById("edit-public").checked = shownList.isPublic;
  document.getElementById("edit-message").textContent = "";
  editForm.hidden = false;
  deleteConfirm.hidden = true;
  document.getElementById("edit-title").focus();
});

document.getElementById("cancel-edit-button").addEventListener("click", function () {
  editForm.hidden = true;
});

editForm.addEventListener("submit", async function (event) {
  event.preventDefault();
  const message = document.getElementById("edit-message");
  const changes = {
    title: document.getElementById("edit-title").value.trim(),
    description: document.getElementById("edit-description").value.trim(),
    isRanked: document.getElementById("edit-ranked").checked,
    isPublic: document.getElementById("edit-public").checked,
  };
  if (!changes.title) {
    message.textContent = "Give the list a title.";
    message.className = "form-message error";
    return;
  }
  message.textContent = "Saving...";
  message.className = "form-message";
  if (await updateList(shownList.id, changes)) { // lists.js
    Object.assign(shownList, changes, { updatedAt: new Date().toISOString() });
    editForm.hidden = true;
    showOwnerMessage("Saved ✓", "success");
    drawAll();
  } else {
    message.textContent = "Not saved. " + lastListsError;
    message.className = "form-message error";
  }
});

document.getElementById("delete-list-button").addEventListener("click", function () {
  deleteConfirm.hidden = false;
  editForm.hidden = true;
  document.getElementById("cancel-delete-list").focus();
});

document.getElementById("cancel-delete-list").addEventListener("click", function () {
  deleteConfirm.hidden = true;
});

document.getElementById("confirm-delete-list").addEventListener("click", async function () {
  deleteConfirm.hidden = true;
  showOwnerMessage("Deleting...");
  if (await deleteList(shownList.id)) { // lists.js
    // Back to your profile's Lists tab (or My reviews if there's no username yet).
    const back = currentProfile && currentProfile.username
      ? getProfileHref(currentProfile.username) + "&tab=lists" // auth.js
      : "my-reviews.html";
    window.location.replace(back);
  } else {
    showOwnerMessage("Not deleted. " + lastListsError, "error");
  }
});


/* ---------- Load ---------- */

async function loadPage() {
  await authReady; // auth.js: private lists only load for their owner
  if (!UUID_FORMAT.test(listId)) {
    setStatus("");
    notFound.hidden = false;
    document.title = "List not found — Flipside";
    return;
  }
  const result = await loadList(listId); // lists.js
  if (result === null) {
    setStatus("This list couldn't be loaded. " + lastListsError, true);
    return;
  }
  if (result === "not-found") {
    setStatus("");
    listView.hidden = true;
    notFound.hidden = false;
    document.title = "List not found — Flipside";
    return;
  }
  setStatus("");
  shownList = result.list;
  shownOwner = result.owner;
  shownItems = result.items;
  notFound.hidden = true;
  listView.hidden = false;
  drawAll();
}

loadPage();

// Logged in or out: owner tools appear/disappear, and a private list may become
// visible or hidden, so load again.
document.addEventListener("authchange", loadPage);
