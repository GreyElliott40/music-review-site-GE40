/* ============================================================
   my-reviews.js — "My reviews" (my-reviews.html).
   Your reviews live on your public profile now, so this page sends you to
   profile.html?u=<your username>, keeping any sort/filter settings from the
   address (e.g. my-reviews.html?sort=highest). Signed out, it asks you to log in.
   location.replace() is used instead of a normal link so this in-between page
   doesn't end up in the Back history.
   ============================================================ */

const statusMessage = document.getElementById("status-message");
const signedOutPanel = document.getElementById("signed-out");

async function goToMyProfile() {
  await authReady; // auth.js

  if (currentUser && currentProfile && currentProfile.username) {
    // u first, then whatever else was in the address (sort, liked, min, q).
    const params = new URLSearchParams({ u: currentProfile.username });
    for (const [key, value] of new URLSearchParams(window.location.search)) {
      if (key !== "u") params.set(key, value);
    }
    window.location.replace("profile.html?" + params);
    return;
  }

  if (currentUser && !profileLoadFailed) {
    // Signed in but no username yet: pick one first, then come back here.
    window.location.replace("login.html?mode=username&next=my-reviews.html");
    return;
  }

  if (currentUser) {
    statusMessage.textContent = "Your profile couldn't be loaded. Check your connection and reload the page.";
    statusMessage.classList.add("error");
    return;
  }

  // Signed out.
  statusMessage.textContent = "";
  signedOutPanel.hidden = false;
  const local = loadLocalReviews(); // reviews.js, read-only
  const count = local ? Object.keys(local).length : 0;
  const note = document.getElementById("signed-out-local-note");
  note.hidden = count === 0;
  note.textContent = `This browser has ${count} ${count === 1 ? "review" : "reviews"} from before accounts. ` +
                     `After you log in, you can add ${count === 1 ? "it" : "them"} to your account.`;
}

goToMyProfile();

// Logged in from another tab while this page is open: go to the profile then.
document.addEventListener("authchange", goToMyProfile);
