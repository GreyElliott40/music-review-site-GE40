/* ============================================================
   lists.js — album lists ("Top 10 albums of 2025"), shared by the album page
   ("Add to list"), the list page (list.html) and profiles (the Lists tab).
   Load it after reviews.js (it uses describeDatabaseError and requireSignedIn).

   Tables (supabase/schema.sql):
     lists       id, user_id, title, description, is_ranked, is_public, created_at, updated_at
     list_items  id, list_id, album_id, title, artist, year, cover_url, position, added_at
   Private lists (is_public = false) and their albums are only visible to their
   owner: the database's Row Level Security hides them from everyone else, so a
   private list simply comes back as "not found" for other people.
   Each function returns null / false when it fails, with the reason in
   lastListsError.
   ============================================================ */

const LIST_COLUMNS = "id, user_id, title, description, is_ranked, is_public, created_at, updated_at";
const ITEM_COLUMNS = "id, list_id, album_id, title, artist, year, cover_url, position, added_at";
const LIST_TITLE_MAX = 100;
const LIST_DESCRIPTION_MAX = 1000;
const LIST_MAX_ALBUMS = 100;

let lastListsError = "";

function listsFailed(error, status) {
  console.error("Lists:", error);
  lastListsError = describeDatabaseError(error, status); // reviews.js
}

// Database row → list for the page.
function rowToList(row) {
  return {
    id: row.id,
    userId: row.user_id,
    title: row.title,
    description: row.description || "",
    isRanked: row.is_ranked,
    isPublic: row.is_public,
    updatedAt: row.updated_at,
  };
}

// Database row → list item for the page (same album fields as a review).
function rowToItem(row) {
  return {
    id: row.id,
    listId: row.list_id,
    albumId: row.album_id,
    title: row.title,
    artist: row.artist,
    year: row.year || "",
    coverUrl: row.cover_url || "",
    position: row.position,
  };
}

// "list.html?id=..." for a list.
function getListHref(listId) {
  return "list.html?" + new URLSearchParams({ id: listId });
}


/* ---------- Reading ---------- */

// Someone's lists, newest change first, each with itemCount and up to 4 cover
// addresses (for the little cover strip). Private lists only come back for
// their owner. Returns a list (array) or null.
async function loadListsForUser(userId) {
  if (!supabaseClient) {
    lastListsError = "The Supabase library didn't load.";
    return null;
  }
  const lists = await supabaseClient.from("lists").select(LIST_COLUMNS)
    .eq("user_id", userId)
    .order("updated_at", { ascending: false });
  if (lists.error) {
    listsFailed(lists.error, lists.status);
    return null;
  }
  const result = lists.data.map(rowToList);
  if (result.length === 0) {
    return result;
  }
  // One request for the albums of all these lists, to count them and pick covers.
  const items = await supabaseClient.from("list_items").select("list_id, cover_url, position")
    .in("list_id", result.map(function (list) { return list.id; }))
    .order("position", { ascending: true });
  if (items.error) {
    listsFailed(items.error, items.status);
    return null;
  }
  for (const list of result) {
    const mine = items.data.filter(function (item) { return item.list_id === list.id; });
    list.itemCount = mine.length;
    list.covers = mine.slice(0, 4).map(function (item) { return item.cover_url || ""; });
  }
  return result;
}

// One list with its owner and albums: { list, owner: { username, display_name }, items }.
// Returns "not-found" if it doesn't exist or is someone else's private list,
// or null if loading failed.
async function loadList(listId) {
  if (!supabaseClient) {
    lastListsError = "The Supabase library didn't load.";
    return null;
  }
  const listResult = await supabaseClient.from("lists").select(LIST_COLUMNS).eq("id", listId).maybeSingle();
  if (listResult.error) {
    listsFailed(listResult.error, listResult.status);
    return null;
  }
  if (!listResult.data) {
    return "not-found";
  }
  const list = rowToList(listResult.data);
  const ownerResult = await supabaseClient.from("profiles").select("username, display_name").eq("id", list.userId).maybeSingle();
  const itemsResult = await supabaseClient.from("list_items").select(ITEM_COLUMNS)
    .eq("list_id", list.id)
    .order("position", { ascending: true });
  if (ownerResult.error || itemsResult.error) {
    const failed = ownerResult.error ? ownerResult : itemsResult;
    listsFailed(failed.error, failed.status);
    return null;
  }
  return { list: list, owner: ownerResult.data, items: itemsResult.data.map(rowToItem) };
}

