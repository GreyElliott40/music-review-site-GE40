/* ============================================================
   login.js — the log-in page (login.html).
   Shows one form at a time (?mode=login | signup | forgot | username) and
   talks to Supabase Auth. Uses helpers from auth.js: authReady, currentUser,
   loadProfile, refreshProfile, signOut, getSiteUrl, describeAuthError,
   isNetworkError, NETWORK_MESSAGE. After you log in, it offers (once) to add
   reviews saved in this browser to your account (reviews.js).
   ============================================================ */


/* ---------- 1. Page parts ---------- */
const authTitle = document.getElementById("auth-title");
const authNotice = document.getElementById("auth-notice");
const authTabs = document.getElementById("auth-tabs");
const loginForm = document.getElementById("login-form");
const signupForm = document.getElementById("signup-form");
const forgotForm = document.getElementById("forgot-form");
const usernameForm = document.getElementById("username-form");
const signedInPanel = document.getElementById("signed-in-panel");
const resendButton = document.getElementById("resend-button");
const importPanel = document.getElementById("import-panel");

const FORMS = { login: loginForm, signup: signupForm, forgot: forgotForm, username: usernameForm };
const TITLES = { login: "Log in", signup: "Create an account", forgot: "Reset your password", username: "Choose a username" };
const USERNAME_FORMAT = /^[a-z0-9_]{3,20}$/; // same rule as supabase/schema.sql
const USERNAME_HINT = "3–20 characters: lowercase letters, numbers and _";


/* ---------- 2. Where to go after logging in ----------
   Only pages of THIS site, like "album.html?id=...". Anything else (another
   website, "//evil.example", "javascript:...") becomes the home page, so nobody
   can make a log-in link that sends people somewhere harmful afterwards. */
