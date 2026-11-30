# Music Review Site — Project Guide

Claude: read this whole file at the start of every session. It's the project's memory.

## What this is
A Letterboxd-style website for music. Users search for an album, rate it 0.5–5 stars (half stars allowed), can "like" it with a heart, can write a short review, and see their reviews on a profile page.

## Who's building it
Grey, a beginner who is learning to code through this project. That changes how Claude should work:
- Keep code simple and readable. Don't add frameworks or build tools until this file says to.
- After each change, explain in plain language what each new or changed file does and why.
- Add short comments to the code, especially when a concept is new (fetch, async/await, DOM manipulation, etc.).
- When there's a choice to make, give Grey the tradeoff in two or three sentences and let him decide.
- Build up to 3 roadmap items per session. After each item, update the "Status" section below.
- Don't tell Grey to start a new session, or end one, without asking him first.
- Always ask Grey for permission before merging a pull request, every time. Approval for one PR doesn't carry over to the next.

## Tech stack
- **Frontend:** plain HTML, CSS and JavaScript (no framework yet)
- **Album data:** MusicBrainz API (free, no key; about 1 request per second max) and the Cover Art Archive for album covers
- **Accounts and saved reviews:** Supabase, starting in Milestone 2
- **Hosting:** GitHub Pages for now, possibly Vercel later

## Supabase
- Project URL: https://pleyxkcbtjneanhzocug.supabase.co
- The code contains ONLY the publishable key (`sb_publishable_...`, in `supabase.js`). It's meant to be public: every visitor's browser needs it, it only grants what an anonymous visitor may do, and what that is gets decided by Row Level Security policies, not by the key.
- NEVER ask Grey for, write, or commit the secret key (`sb_secret_...`) or the database password. They bypass Row Level Security. Nothing in this project should ever need them.
- Row Level Security must be ON for every table before anything reads or writes it. Any new table needs `enable row level security` and its own policies in the same change.
- The schema lives in `supabase/schema.sql` (safe to re-run). Grey runs it by hand in the Supabase dashboard: SQL Editor → New query → paste → Run. The last query shows `rls_enabled = true` and 4 policies for each table.
- Auth settings (dashboard → Authentication → URL Configuration): Site URL `https://greyelliott40.github.io/music-review-site-GE40/`, Redirect URLs include `https://greyelliott40.github.io/music-review-site-GE40/**`. Email provider on, "Confirm email" on. Without the Site URL / redirect URL, confirmation and reset emails point to localhost.
- Supabase's built-in email sender only allows a few emails per hour (meant for testing). If confirmation or reset emails stop arriving, wait, or connect a custom SMTP service later (Authentication → Emails → SMTP Settings).
- Free tier: a project pauses after about a week with no activity, and then every request fails (the API answers HTTP 521 "Web server is down"). Fix: open the project in the Supabase dashboard and click Restore; data is kept. It was paused on 2026-11-28 and answered again later that day.

## Roadmap
### Milestone 1: Static prototype (no accounts)
- [x] Basic page layout and styling (header, search bar, results area)
- [x] Album search with the MusicBrainz API that shows titles, artists and covers
- [x] Album detail page (cover, artist, year, tracklist)
- [x] Rating and review box, working like Letterboxd's: a 5-star rating that allows half stars (0.5–5), a separate heart to mark that you liked the album, and a short review (saved in the browser for now with localStorage)
- [x] "My reviews" page that lists saved ratings
- [x] Deploy to GitHub Pages

### Milestone 2: Real accounts and a database
- [x] Set up a Supabase project
- [x] Sign up and log in
- [x] Save reviews to the database instead of localStorage
- [x] Public profile pages

### Later (don't build yet)
- Rating individual songs
- Following other users and an activity feed
- Lists ("Top 10 albums of 2025")
- Average ratings per album