// The signed-in user's lists, each with hasAlbum: true if this album is in it.
// For the album page's "Add to list" box. Returns an array or null.
async function loadMyListsForAlbum(albumId) {
  if (!requireSignedIn()) { // reviews.js
    lastListsError = lastReviewsError;
    return null;
  }
  const lists = await loadListsForUser(currentUser.id);
  if (lists === null) {
    return null;
  }
  if (lists.length === 0) {
    return lists;
  }
  const found = await supabaseClient.from("list_items").select("list_id")
    .eq("album_id", albumId)
    .in("list_id", lists.map(function (list) { return list.id; }));
  if (found.error) {
    listsFailed(found.error, found.status);
    return null;
  }
  for (const list of lists) {
    list.hasAlbum = found.data.some(function (row) { return row.list_id === list.id; });
  }
  return lists;
}


/* ---------- Changing (only your own lists; the database checks this too) ---------- */

// details: { title, description, isRanked, isPublic }. Returns the new list or null.
async function createList(details) {
  if (!requireSignedIn()) {
    lastListsError = lastReviewsError;
    return null;
  }
  const { data, error, status } = await supabaseClient.from("lists").insert({
    user_id: currentUser.id,
    title: details.title,
    description: details.description || "",
    is_ranked: Boolean(details.isRanked),
    is_public: details.isPublic !== false,
  }).select(LIST_COLUMNS).single();
  if (error) {
    listsFailed(error, status);
    return null;
  }
  return rowToList(data);
}

// changes: any of { title, description, isRanked, isPublic }. Returns true/false.
async function updateList(listId, changes) {
  const row = {};
  if (changes.title !== undefined) row.title = changes.title;
  if (changes.description !== undefined) row.description = changes.description;
  if (changes.isRanked !== undefined) row.is_ranked = changes.isRanked;
  if (changes.isPublic !== undefined) row.is_public = changes.isPublic;
  const { error, status } = await supabaseClient.from("lists").update(row).eq("id", listId);
  if (error) {
    listsFailed(error, status);
    return false;
  }
  return true;
}

// Deletes a list and (automatically, in the database) its albums.
async function deleteList(listId) {
  const { error, status } = await supabaseClient.from("lists").delete().eq("id", listId);
  if (error) {
    listsFailed(error, status);
    return false;
  }
  return true;
}

// album: { albumId, title, artist, year, coverUrl } (the same fields a review has).
// Adds it at the end of the list. Returns true/false.
async function addAlbumToList(listId, album) {
  // The new album goes after the current last one.
  const last = await supabaseClient.from("list_items").select("position")
    .eq("list_id", listId)
    .order("position", { ascending: false })
    .limit(1);
  if (last.error) {
    listsFailed(last.error, last.status);
    return false;
  }
  const position = last.data.length ? last.data[0].position + 1 : 1;
  const { error, status } = await supabaseClient.from("list_items").insert({
    list_id: listId,
    album_id: album.albumId,
    title: album.title,
    artist: album.artist,
    year: album.year || null,
    cover_url: album.coverUrl || null,
    position: position,
  });
  if (error) {
    if (/at most 100/.test(error.message || "")) {
      lastListsError = `A list can hold at most ${LIST_MAX_ALBUMS} albums.`;
      return false;
    }
    if (error.code === "23505") {
      return true; // it's already in the list: that's what you wanted anyway
    }
    listsFailed(error, status);
    return false;
  }
  await touchList(listId);
  return true;
}

async function removeAlbumFromList(listId, albumId) {
  const { error, status } = await supabaseClient.from("list_items").delete()
    .eq("list_id", listId)
    .eq("album_id", albumId);
  if (error) {
    listsFailed(error, status);
    return false;
  }
  await touchList(listId);
  return true;
}

// Swaps the places of two albums in a ranked list (the ↑ / ↓ buttons).
async function swapListItems(itemA, itemB) {
  const first = await supabaseClient.from("list_items").update({ position: itemB.position }).eq("id", itemA.id);
  if (first.error) {
    listsFailed(first.error, first.status);
    return false;
  }
  const second = await supabaseClient.from("list_items").update({ position: itemA.position }).eq("id", itemB.id);
  if (second.error) {
    listsFailed(second.error, second.status);
    return false;
  }
  await touchList(itemA.listId);
  return true;
}

// Marks a list as just updated (so "newest change first" puts it on top).
// Saving the title as-is is enough: the database's trigger sets updated_at.
async function touchList(listId) {
  if (!listId) {
    return;
  }
  const { data } = await supabaseClient.from("lists").select("title").eq("id", listId).maybeSingle();
  if (data) {
    await supabaseClient.from("lists").update({ title: data.title }).eq("id", listId);
  }
}