function safeNextPage(next) {
  const isSitePage = /^[a-z0-9-]+\.html(\?[^#]*)?$/i.test(next || "");
  const isAccountPage = /^(login|reset-password|404)\.html/i.test(next || "");
  return isSitePage && !isAccountPage ? next : "index.html";
}

const params = new URLSearchParams(window.location.search);
const nextPage = safeNextPage(params.get("next"));
let mode = FORMS[params.get("mode")] ? params.get("mode") : "login";


/* ---------- 3. Small display helpers (all text goes in with textContent) ---------- */
function showNotice(text, kind) {
  authNotice.hidden = !text;
  authNotice.textContent = text;
  authNotice.className = "auth-notice " + (kind || "");
}

function setMessage(element, text, kind) {
  element.textContent = text;
  element.className = "form-message " + (kind || "");
}

// Disables a form's submit button while waiting for Supabase, and shows what's happening.
function setBusy(form, busyText) {
  const button = form.querySelector('button[type="submit"]');
  if (busyText) {
    button.dataset.label = button.textContent;
    button.textContent = busyText;
    button.disabled = true;
  } else {
    button.textContent = button.dataset.label || button.textContent;
    button.disabled = false;
  }
}

// Shows one form (or the signed-in panel) and keeps the mode in the address.
function showMode(newMode) {
  mode = newMode;
  for (const name in FORMS) {
    FORMS[name].hidden = name !== mode;
  }
  signedInPanel.hidden = true;
  importPanel.hidden = true;
  authTabs.hidden = !(mode === "login" || mode === "signup");
  for (const tab of authTabs.querySelectorAll(".auth-tab")) {
    tab.setAttribute("aria-pressed", String(tab.dataset.mode === mode));
  }
  authTitle.textContent = TITLES[mode];
  document.title = TITLES[mode] + " — Flipside";

  const query = new URLSearchParams();
  if (mode !== "login") query.set("mode", mode);
  if (nextPage !== "index.html") query.set("next", nextPage);
  history.replaceState(null, "", "login.html" + (query.toString() ? "?" + query : ""));
}

function showSignedIn(profile) {
  for (const name in FORMS) {
    FORMS[name].hidden = true;
  }
  authTabs.hidden = true;
  importPanel.hidden = true;
  signedInPanel.hidden = false;
  authTitle.textContent = "You're logged in";
  const text = document.getElementById("signed-in-text");
  if (profile && profile.username) {
    // append() adds text and elements; createProfileLink (auth.js) links the name.
    text.replaceChildren("You're logged in as ", createProfileLink(profile.username), ".");
  } else {
    text.textContent = "You're logged in.";
  }
  document.getElementById("continue-link").href = nextPage;
}

// Any button with data-mode="..." switches forms (the tabs, "Forgot your password?", ...).
for (const button of document.querySelectorAll("[data-mode]")) {
  button.addEventListener("click", function () {
    showNotice("");
    showMode(button.dataset.mode);
  });
}


/* ---------- 4. Usernames ---------- */

// Asks the profiles table (readable by anyone) whether a username is in use.
async function isUsernameTaken(name) {
  const { data, error } = await supabaseClient.from("profiles").select("id").eq("username", name).maybeSingle();
  if (error) {
    throw error;
  }
  return data !== null;
}

// A readable sentence for a database error while saving a username.
function describeUsernameError(error) {
  if (error.code === "23505") return "That username was just taken. Please pick another.";
  if (error.code === "23514") return USERNAME_HINT + ".";
  if (isNetworkError(error)) return NETWORK_MESSAGE;
  return error.message || "Something went wrong. Please try again.";
}

// Live check under a username box: lowercase as you type, check the format,
// then (after you stop typing for 0.4 s) ask whether it's free.
function watchUsername(input, statusElement) {
  let timer = null;
  function setStatus(text, kind) {
    statusElement.textContent = text;
    statusElement.className = "field-status " + (kind || "");
  }
  input.addEventListener("input", function () {
    const lower = input.value.toLowerCase();
    if (lower !== input.value) {
      input.value = lower;
    }
    clearTimeout(timer);
    const name = input.value;
    if (name === "") {
      setStatus(USERNAME_HINT);
      return;
    }
    if (!USERNAME_FORMAT.test(name)) {
      setStatus(USERNAME_HINT, "bad");
      return;
    }
    setStatus("Checking...");
    timer = setTimeout(async function () {
      try {
        const taken = await isUsernameTaken(name);
        if (input.value !== name) return; // you kept typing; a newer check is coming
        setStatus(taken ? `@${name} is taken` : `@${name} is available ✓`, taken ? "bad" : "ok");
      } catch (error) {
        if (input.value === name) setStatus("Couldn't check right now.");
      }
    }, 400);
  });
}

watchUsername(document.getElementById("signup-username"), document.getElementById("signup-username-status"));
watchUsername(document.getElementById("username-input"), document.getElementById("username-input-status"));


/* ---------- 4b. Reviews saved in this browser before accounts ----------
   Right after logging in, if this browser has old reviews that aren't in your
   account, ask once: "Add them?" Yes copies them in (the browser copy stays as a
   backup); "Not now" remembers the answer (My reviews still offers it later).
   then() runs when we're done: it goes on to the next page. */
async function offerImport(then) {
  const local = loadLocalReviews(); // reviews.js, read-only
  if (!local || Object.keys(local).length === 0 || getImportChoice() !== null) {
    return then();
  }
  const account = await loadAllReviews();
  if (account === null) {
    return then(); // can't compare right now; My reviews will offer it later
  }
  const plan = planImport(local, account);
  const count = plan.add.length + plan.update.length;
  if (count === 0) {
    setImportChoice("done");
    return then();
  }

  for (const name in FORMS) {
    FORMS[name].hidden = true;
  }
  authTabs.hidden = true;
  signedInPanel.hidden = true;
  importPanel.hidden = false;
  authTitle.textContent = "Add your earlier reviews?";
  document.getElementById("import-panel-text").textContent =
    `This browser has ${count} ${count === 1 ? "review" : "reviews"} you saved before you had an account. ` +
    "Add them to your account so they're on every device? The copy in this browser stays as a backup.";

  const yes = document.getElementById("import-yes");
  const later = document.getElementById("import-later");
  const message = document.getElementById("import-panel-message");

  yes.onclick = async function () {
    yes.disabled = true;
    later.disabled = true;
    yes.textContent = "Adding...";
    const result = await importLocalReviews(); // reviews.js
    yes.disabled = false;
    later.disabled = false;
    yes.textContent = "Add them to my account";
    if (result === null) {
      setMessage(message, "Couldn't add them. " + lastReviewsError + " You can try again, or later from My reviews.", "error");
      return;
    }
    setMessage(message, `Added ${result.added + result.updated} ${result.added + result.updated === 1 ? "review" : "reviews"} ✓`, "success");
    setTimeout(then, 1200);
  };
  later.onclick = function () {
    setImportChoice("later");
    then();
  };
}

function goToNextPage() {
  window.location.href = nextPage;
}


/* ---------- 5. Log in ---------- */
loginForm.addEventListener("submit", async function (event) {
  event.preventDefault(); // stop the browser from reloading the page
  const message = document.getElementById("login-message");
  const email = document.getElementById("login-email").value.trim();
  const password = document.getElementById("login-password").value;
  resendButton.hidden = true;

  setBusy(loginForm, "Logging in...");
  const { data, error } = await supabaseClient.auth.signInWithPassword({ email: email, password: password });
  setBusy(loginForm, null);

  if (error) {
    setMessage(message, describeAuthError(error), "error");
    if (error.code === "email_not_confirmed") {
      resendButton.hidden = false;
    }
    return;
  }

  setMessage(message, "Logged in ✓", "success");
  currentUser = data.user;                // auth.js would set this a moment later; we need it now
  const profile = await refreshProfile(); // auth.js: loads the profile and updates the header
  if (!profileLoadFailed && !(profile && profile.username)) {
    showMode("username"); // no username yet: pick one first
    return;
  }
  offerImport(goToNextPage);
});

// "Resend the confirmation email" (shown after "Please confirm your email first").
resendButton.addEventListener("click", async function () {
  const message = document.getElementById("login-message");
  const email = document.getElementById("login-email").value.trim();
  resendButton.disabled = true;
  const { error } = await supabaseClient.auth.resend({
    type: "signup",
    email: email,
    options: { emailRedirectTo: getSiteUrl("login.html?confirmed=1") },
  });
  resendButton.disabled = false;
  if (error) {
    setMessage(message, describeAuthError(error), "error");
  } else {
    setMessage(message, `Sent. Check ${email} for the confirmation link (and your spam folder).`, "success");
    resendButton.hidden = true;
  }
});


/* ---------- 6. Sign up ---------- */
signupForm.addEventListener("submit", async function (event) {
  event.preventDefault();
  const message = document.getElementById("signup-message");
  const username = document.getElementById("signup-username").value.trim().toLowerCase();
  const email = document.getElementById("signup-email").value.trim();
  const passwordBox = document.getElementById("signup-password");

  if (!USERNAME_FORMAT.test(username)) {
    setMessage(message, "Username: " + USERNAME_HINT + ".", "error");
    return;
  }
  if (passwordBox.value.length < 8) {
    setMessage(message, "Your password needs at least 8 characters.", "error");
    return;
  }

  setBusy(signupForm, "Creating account...");
  try {
    if (await isUsernameTaken(username)) {
      setBusy(signupForm, null);
      setMessage(message, `@${username} is taken. Please pick another username.`, "error");
      return;
    }
  } catch (error) {
    setBusy(signupForm, null);
    setMessage(message, isNetworkError(error) ? NETWORK_MESSAGE : "Couldn't check the username. Please try again.", "error");
    return;
  }

  // The username travels with the sign-up ("user metadata"); the database's
  // sign-up trigger saves it on the new profile (supabase/schema.sql).
  // emailRedirectTo: where the confirmation link in the email leads.
  const { data, error } = await supabaseClient.auth.signUp({
    email: email,
    password: passwordBox.value,
    options: {
      data: { username: username },
      emailRedirectTo: getSiteUrl("login.html?confirmed=1"),
    },
  });
  setBusy(signupForm, null);

  if (error) {
    setMessage(message, describeAuthError(error), "error");
    return;
  }
  // With email confirmation on, Supabase doesn't say "this email is taken" (so
  // strangers can't test which emails have accounts); it returns a user with no
  // identities instead.
  if (data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) {
    setMessage(message, "An account with this email already exists. Log in, or use “Forgot your password?”.", "error");
    return;
  }
  if (data.session) {
    window.location.href = nextPage; // confirmation is turned off: already signed in
    return;
  }
  passwordBox.value = "";
  setMessage(message, `Almost done! We sent a confirmation link to ${email}. Click it to finish creating your account. ` +
                      "It can take a few minutes; check your spam folder too.", "success");
});


/* ---------- 7. Forgot password ---------- */
forgotForm.addEventListener("submit", async function (event) {
  event.preventDefault();
  const message = document.getElementById("forgot-message");
  const email = document.getElementById("forgot-email").value.trim();

  setBusy(forgotForm, "Sending...");
  // redirectTo: the page the link in the email opens, where you choose a new password.
  const { error } = await supabaseClient.auth.resetPasswordForEmail(email, {
    redirectTo: getSiteUrl("reset-password.html"),
  });
  setBusy(forgotForm, null);

  if (error) {
    setMessage(message, describeAuthError(error), "error");
    return;
  }
  // Same message whether or not the account exists, so strangers can't test emails.
  setMessage(message, `If there's an account for ${email}, a reset link is on its way. ` +
                      "It can take a few minutes; check your spam folder too.", "success");
});


/* ---------- 8. Choose a username (signed in, none yet) ---------- */
usernameForm.addEventListener("submit", async function (event) {
  event.preventDefault();
  const message = document.getElementById("username-message");
  const username = document.getElementById("username-input").value.trim().toLowerCase();

  if (!currentUser) {
    showMode("login");
    showNotice("Please log in first.", "error");
    return;
  }
  if (!USERNAME_FORMAT.test(username)) {
    setMessage(message, USERNAME_HINT + ".", "error");
    return;
  }

  setBusy(usernameForm, "Saving...");
  // upsert = update the profile row, or create it if it's somehow missing.
  const { error } = await supabaseClient.from("profiles").upsert({ id: currentUser.id, username: username });
  setBusy(usernameForm, null);

  if (error) {
    setMessage(message, describeUsernameError(error), "error");
    return;
  }
  await refreshProfile(); // auth.js: updates the header
  offerImport(goToNextPage);
});


/* ---------- 9. Log out (from the "You're logged in" panel) ---------- */
document.getElementById("panel-logout").addEventListener("click", async function () {
  await signOut();
  showMode("login");
});


/* ---------- 10. Start ---------- */
showMode(mode);

// Errors from an email link come after "#", e.g. #error_code=otp_expired&error_description=...
const linkResult = new URLSearchParams(urlHashAtLoad.replace(/^#/, ""));
if (linkResult.get("error") || linkResult.get("error_code")) {
  const expired = linkResult.get("error_code") === "otp_expired";
  showNotice(expired
    ? "That email link has expired or was already used. Log in below, or ask for a new email."
    : "That email link didn't work: " + (linkResult.get("error_description") || "unknown error") + ".", "error");
}

if (!supabaseClient) {
  showNotice("Accounts aren't available right now (the Supabase library didn't load). Try reloading the page.", "error");
  for (const name in FORMS) {
    for (const field of FORMS[name].querySelectorAll("input, button")) field.disabled = true;
  }
}

authReady.then(function (state) {
  if (!state.user) {
    if (mode === "username") {
      showMode("login"); // you have to be logged in to pick a username
    }
    return;
  }
  if (params.get("confirmed") === "1" && authNotice.hidden) {
    showNotice("Email confirmed ✓ Welcome to Flipside!", "success");
  }
  if (!profileLoadFailed && !(state.profile && state.profile.username)) {
    showMode("username");
  } else {
    offerImport(function () {
      showSignedIn(state.profile);
    });
  }
});
