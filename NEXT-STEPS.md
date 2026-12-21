# Flipside: next steps to make it something big

Flipside works. People can search any album, rate it in half stars, like and review it, rate songs, make lists, follow friends and read a feed, all in its own "record store" look. What it doesn't have yet is people: on 2026-12-12 there was **one account and zero reviews**.

This plan is about closing that gap. Its rules:

- **Free until there's a reason to pay.** Every step below costs nothing unless it says otherwise. The last phase lists what to pay for, and when.
- **Each phase has a goal you can measure.** Move on when the goal is met, not when the features are built.
- **People before features.** A feature nobody asked for can wait. A problem three friends hit gets fixed this week.

---

## The honest starting point

**"Letterboxd for music" already exists, several times over.** [Musicboard](https://apps.apple.com/app/id1503544789) markets itself exactly that way. [Boardy Music](https://alternativeto.net/software/boardy-music/about) has half-star ratings and song ratings, like Flipside. Rate.fm, Record Club, [Album of the Year](https://www.albumoftheyear.org) and [Rate Your Music](https://rateyourmusic.com) all have users. Flipside won't win by being first. It can win by being the best choice for a specific group of people.

**Pick one angle and say it everywhere** (the home page, posts, how you describe it to friends). Some options:

| Angle | The pitch | Fits Flipside because |
|---|---|---|
| **Your friends' music, not strangers'** | "See what your friends are actually listening to and what they think of it." | Following and the feed already exist. Small friend groups are easier to win than the whole internet. |
| **No app, no ads, no tracking** | "Open a link, start rating. Nothing to install, nothing following you around." | It's a website, it has no ads, it self-hosts its fonts, and it's built on open music data. |
| **A community you're already in** | "The place where [your school / your genre / your Discord] rates albums." | One tight group that uses it daily beats a thousand people who signed up once. |

My recommendation: **start with the first and third together.** Win one real group of friends or one community first; then you're showing something alive instead of something empty.

---

## Phase 1: Prove it with real people (now → about a month)

**Goal:** 10 people (besides you) who log at least one album a week, three weeks in a row.

1. **Fill it yourself first.** Rate and review 50+ albums and make 3 lists. An empty site feels dead, and your profile becomes the demo you show people.
2. **Invite 5–10 friends personally**, one message each, not a mass post. Sit next to one or two while they try it, and don't help. Wherever they hesitate is what to fix.
3. **Add a feedback link** in the footer ("Something broken? Tell me"), using GitHub Issues or a free Google Form. *(Not for now: Grey's choice, 2026-12-20.)*
4. **Measure with the database you already have,** with no tracking service. A small saved file of SQL queries (`supabase/stats.sql`) answers the weekly questions: how many new accounts, how many reviews this week, and who came back. You run it in the SQL Editor, like the schema. *(Built 2026-12-20.)*
5. **Fix the top three problems every week.** Real problems beat roadmap ideas.
6. **Keep the database awake.** Supabase's free plan pauses a project after 7 days with no activity. Daily users solve that on their own; until then, a free scheduled GitHub Action can "ping" the database once a day. *(Built 2026-12-20: `.github/workflows/keep-awake.yml`.)*

---

## Phase 2: Safe for strangers (before posting it anywhere public)

**Goal:** you could invite people you don't know without worrying about their data or about trolls.

1. **Privacy page and terms page.** Plain words: what's collected (email, username, reviews), who can see what, and how to leave.
2. **"Delete my account"** that removes everything. Deleting a login needs Supabase's server-side key, which must never be in the website's code. So this needs a small Supabase Edge Function (free tier). Until then, the privacy page can say "email us and we'll delete it".
3. **Report and block.** A "Report" link on reviews and profiles, a moderation view only you can open (a new table with Row Level Security), and a way to block someone.
4. **Bot protection on sign-up.** Supabase Auth supports free CAPTCHAs (Cloudflare Turnstile or hCaptcha).
5. **Backups.** Free Supabase projects have no automatic backups. Export the data once a month with the Supabase CLI, run by you. The database password stays with you.
6. **"Listen on Apple Music" links** on album pages. Apple's search terms are written around promoting its store, and we already get each album's Apple link from the lookup we make, so this is useful *and* keeps us in the spirit of Apple's terms.

---

## Phase 3: Reasons to come back every week

**Goal:** most of last month's active people come back this month.

Ordered by impact for the effort (S = one session, M = a couple, L = several):

| # | Feature | Size | Why it matters |
|---|---|---|---|
| 1 | **Four favorites** on profiles (your top 4 albums, pinned) *(built 2026-12-21)* | S | Instantly says who you are; people screenshot and share it. |
| 2 | **A home page with life:** "Popular on Flipside this week", "New releases" (ListenBrainz has a free fresh-releases endpoint), "Your friends lately" | M | Today the home page is only a search box; this gives a reason to open it with nothing in mind. |
| 3 | **Diary:** log a listen with a date, including re-listens, and see a calendar of what you played | M–L | The habit loop that made Letterboxd stick. |
| 4 | **Likes and comments on reviews** | M | Writing a review that gets a reaction is what brings people back. |
| 5 | **Notifications:** new follower, a like, a comment | M | Tells people there's something new waiting for them. |
| 6 | **Artist pages:** discography, averages, and who rated what | M | A natural next click from any album. |
| 7 | **Your year in albums:** a stats page plus a shareable image card | M | Every December, everyone shares one. Free advertising. |
| 8 | **Import:** from Last.fm / ListenBrainz history or a Rate Your Music export | M | Switching is easier when your history comes with you. |
| 9 | **Install as an app (PWA):** a home-screen icon and an app-like feel | S–M | Feels like an app on phones, with no app-store fees. |

---

## Phase 4: Get found

**Goal:** people you've never met sign up because they saw Flipside somewhere.

1. **Album links that preview the album** (name and cover) when shared. This needs a small server piece: a free Cloudflare Worker, or moving hosting later (see the decision log in `CLAUDE.md`).
2. **Search engines.** Album pages are built by JavaScript, so Google sees very little of them. Fixes: pre-built pages for the most-rated albums, made by a free nightly GitHub Action (that's a build step, so `CLAUDE.md` would need to allow it first), or server-rendered pages after a hosting move.
3. **Launch posts, only after Phase 2:** music communities on Reddit (each has self-promotion rules, so read them first), a small Discord for early users, "Show HN", Product Hunt.
4. **Shareable things:** your lists, your four favorites, and your year card, each as a link that looks good when posted.

---

## Phase 5: When it's working, the first money (and only then)

| When this happens | Pay for | Rough cost (check current prices) |
|---|---|---|
| People share Flipside links a lot | A domain (nicer links, emails from your own address) | about $10–15 a year |
| The database nears 500 MB or 5 GB of monthly traffic, or you can't risk pausing or losing data | Supabase Pro (backups, no pausing, higher limits) | about $25 a month |
| You want it in the app stores | Apple Developer / Google Play | $99 a year / $25 once |
| Flipside ever makes money (ads, subscriptions) | A MusicBrainz commercial arrangement (free use is non-commercial), and hosting that allows business sites (GitHub Pages and Vercel's free plan don't) | depends |

---

## Free-plan limits to keep in mind

| Service | Free limit | What it means for Flipside |
|---|---|---|
| Supabase | 500 MB database, 50,000 monthly active users, 5 GB of traffic a month, pauses after 7 idle days, no backups | Plenty for a long time; the pause and the backups are what to watch. |
| GitHub Pages | 1 GB site, about 100 GB of traffic a month, not for running a business | Fine for now; a commercial Flipside would need to move. |
| MusicBrainz | Free for non-commercial use | Fine while Flipside is free and ad-free. |
| Apple iTunes Search API | About 20 requests a minute per visitor; terms aimed at promoting Apple's store | Already handled for capitals; add "Listen on Apple Music" links (Phase 2). |
| ListenBrainz | Free, no key for what Flipside uses | Some ListenBrainz endpoints now need a token; check before adding new ones. |

These numbers come from each service's pricing and limits pages as of December 2026 and change over time, so check them again before relying on them.

---

## What I'd build next (in order)

1. **Phase 1 tools:** the footer feedback link, `supabase/stats.sql`, and the daily keep-awake ping. Your part at the same time: fill your profile and invite friends.
2. **Four favorites** and **"Listen on Apple Music" links**: small, visible, and good for both sharing and Apple's terms.
3. **Privacy page, "Delete my account" and Report:** the minimum before strangers arrive.

Everything else waits for what real people say.
