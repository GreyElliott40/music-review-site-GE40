/* ============================================================
   favorites.js — the four favorite albums shown at the top of a profile.
   Load it after reviews.js (it uses describeDatabaseError and requireSignedIn).

   Table (supabase/schema.sql):
     favorites  user_id, position (1 to 4), album_id, title, artist, year, cover_url
   Anyone can read anyone's favorites; only you can change yours.

   Saving always sends the WHOLE new list (after an add, a remove or a move)
   to the database function set_favorites. A database function runs as one
   transaction: either the whole new list is saved, or nothing changes. So a
   failed save can never leave you with half your favorites.

   Both functions return null / false when they fail, with the reason in
   lastFavoritesError.
   ============================================================ */

const FAVORITES_MAX = 4; // same limit as supabase/schema.sql (positions 1 to 4)

let lastFavoritesError = "";

function favoritesFailed(error, status) {
  console.error("Favorites:", error);
  // PGRST202 = "function not found", PGRST205 / 42P01 = "table not found":
  // the SQL for favorites hasn't been run in Supabase yet.
  if (["PGRST202", "PGRST205", "42P01"].includes(error.code)) {
    lastFavoritesError = "Favorites aren't set up in the database yet.";
  } else if (["23505", "23514", "22P02", "22023"].includes(error.code)) {
    // The database's checks refused the list (an album twice, more than four...).
    lastFavoritesError = "The database didn't accept these favorites, so nothing changed.";
  } else {
    lastFavoritesError = describeDatabaseError(error, status); // reviews.js
  }
}

// Someone's favorites, in their order:
// [{ albumId, title, artist, year, coverUrl }, ...] (up to 4; [] if none), or null if it failed.
async function loadFavorites(userId) {
  if (!supabaseClient) {
    lastFavoritesError = "The Supabase library didn't load.";
    return null;
  }
  const { data, error, status } = await supabaseClient
    .from("favorites")
    .select("position, album_id, title, artist, year, cover_url")
    .eq("user_id", userId)
    .order("position"); // 1, 2, 3, 4
  if (error) {
    favoritesFailed(error, status);
    return null;
  }
  // .map() turns each database row into the shape the page uses.
  return data.map(function (row) {
    return {
      albumId: row.album_id,
      title: row.title,
      artist: row.artist,
      year: row.year || "",
      coverUrl: row.cover_url || "",
    };
  });
}

// Saves YOUR favorites: the whole list, in order (first = position 1).
// Returns true if it worked, false if not (nothing changed).
async function saveFavorites(albums) {
  if (!requireSignedIn()) { // reviews.js
    lastFavoritesError = lastReviewsError;
    return false;
  }
  // .rpc() calls a database function by name. The object's keys are the
  // function's parameter names (new_favorites), and its values are sent as JSON.
  const { error, status } = await supabaseClient.rpc("set_favorites", {
    new_favorites: albums.map(function (album) {
      return {
        album_id: album.albumId,
        title: album.title,
        artist: album.artist,
        year: album.year || "",          // "" = unknown year (saved as no year)
        cover_url: album.coverUrl || "", // "" = no cover
      };
    }),
  });
  if (error) {
    favoritesFailed(error, status);
    return false;
  }
  return true;
}
