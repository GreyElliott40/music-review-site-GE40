# Flipside's emails

Supabase sends two emails for Flipside: the sign-up confirmation and the
password reset. These files are their designs, in the site's "Record Store"
look. They're pasted into the Supabase dashboard by hand (like `schema.sql`).

| File | Supabase template | Subject |
|---|---|---|
| `confirm-signup.html` | Confirm signup | Confirm your Flipside account |
| `reset-password.html` | Reset Password | Reset your Flipside password |

`{{ .ConfirmationURL }}` is filled in by Supabase with the person's link.
Nothing else from the user goes into the emails on purpose: the username typed
on the sign-up form is NOT shown, because anyone could type a fake message
there and get it delivered from Flipside's address to a stranger's inbox.

Email apps ignore most modern CSS, so these use tables, inline `style`
attributes and fonts every computer has (Georgia, Arial). No images.

## Sending through a Gmail account (custom SMTP)

Supabase's built-in sender only allows 2 emails per hour. Flipside sends
through its own Gmail account instead (Grey's choice: free, no domain needed).
The account is a separate one made for Flipside, not anyone's personal Gmail,
because every user sees the sender address.

**Never put the App Password in this repository, in chat, or anywhere but
Supabase's SMTP settings.** Anyone who has it can send email as that account.
If it leaks: Google Account → Security → App passwords → delete it, make a new
one, and paste the new one into Supabase.

1. **Gmail account:** create a new Google account for Flipside.
2. **2-Step Verification:** in that account, Google Account → Security →
   2-Step Verification → turn it on (App Passwords need it).
3. **App Password:** Google Account → search "App passwords" → name it
   "Supabase" → Create. Copy the 16-character password (shown once).
4. **Supabase SMTP:** Supabase dashboard → Authentication → Emails →
   SMTP Settings → enable custom SMTP:
   - Sender email: the Flipside Gmail address
   - Sender name: `Flipside`
   - Host: `smtp.gmail.com`
   - Port: `465`
   - Username: the Flipside Gmail address (the same one)
   - Password: the App Password (without spaces)

   Save.
5. **Rate limit:** Authentication → Rate Limits → the email limit is 30 per
   hour once custom SMTP is on. Leave it there; Gmail itself allows a few
   hundred emails a day.
6. **Templates:** Authentication → Emails → Templates. For "Confirm signup"
   and "Reset Password": set the subject from the table above, replace the
   message body with the whole file, save.
7. **Test:** sign up on the live site (or use "Forgot your password?"). The
   email should arrive from "Flipside" in the new design. Check the spam folder
   the first time; if it's there, mark it "Not spam".
