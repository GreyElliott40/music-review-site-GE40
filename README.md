# Flipside

Flipside is a Letterboxd-style website for music. Search for any album, rate it from half a star to five stars, like it, write a review, and keep a public profile of everything you've listened to.

**Live site:** [https://greyelliott40.github.io/music-review-site-GE40/](https://greyelliott40.github.io/music-review-site-GE40/)

## Why this exists

Letterboxd turned logging films into a habit and a community, but music doesn't have a real equivalent. The places that do exist for reviewing albums tend to be cluttered, outdated, or built for critics rather than everyday listeners. This project tries to build the simple version that's missing: a clean place to rate what you hear, write a few honest sentences about it, and look back on your listening over time.

## What it does

- **Search** for any album in the MusicBrainz database, with cover art from the Cover Art Archive. Small typos are forgiven, and results are ranked by how well they match and how many people listen to them.
- **Album pages** show the cover, artist, release year and tracklist, everyone's average rating, and other people's reviews.
- **Rate** albums from half a star to five stars, **like** them with a heart, and write a **review** of up to 1,000 characters. You can rate individual songs too.
- **Lists** like "Top 10 Albums of the Year": ranked or not, public or private.
- **Profiles** are public, with your four favorite albums at the top, your stats, a chart of your ratings, every review (sortable and filterable), your lists, and who you follow. You can choose a display name.
- **Follow** people and see their reviews, ratings, likes and new lists in your **Feed**.
- **Accounts** use an email and password, with email confirmation and password reset.

## How it's built

- **Plain HTML, CSS and JavaScript**, with no frameworks and no build tools, so every part of it stays understandable. Each page has its own script, and shared code lives in a few small files.
- **Album data** comes from free, open sources: the [MusicBrainz](https://musicbrainz.org) API (no key or developer approval needed), the [Cover Art Archive](https://coverartarchive.org) for covers, [ListenBrainz](https://listenbrainz.org) for how many people listen to each album, and Apple's free [iTunes Search API](https://performance-partners.apple.com/search-api) for how album and song titles are officially capitalized.
- **Accounts and saved data** live in [Supabase](https://supabase.com): sign-ups and log-ins, plus a Postgres database for reviews, song ratings, lists, follows and favorites. The database's Row Level Security rules decide who can read and change what, so the only key in the code is the public one. The database setup is in `supabase/schema.sql`.
- **The look** is a warm "record store" design, with two open-source fonts stored in the repo: Fraunces for headings and DM Sans for text (both under the SIL Open Font License, see `fonts/`).
- **Hosting** is GitHub Pages.

### Where things are

| Page | Files |
|---|---|
| Search | `index.html`, `script.js` (the search itself is in `album-search.js`, shared with the favorites picker) |
| Album | `album.html`, `album.js` |
| Profile (and "My reviews") | `profile.html`, `profile.js`, `favorites.js`, `my-reviews.html`, `my-reviews.js` |
| Feed | `feed.html`, `feed.js` |
| List | `list.html`, `list-page.js` |
| Log in, sign up, reset password | `login.html`, `login.js`, `reset-password.html`, `reset-password.js` |

Shared by every page: `layout.js` (header and footer), `style.css`, `supabase.js` and `auth.js` (accounts), `musicbrainz.js`, `listenbrainz.js`, `itunes.js` and `album-search.js` (album data), and `reviews.js`, `lists.js`, `follows.js` and `favorites.js` (saved data). The sign-up and password emails are in `supabase/email-templates/`. `supabase/stats.sql` gives the weekly numbers (new accounts, who came back, albums logged), run by hand in Supabase's SQL Editor, and `.github/workflows/keep-awake.yml` pings the database once a day so Supabase's free plan doesn't pause it.

## About this repo

This is also a learning project. I'm building it to learn web development from the ground up, with AI as both a coding partner and a teacher. Each work session tackles a few features, and every new concept gets explained and commented in the code as it's added. The full roadmap, current status, and a log of technical decisions live in `CLAUDE.md`, which gets updated after every feature. The commit history shows the project growing one feature at a time.

## Status

✅ Milestones 1–4 are done and live: accounts, reviews in a real database, public profiles, average ratings, song ratings, lists, following with a feed, and a full design pass. A few smaller improvements are still on the list in `CLAUDE.md`.

## Where it's going

The plan for turning Flipside from a working site into something people actually use lives in [`NEXT-STEPS.md`](NEXT-STEPS.md): real users first, safety before strangers, then features that bring people back, all free until there's a reason to pay.
