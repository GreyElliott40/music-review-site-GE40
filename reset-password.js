/* ============================================================
   reset-password.js — set a new password (reset-password.html).
   The link in the reset email signs you in for a moment (Supabase reads it
   from the address when the page loads). With that session, updateUser()
   can change the password. Without one, the link was bad or expired.
   ============================================================ */

const resetNotice = document.getElementById("reset-notice");
const resetForm = document.getElementById("reset-form");
const resetInvalid = document.getElementById("reset-invalid");
const resetDone = document.getElementById("reset-done");
const resetMessage = document.getElementById("reset-message");

function setNotice(text, kind) {
  resetNotice.textContent = text;
  resetNotice.className = "auth-notice " + (kind || "");
}

function showInvalidLink(text) {
  setNotice(text, "error");
  resetForm.hidden = true;
  resetInvalid.hidden = false;
}

// An error from the email link comes after "#" (supabase.js kept a copy).
const linkResult = new URLSearchParams(urlHashAtLoad.replace(/^#/, ""));
const linkError = linkResult.get("error_code") || linkResult.get("error");

if (!supabaseClient) {
  showInvalidLink("Accounts aren't available right now (the Supabase library didn't load). Try reloading the page.");
} else if (linkError) {
  showInvalidLink(linkError === "otp_expired"
    ? "This reset link has expired or was already used."
    : "This reset link didn't work: " + (linkResult.get("error_description") || linkError) + ".");
} else {
  authReady.then(function (state) {
    if (!state.user) {
      showInvalidLink("Open this page from the link in your password-reset email. Links expire after a while; you can ask for a new one.");
      return;
    }
    setNotice("");
    resetNotice.hidden = true;
    resetForm.hidden = false;
    document.getElementById("new-password").focus();
  });
}

resetForm.addEventListener("submit", async function (event) {
  event.preventDefault();
  const password = document.getElementById("new-password").value;
  const again = document.getElementById("confirm-password").value;

  if (password.length < 8) {
    resetMessage.textContent = "Your password needs at least 8 characters.";
    resetMessage.className = "form-message error";
    return;
  }
  if (password !== again) {
    resetMessage.textContent = "The two passwords don't match.";
    resetMessage.className = "form-message error";
    return;
  }

  const button = resetForm.querySelector('button[type="submit"]');
  button.disabled = true;
  button.textContent = "Saving...";
  const { error } = await supabaseClient.auth.updateUser({ password: password });
  button.disabled = false;
  button.textContent = "Save new password";

  if (error) {
    resetMessage.textContent = describeAuthError(error); // auth.js
    resetMessage.className = "form-message error";
    return;
  }
  resetForm.hidden = true;
  resetNotice.hidden = false;
  setNotice("Password changed ✓ You're logged in.", "success");
  resetDone.hidden = false;
});
