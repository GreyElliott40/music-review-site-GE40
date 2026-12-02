/* ============================================================
   auth.js — who's signed in. Shared by every page.
   Load it after supabase.js and before the page's own script.

   It fills the header's account area: "Log in" when signed out, or an
   "@username" menu with "Log out" when signed in. It also gives pages:
     authReady                 a Promise that resolves to { user, profile } once we
                               know whether someone is signed in (both null if not)
     currentUser / currentProfile   the same, kept up to date as people log in/out
     refreshProfile()          re-reads the signed-in user's profile row
     signOut()                 logs out
     "authchange" event        fired on document when someone logs in or out later on
     getSiteUrl(page)          full address of a page on this site (for email links)
     getProfileHref(username) / createProfileLink(username)   links to a public profile
     describeAuthError(error)  a readable sentence for an error from Supabase Auth
     isNetworkError(error)     true if Supabase couldn't be reached at all
   ============================================================ */


let currentUser = null;       // the Supabase Auth user, or null when signed out
let currentProfile = null;    // their profiles row: { id, username, display_name }
let profileLoadFailed = false; // true if we're signed in but couldn't read the profile


// Full address of a page on this site, e.g. ".../music-review-site-GE40/login.html".
// Built from the current page's address (document.baseURI respects 404.html's <base>),
// so it works on GitHub Pages without hard-coding the URL.
function getSiteUrl(page) {
  return new URL(page, document.baseURI).href;
}


// Reads the profiles row for a user. Returns the row, or null if there isn't one
// or it couldn't be read (profileLoadFailed says which).
async function loadProfile(userId) {
  const { data, error } = await supabaseClient
    .from("profiles")
    .select("id, username, display_name")
    .eq("id", userId)
    .maybeSingle(); // one row or null, instead of a list
  profileLoadFailed = Boolean(error);
  if (error) {
    console.error("Couldn't load profile:", error);
    return null;
  }
  return data;
}

async function refreshProfile() {
  if (currentUser) {
    currentProfile = await loadProfile(currentUser.id);
  }
  renderAuthArea();
  return currentProfile;
}

async function signOut() {
  const { error } = await supabaseClient.auth.signOut();
  if (error) {
    console.error("Log out failed:", error);
    alert(describeAuthError(error));
  }
  // onAuthStateChange (below) redraws the header.
}


// True if an error means Supabase couldn't be reached at all: offline, blocked,
// or the project is paused (Cloudflare answers 520–530 then). The wording of the
// browser's own message differs: Chrome "Failed to fetch", Firefox "NetworkError...",
// Safari "Load failed".
function isNetworkError(error, status) {
  const code = status || (error && error.status) || 0;
  return Boolean(error) && (
    error.name === "AuthRetryableFetchError" ||
    (code >= 520 && code <= 530) ||
    /failed to fetch|networkerror|load failed/i.test(error.message || "")
  );
}

const NETWORK_MESSAGE = "Can't reach the account server right now. Check your connection and try again. " +
                        "(If it keeps happening, the Supabase project may be paused.)";

// Turns an error from Supabase Auth into a sentence for the page.
function describeAuthError(error) {
  if (!error) {
    return "";
  }
  if (isNetworkError(error)) {
    return NETWORK_MESSAGE;
  }
  const byCode = {
    invalid_credentials: "Wrong email or password.",
    email_not_confirmed: "Please confirm your email first: click the link we sent you.",
    user_already_exists: "An account with this email already exists. Log in instead.",
    email_exists: "An account with this email already exists. Log in instead.",
    over_email_send_rate_limit: "Too many emails were sent recently. Please wait a while (up to an hour) and try again.",
    over_request_rate_limit: "Too many attempts. Please wait a minute and try again.",
    same_password: "Your new password must be different from your current one.",
    email_address_invalid: "That email address isn't valid.",
    signup_disabled: "Sign-ups are turned off right now.",
  };
  // weak_password and validation_failed come with a specific message from Supabase.
  return byCode[error.code] || error.message || "Something went wrong. Please try again.";
}


// The page to come back to after logging in, e.g. "album.html?id=...".
function getReturnPage() {
  const page = window.location.pathname.split("/").pop() || "index.html";
  const isAccountPage = page === "login.html" || page === "reset-password.html";
  const isRealPage = /^[a-z0-9-]+\.html$/.test(page) && page !== "404.html";
  return isAccountPage || !isRealPage ? "index.html" : page + window.location.search;
}


// Address of someone's public profile, e.g. "profile.html?u=grey_40".
function getProfileHref(username) {
  return "profile.html?" + new URLSearchParams({ u: username });
}

// A link showing "@username" that goes to that user's profile. textContent keeps
// the username as plain text.
function createProfileLink(username) {
  const link = document.createElement("a");
  link.className = "profile-link";
  link.href = getProfileHref(username);
  link.textContent = "@" + username;
  return link;
}