## Status
- Live site: https://greyelliott40.github.io/music-review-site-GE40/ (GitHub Pages, `main` branch, root folder). Confirmed live on 2026-11-16. If it ever 404s, check Settings → Pages → Source: "Deploy from a branch" → `main` / `(root)`.
- The site lives in a subfolder (`/music-review-site-GE40/`) and GitHub Pages file names are case-sensitive. Every link, script, stylesheet and image path must be RELATIVE ("album.html", never "/album.html") and match the file's exact upper/lower case. Any new page must follow this. Only `404.html` is special: GitHub shows it for any missing address (even deep ones like `.../a/b/c`), so it sets a `<base href>` to the site's root folder before its other links.
- Deploy files: `.nojekyll` (serve every file as-is), `404.html` (styled, shared header/footer, links back to search), `favicon.svg` (a record in the accent color, linked on every page), and on every page a `<meta name="description">` plus Open Graph tags (`og:title`, `og:description`, `og:type`, `og:site_name`; `og:url` on the home and My reviews pages). Link previews don't run JavaScript, so album links preview with the generic "An album on Flipside" text. There's no `og:image` yet (it would need a PNG).
- Layout done: `index.html` (header, search bar, results grid, footer) and `style.css` (dark theme, responsive grid).
- Album search done: `script.js` searches MusicBrainz release groups (studio albums only: no singles, live albums or compilations), shows cover / title / artist / year cards, a "No cover" box when art is missing, and Searching / No results / error messages. The search is saved in the address (`index.html?q=...`) so Back brings results back.
- Search forgives typos: capitals and accents never mattered; words of 4+ letters match up to 2 letters off (`word~`). If the strict search (every word must match) finds nothing, a second "loose" search matches albums with only SOME of the words and says "Here are the closest matches". Query building lives in `buildQuery()` in `script.js`.
- Search limits: MusicBrainz counts swapped letters as 2 changes, so some typos are too far for `~`; the loose search catches most of those, but the right album isn't always #1. MusicBrainz has no popularity data, so for common titles ("What's Going On") the famous album may not rank first. Searching an artist name can also return albums *titled* with that name (e.g. "radiohead").
- Shared code lives in `musicbrainz.js` (loaded before each page's own script): `fetchFromMusicBrainz()` (waits at least 1 second between requests, tracked in `sessionStorage` so it holds across page changes, falling back to a normal variable if the browser blocks storage; retries once on a 503 "too busy"), `getArtistName()`, `getYear()`, `createCoverImage()`, `createCoverFromUrl()`, `getCoverUrl()`, `fixCapitalization()`.
- Album page done: cards link to `album.html?id=<release-group id>&q=<search>`. `album.js` loads the album (1 request), picks the earliest official edition, loads its tracklist (2nd request), and shows cover, title, artist, year, track count, total length, and tracks (with disc headings for multi-disc albums). Handles missing/broken ids. "Back to search" returns to the same results.
- Title capitalization: MusicBrainz writes Spanish (and some other languages') titles in sentence case ("Un verano sin ti") and doesn't store the artist's styling. `fixCapitalization()` changes titles that are in plain sentence case (capital first letter, everything else lowercase) to "Un Verano Sin Ti", keeping small Spanish words (de, la, y...) lowercase. Titles styled on purpose (IGOR, GNX's lowercase tracks, DeBÍ TiRAR MáS FOToS) are untouched. Known misses: a sentence-case title with any other capital ("Voy a llevarte pa PR") or starting with a symbol ("¿Quién es?") isn't fixed; an artist who really uses sentence case gets wrongly capitalized. Artist names are never changed.
- Review box done (album page, between the header and the tracklist), working like Letterboxd's: half-star rating 0.5–5 (hover previews, click sets, clicking the current rating clears it; keyboard: Tab to the stars, arrows ±0.5, Home clears, End = 5; screen readers hear "3.5 out of 5 stars" via role="slider") and a like heart, which both SAVE IMMEDIATELY on click (a short "Saved ✓" appears next to the stars). The written review (1,000-character limit, live count) has its own "Save review" button; a star/heart click saves the rating and heart with the already-saved text, never a half-written draft. Any one of rating, heart or text keeps an entry; clearing all three removes the album from My reviews. "Reviewed Nov 14, 2026", and Delete review (clears everything) with an on-page confirmation. The UI code is section 6 of `album.js` (`storeReview()` does all saving); the box's HTML is in `album.html`.
- Reviews are stored by `reviews.js` (load order: `supabase.js` → `auth.js` → `reviews.js` → page script) in the Supabase `reviews` table, for the signed-in user only (Milestone 2 item 3). Pages work with the same review shape as before: `albumId, title, artist, year ("" if unknown), coverUrl, rating (0 = no rating, else 0.5–5), liked, text, savedAt`; `rowToReview()` / `reviewToRow()` translate (database: rating null, year null, `updated_at` = savedAt). `title` is MusicBrainz's raw title, so run `fixCapitalization()` when showing it. Async functions: `loadAllReviews(onlyAlbumId?)` (object keyed by album id, or `null` on failure; ALWAYS filters `user_id = me`, since everyone's reviews are publicly readable), `saveReview(review)` (upsert on user + album; returns the saved review or `null`), `deleteReview(albumId)` (true/false). On failure the reason is in `lastReviewsError` (from `describeDatabaseError()`: offline/paused, expired log-in, refused, invalid data). Display helpers shared by the pages: `paintStars()`, `createStarDisplay()`, `describeRating()`, `formatReviewDate()`. Supabase's API returns at most 1,000 rows per request by default, so a user with more than 1,000 reviews would need paging (not built).
- The old browser-only reviews in localStorage (`spin-reviews`) are READ-ONLY and kept forever as a backup: nothing writes to or deletes that key. `loadLocalReviews()`, `planImport()` (new albums are added; if an album is in both, the version saved more recently wins; entries the database wouldn't accept are skipped) and `importLocalReviews()` copy them into the account. Right after logging in, `login.js` asks once ("Add your earlier reviews?" → Add them / Not now; the answer is remembered per user in `flipside-import-<userId>`), and My reviews shows an "Add them to my account" bar whenever some aren't in the account yet.
- You must be logged in to rate (Grey's choice): signed out, the album page's review box shows "Log in to rate, like and review this album" (links come back to the album) and My reviews shows "Log in to see your reviews" (mentioning any reviews saved in this browser).
- Album page saving: star/heart changes wait 0.35 s after the last click, then save; all saves go through `queueSave()` so they reach the database one at a time, in order. "Saving..." → "Saved ✓", or "Not saved. <reason>" with the stars/heart put back to what's actually saved. Pages redraw on the `authchange` event (fired by `auth.js` when someone logs in or out after the page loaded).
- Header and footer: `layout.js` (loaded first on every page) fills the empty `<header id="site-header">` and `<footer id="site-footer">` placeholders and marks the current page's nav link with `aria-current="page"`. Nav links live in its `NAV_LINKS` list. A new page needs the two placeholders and `<script src="layout.js">`.
- Public profiles (Milestone 2 item 4): `profile.html?u=<username>` + `profile.js` (built from the old My reviews page; Grey's choices: this address, the full list layout, and My reviews = your own profile). Anyone can view a profile, signed in or not. It looks the username up in `profiles` (lowercased; anything not matching `^[a-z0-9_]{3,20}$` isn't even queried), then loads that user's reviews with `loadReviewsForUser(userId)` (reviews.js; public read). Header: big round initial, display name or @username, "@username · Member since November 2026"; tab title "@username — Flipside". "User not found" page for unknown or invalid usernames; "@name hasn't reviewed any albums yet" for empty profiles. On your OWN profile only: "This is your profile: everyone sees it like this", the header's "My reviews" link is highlighted, and the "add reviews from this browser" bar appears. `profile.html` with no `?u=`: signed in → your profile, signed out → log-in panel. Makes no MusicBrainz requests.
- `my-reviews.html` + `my-reviews.js` now only forward: signed in → `profile.html?u=<you>` (keeping sort/filter settings, with `location.replace` so it isn't in the Back history); signed in without a username → choose one first; signed out → "Log in to see your reviews" (mentioning reviews saved in this browser). The header link is still called "My reviews".
- Usernames link to profiles wherever they appear: the header menu ("Signed in as @name" and "Your profile") and the log-in page ("You're logged in as @name"). `getProfileHref()` / `createProfileLink()` in auth.js build these. Album pages don't list other people's reviews (not built; Grey said not now).
- The review list (on profiles): Stats bar (albums, average rating, liked) and a 10-bar half-star histogram, both for all reviews; unrated entries (heart-only or text-only) count as albums but not toward the average or histogram, show no stars on their card, go last in Highest/Lowest rated, and are hidden by any minimum-rating filter. Cards: cover (or "No cover"), title via `fixCapitalization()`, artist, year (hidden if ""), stars via `createStarDisplay()`, heart if liked, first ~150 characters of the text with Read more / Show less, review date; cover and title link to `album.html?id=...`. Controls: text filter (title/artist, ignores accents and case), sort (recent, highest, lowest, artist A–Z ignoring a leading "The", release year newest first), minimum rating (half steps), Liked only. Sort and filters live in the address after the username (`profile.html?u=name&sort=&liked=1&min=&q=`; defaults are left out). Empty state, "No reviews match these filters" + Clear filters (keeps the sort), and an error message if storage can't be read. Reloads the list when you come Back from editing a review.
- Site name: Flipside
- Milestone 1 is done.
- Supabase connected (Milestone 2 item 1): every page loads the Supabase JS library from jsDelivr, pinned to `@supabase/supabase-js@2.119.0` with a Subresource Integrity hash (so a changed CDN file is refused), then `supabase.js`, which creates the one shared client `supabaseClient` (named so it doesn't clash with the library's global `supabase`). If the library fails to load, `supabaseClient` is `null` and the site works as before. Nothing uses the client yet; reviews still save only to localStorage (moving them is item 3). To upgrade the library, change the version AND recompute the integrity hash (sha384 of the exact file).
- Database (`supabase/schema.sql`): `profiles` (id = auth user id, username unique and `^[a-z0-9_]{3,20}$`, display_name ≤ 50 chars, created_at; one row is created automatically at sign-up by the `on_auth_user_created` trigger, with username still empty) and `reviews` (id, user_id → profiles, album_id uuid, title, artist, year 4 digits or null, cover_url only from coverartarchive.org, rating null or 0.5–5 in half steps, liked, text ≤ 1000 chars, created_at, updated_at set by a trigger; unique per user + album; must have a rating, a heart or text). RLS on both: anyone reads, only the signed-in owner inserts/updates/deletes their rows; visitors get read-only permissions and nobody gets TRUNCATE. Mapping from localStorage for item 3: rating 0 → null, year "" → null, coverUrl → cover_url, albumId → album_id, savedAt → created_at/updated_at. Tested against a local Postgres 16 set up like Supabase (42 checks). Run on the real project on 2026-11-28 (item 1 version).
- Accounts (Milestone 2 item 2): email + password with email confirmation, through Supabase Auth.
  - `auth.js` (loaded after `supabase.js` on every page, before the page script): `authReady` (Promise → `{ user, profile }`), `currentUser`, `currentProfile`, `loadProfile()`, `refreshProfile()`, `signOut()`, `getSiteUrl(page)` (full address of a page on this site, used for email links), `describeAuthError()`, `isNetworkError()`. It fills the header's `#auth-area` (layout.js adds the empty span): "Log in" (→ `login.html?next=<this page>`) when signed out; when signed in, a `<details>` menu with a round initial, "@username", "Signed in as @username" and Log out (plus "Choose a username" if there's none). On phones (≤480px) only the initial shows; ≤420px also hides the "Search" nav link (the logo goes to the same page).
  - `login.html` + `login.js`: one form at a time via `?mode=` (login, signup, forgot, username). Sign-up asks for username (live "available ✓ / taken" check against `profiles`, lowercased as you type), email, password (8+ characters). The username is sent as user metadata and saved by the sign-up trigger. `?next=` (only `something.html?...` pages of this site; anything else → index.html) says where to go after log-in. Handles unconfirmed email (with "Resend"), wrong password, existing email, expired email links, and Supabase being unreachable.
  - `reset-password.html` + `reset-password.js`: where the reset email lands; sets a new password with `updateUser()`.
  - `supabase.js` keeps `urlHashAtLoad` (the `#...` part of the address from email links) because the client clears it.
  - All user-written text (usernames now, reviews from item 3) goes into the page with `textContent`, never `innerHTML`.
  - `connection-test.html` (temporary, from item 1) was deleted.
- Search box fix: `.search-form input` has `min-width: 0`; before, the Search button stuck out past the screen on 320px phones.
- Milestone 2 is done (2026-11-30).
- Next step: none planned. The "Later" list (rating songs, following + activity feed, lists, average ratings per album) is next when Grey chooses; ask before starting.

## Decisions log
- Plain HTML/CSS/JS first so Grey learns the fundamentals before using a framework.
- MusicBrainz instead of Spotify: it's free and needs no API key or developer approval.
- Search MusicBrainz *release groups*, not releases, so each album shows up once instead of once per edition.
- Cover images come straight from the Cover Art Archive with an <img> tag; the 1-request-per-second limit is only for the MusicBrainz API.
- Typo handling uses MusicBrainz's own fuzzy search plus a looser fallback search, instead of fixing spelling ourselves, to keep `script.js` simple.
- Album page is a separate page (`album.html?id=...`), not a view swapped in on the search page, so every album has its own link and the Back button works. (Grey's choice.)
- The album page shows the tracklist of the earliest official edition, since one album can have many editions with different tracklists.
- Title capitalization is fixed with a rule (`fixCapitalization()`), not a second data source like Apple Music. It's a best guess, not the artist's real styling. A second data source would be accurate but much bigger; revisit after Milestone 1 if it matters. (Grey's choice.)
- Ratings work like Letterboxd's: 0.5–5 stars in half steps, plus a separate "like" heart, instead of whole 1–5 stars. (Grey's choice.)
- Like Letterboxd, any one of rating, heart or written review is enough to keep an album in My reviews (this replaced the earlier "rating required" rule), and stars and the heart save on click while the written review has a Save button. The review is limited to 1,000 characters. (Grey's choices.)
- Each saved review carries its album's title, artist, year and cover URL, so the "My reviews" page never has to call MusicBrainz (which would take 1 second per album).
- The header and footer live in one shared script (`layout.js`) instead of being copied into every page. Tradeoff accepted: they're built by JavaScript, so they appear a moment after the page (the header's height is reserved so nothing jumps). (Grey's choice.)
- My reviews' "Artist A–Z" ignores a leading "The" ("The Beatles" under B), like music apps.
- The site was renamed from "Spin" to "Flipside" (Grey's choice), but the localStorage key stays `spin-reviews` on purpose: renaming the key would make every saved review disappear. The repo name and file names also stay as they are, since renaming the repo would change the GitHub Pages URL.
- Supabase JS is loaded from a CDN with a `<script>` tag (no npm, no build tools), pinned to an exact version with an integrity hash, rather than an unpinned "@2" that could change under us.
- The database stores "no rating" as NULL and an unknown year as NULL (localStorage uses 0 and ""), so the database's checks can be strict: a rating is always 0.5–5 when present.
- Accounts use email + password with email confirmation required; the username is chosen on the sign-up form (checked live, saved by the sign-up trigger), with a "choose a username" step as a fallback if it was taken in the meantime. (Grey's choices.)
- Reviews already saved in a browser are offered for import right after log-in (not imported automatically, so nobody absorbs someone else's reviews on a shared device), and visitors must log in to rate. The localStorage copy is never deleted. (Grey's choices.)
- Public profiles live at `profile.html?u=<username>` (not `/u/<username>`, which would need a 404-page trick GitHub serves as "Not Found"), show the same full list as My reviews did, and "My reviews" became your own profile. (Grey's choices.)
