/* ============================================================
   follows.js — following other users (profiles' Follow button, Followers /
   Following tabs, and the Feed page). Load it after reviews.js (it uses
   describeDatabaseError and requireSignedIn).

   Table (supabase/schema.sql):
     follows  follower_id, followed_id, created_at
   One row = "follower follows followed". One-way, like Letterboxd. Anyone may
   read who follows whom; Row Level Security only lets you add or remove rows
   where YOU are the follower.
   Each function returns null / false when it fails, with the reason in
   lastFollowsError.
   ============================================================ */

let lastFollowsError = "";

function followsFailed(error, status) {
  console.error("Follows:", error);
  lastFollowsError = describeDatabaseError(error, status); // reviews.js
}

// follows has TWO links to profiles (follower_id and followed_id), so when we
// ask for the profile along with each row we must say which link to follow:
// "profiles!follows_follower_fkey(...)" means "the profile of the FOLLOWER".
// (Those names are the foreign keys' names in schema.sql.)
const FOLLOWER_PROFILE = "profiles!follows_follower_fkey(id, username, display_name)";
const FOLLOWED_PROFILE = "profiles!follows_followed_fkey(id, username, display_name)";

// A row with an embedded profile → { id, username, displayName } for the page.
function rowToPerson(row) {
  const profile = row.profiles || {};
  return {
    id: profile.id,
    username: profile.username || "",
    displayName: profile.display_name || "",
  };
}

// Shared by the two functions below: one request for the people, newest follow first.
async function loadPeople(column, userId, profileColumns) {
  if (!supabaseClient) {
    lastFollowsError = "The Supabase library didn't load. Try reloading the page.";
    return null;
  }
  const { data, error, status } = await supabaseClient.from("follows")
    .select("created_at, " + profileColumns)
    .eq(column, userId)
    .order("created_at", { ascending: false });
  if (error) {
    followsFailed(error, status);
    return null;
  }
  return data.map(rowToPerson);
}

// People who follow this user: [{ id, username, displayName }] or null.
// At most 1,000 (Supabase's limit per request).
function loadFollowers(userId) {
  return loadPeople("followed_id", userId, FOLLOWER_PROFILE);
}

// People this user follows: [{ id, username, displayName }] or null.
function loadFollowing(userId) {
  return loadPeople("follower_id", userId, FOLLOWED_PROFILE);
}

// The signed-in user starts following someone. Returns true/false.
async function followUser(userId) {
  if (!requireSignedIn()) { // reviews.js
    lastFollowsError = lastReviewsError;
    return false;
  }
  const { error, status } = await supabaseClient.from("follows").insert({
    follower_id: currentUser.id,
    followed_id: userId,
  });
  if (error && error.code !== "23505") { // 23505 = already following: that's fine
    followsFailed(error, status);
    return false;
  }
  return true;
}

// The signed-in user stops following someone. Returns true/false.
async function unfollowUser(userId) {
  if (!requireSignedIn()) {
    lastFollowsError = lastReviewsError;
    return false;
  }
  const { error, status } = await supabaseClient.from("follows").delete()
    .eq("follower_id", currentUser.id)
    .eq("followed_id", userId);
  if (error) {
    followsFailed(error, status);
    return false;
  }
  return true;
}

// A row for a list of people: round initial + name linking to their profile.
// (Followers / Following tabs on profiles.)
function createPersonRow(person) {
  const row = document.createElement("li");
  row.className = "person-row";

  const avatar = document.createElement("span");
  avatar.className = "community-avatar"; // same small round initial as album-page reviews
  avatar.setAttribute("aria-hidden", "true");
  avatar.textContent = (person.displayName || person.username || "?").charAt(0).toUpperCase();
  row.append(avatar);

  if (person.username) {
    const link = createProfileLink(person.username); // auth.js: "@username"
    if (person.displayName) {
      link.textContent = person.displayName;
    }
    row.append(link);
  } else {
    const name = document.createElement("span");
    name.textContent = person.displayName || "A Flipside member";
    row.append(name);
  }
  return row;
}