// A person's name in lists of people (album-page reviews, followers, the Feed):
// person = { username, displayName }. Their display name, or "@username", linking
// to their profile. Someone without a username has no profile page, so they get
// plain text instead ("A Flipside member").
function createUserName(person) {
  if (!person.username) {
    const name = document.createElement("span");
    name.className = "user-name";
    name.textContent = person.displayName || "A Flipside member";
    return name;
  }
  const link = createProfileLink(person.username);
  link.classList.add("user-name");
  if (person.displayName) {
    link.textContent = person.displayName;
  }
  return link;
}

// The small round initial shown before a name. aria-hidden: the name right
// after it already says who it is, so screen readers skip the letter.
function createUserInitial(person) {
  const initial = document.createElement("span");
  initial.className = "community-avatar";
  initial.setAttribute("aria-hidden", "true");
  initial.textContent = (person.displayName || person.username || "?").charAt(0).toUpperCase();
  return initial;
}


// Draws the account area in the header (layout.js makes the empty <span id="auth-area">).
// Usernames are typed by users, so they're inserted with textContent, never innerHTML.
function renderAuthArea() {
  const area = document.getElementById("auth-area");
  if (!area) {
    return;
  }
  area.replaceChildren(); // remove whatever was there

  if (!supabaseClient) {
    return; // the Supabase library didn't load: no account features
  }

  if (!currentUser) {
    const loginLink = document.createElement("a");
    loginLink.className = "auth-link";
    loginLink.href = "login.html?" + new URLSearchParams({ next: getReturnPage() });
    loginLink.textContent = "Log in";
    area.append(loginLink);
    return;
  }

  // Signed in: a small menu. <details>/<summary> is the browser's built-in
  // open/close box, so no extra code is needed to toggle it.
  const menu = document.createElement("details");
  menu.className = "account-menu";
  const username = currentProfile && currentProfile.username ? currentProfile.username : null;
  const summary = document.createElement("summary");
  // A round "avatar" with the first letter. On phones it replaces the name (style.css).
  const avatar = document.createElement("span");
  avatar.className = "account-avatar";
  avatar.setAttribute("aria-hidden", "true"); // decoration: screen readers read the name instead
  avatar.textContent = username ? username.charAt(0).toUpperCase() : "?";
  const name = document.createElement("span");
  name.className = "account-name";
  name.textContent = username ? "@" + username : "Account";
  const caret = document.createElement("span");
  caret.className = "account-caret";
  caret.setAttribute("aria-hidden", "true");
  caret.textContent = "▾";
  summary.append(avatar, name, caret);

  const panel = document.createElement("div");
  panel.className = "account-menu-panel";

  // "Signed in as @name" at the top of the menu (on phones, the only place the
  // full name shows). The name links to your profile, like usernames everywhere.
  const signedInAs = document.createElement("p");
  signedInAs.className = "account-menu-label";
  if (username) {
    signedInAs.append("Signed in as ", createProfileLink(username));
    const profileItem = document.createElement("a");
    profileItem.href = getProfileHref(username);
    profileItem.textContent = "Your profile";
    panel.append(signedInAs, profileItem);
  } else {
    signedInAs.textContent = "Signed in";
    panel.append(signedInAs);
  }

  if (!profileLoadFailed && !(currentProfile && currentProfile.username)) {
    const pick = document.createElement("a");
    pick.href = "login.html?mode=username";
    pick.textContent = "Choose a username";
    panel.append(pick);
  }

  const logout = document.createElement("button");
  logout.type = "button";
  logout.textContent = "Log out";
  logout.addEventListener("click", function () {
    menu.open = false;
    signOut();
  });
  panel.append(logout);

  menu.append(summary, panel);
  area.append(menu);
}

// Close the account menu when clicking anywhere outside it.
document.addEventListener("click", function (event) {
  const menu = document.querySelector(".account-menu[open]");
  if (menu && !menu.contains(event.target)) {
    menu.open = false;
  }
});


// authReady: resolves once Supabase has told us whether someone is signed in.
// onAuthStateChange runs our function now ("INITIAL_SESSION") and again on every
// log-in, log-out and token refresh.
const authReady = new Promise(function (resolve) {
  if (!supabaseClient) {
    renderAuthArea();
    resolve({ user: null, profile: null });
    return;
  }

  let firstTime = true;
  supabaseClient.auth.onAuthStateChange(function (event, session) {
    // Supabase warns against calling other Supabase functions directly inside this
    // callback (it can lock up), so the work runs a moment later with setTimeout.
    setTimeout(async function () {
      const user = session ? session.user : null;
      const userChanged = (user ? user.id : null) !== (currentUser ? currentUser.id : null);
      currentUser = user;
      if (!user) {
        currentProfile = null;
        profileLoadFailed = false;
      } else if (userChanged || firstTime) {
        currentProfile = await loadProfile(user.id);
      }
      renderAuthArea();
      if (firstTime) {
        firstTime = false;
        resolve({ user: currentUser, profile: currentProfile });
      } else if (userChanged) {
        // Someone logged in or out after the page loaded (e.g. from the header
        // menu, or another tab). Pages listen for this to redraw themselves.
        document.dispatchEvent(new CustomEvent("authchange"));
      }
    }, 0);
  });
});
