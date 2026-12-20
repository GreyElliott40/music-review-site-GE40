-- ============================================================
-- Flipside weekly numbers
-- Paste all of this into Supabase → SQL Editor → New query → Run.
-- (Or save it there once as a snippet and press Run every week.)
--
-- It only READS: nothing is changed, added or deleted.
-- One table comes back, one row per question:
--   last 7 days        the 7 days up to right now
--   the 7 days before  8 to 14 days ago, to compare
--   all time           since Flipside started
--   who / what         usernames (or the album) behind the number
--
-- "Logged an album" means a new entry in reviews (a rating, a heart or a
-- written review). "Active" means saved ANYTHING: a review (new or edited),
-- a song rating, a list or a list change, or a follow.
-- Rows that count people leave you out (they say "not you"), since the
-- question is whether OTHER people use it. Rows that count things include you.
--
-- The Phase 1 goal in NEXT-STEPS.md: row 10 reaches 10.
--
-- Limits: deleted things leave no trace, so they aren't counted; Supabase
-- only remembers each person's LATEST sign-in, so row 3 has no
-- "the 7 days before"; "who" shows at most 30 names.
-- ============================================================

with
-- Your account, left out of the people counts. Usernames can't change.
me as (
  select id from public.profiles where username = 'greyelliott40'
),

-- Every "someone saved something" moment, from every table that has a date.
activity as (
  select user_id, updated_at as at from public.reviews
  union all
  select user_id, updated_at from public.track_ratings
  union all
  select user_id, updated_at from public.lists
  union all
  select l.user_id, i.added_at from public.list_items i join public.lists l on l.id = i.list_id
  union all
  select follower_id, created_at from public.follows
),

-- Each person (not you) and which of the last three weeks they were active in
-- or logged an album in. week 1 = last 7 days, 2 = the 7 before, 3 = before that.
people as (
  select
    p.id,
    coalesce('@' || p.username, '(no username yet)') as name,
    exists (select 1 from activity a where a.user_id = p.id
              and a.at > now() - interval '7 days') as active_1,
    exists (select 1 from activity a where a.user_id = p.id
              and a.at >  now() - interval '14 days'
              and a.at <= now() - interval '7 days') as active_2,
    exists (select 1 from public.reviews r where r.user_id = p.id
              and r.created_at > now() - interval '7 days') as logged_1,
    exists (select 1 from public.reviews r where r.user_id = p.id
              and r.created_at >  now() - interval '14 days'
              and r.created_at <= now() - interval '7 days') as logged_2,
    exists (select 1 from public.reviews r where r.user_id = p.id
              and r.created_at >  now() - interval '21 days'
              and r.created_at <= now() - interval '14 days') as logged_3
  from public.profiles p
  where p.id not in (select id from me)
),

-- The album logged by the most people in the last 7 days (ties: the latest).
top_album as (
  select title, artist, count(*)::int as n
  from public.reviews
  where created_at > now() - interval '7 days'
  group by album_id, title, artist
  order by count(*) desc, max(created_at) desc
  limit 1
),

-- The answers. "who / what" lists at most 30 names (so a big week doesn't
-- make one huge cell); string_agg glues them together with ", " in between.
answers ("#", question, "last 7 days", "the 7 days before", "all time", "who / what") as (
  select 1, 'New accounts (not you)',
    (select count(*) from public.profiles p
      where p.id not in (select id from me) and p.created_at > now() - interval '7 days')::int,
    (select count(*) from public.profiles p
      where p.id not in (select id from me)
        and p.created_at > now() - interval '14 days' and p.created_at <= now() - interval '7 days')::int,
    (select count(*) from public.profiles p where p.id not in (select id from me))::int,
    (select string_agg(name, ', ') from (
      select coalesce('@' || p.username, '(no username yet)') as name
      from public.profiles p
      where p.id not in (select id from me) and p.created_at > now() - interval '7 days'
      order by p.created_at
      limit 30) x)

  union all
  -- Signed up but never clicked the confirmation link: stuck at the email step.
  select 2, 'Signed up, never confirmed the email',
    (select count(*) from auth.users
      where email_confirmed_at is null and created_at > now() - interval '7 days')::int,
    (select count(*) from auth.users
      where email_confirmed_at is null
        and created_at > now() - interval '14 days' and created_at <= now() - interval '7 days')::int,
    (select count(*) from auth.users where email_confirmed_at is null)::int,
    null

  union all
  select 3, 'Logged in (not you)',
    (select count(*) from auth.users u
      where u.id not in (select id from me) and u.last_sign_in_at > now() - interval '7 days')::int,
    null,
    (select count(*) from auth.users u
      where u.id not in (select id from me) and u.last_sign_in_at is not null)::int,
    null

  union all
  select 4, 'Active people (not you)',
    (select count(*) from people where active_1)::int,
    (select count(*) from people where active_2)::int,
    (select count(distinct user_id) from activity where user_id not in (select id from me))::int,
    (select string_agg(name, ', ') from (
      select name from people where active_1 order by name limit 30) x)

  union all
  -- Active last week AND the week before: the people who came back.
  select 5, 'Came back: active both weeks (not you)',
    (select count(*) from people where active_1 and active_2)::int,
    null,
    null,
    (select string_agg(name, ', ') from (
      select name from people where active_1 and active_2 order by name limit 30) x)

  union all
  select 6, 'Albums logged (everyone)',
    (select count(*) from public.reviews where created_at > now() - interval '7 days')::int,
    (select count(*) from public.reviews
      where created_at > now() - interval '14 days' and created_at <= now() - interval '7 days')::int,
    (select count(*) from public.reviews)::int,
    null

  union all
  select 7, '…of those, with a written review',
    (select count(*) from public.reviews
      where text <> '' and created_at > now() - interval '7 days')::int,
    (select count(*) from public.reviews
      where text <> ''
        and created_at > now() - interval '14 days' and created_at <= now() - interval '7 days')::int,
    (select count(*) from public.reviews where text <> '')::int,
    null

  union all
  select 8, 'Songs rated (everyone)',
    (select count(*) from public.track_ratings where created_at > now() - interval '7 days')::int,
    (select count(*) from public.track_ratings
      where created_at > now() - interval '14 days' and created_at <= now() - interval '7 days')::int,
    (select count(*) from public.track_ratings)::int,
    null

  union all
  -- Public and private lists both count.
  select 9, 'Lists made (everyone)',
    (select count(*) from public.lists where created_at > now() - interval '7 days')::int,
    (select count(*) from public.lists
      where created_at > now() - interval '14 days' and created_at <= now() - interval '7 days')::int,
    (select count(*) from public.lists)::int,
    null

  union all
  -- The Phase 1 goal: logged at least one album in EACH of the last 3 weeks.
  select 10, 'GOAL: logged an album 3 weeks in a row (not you)',
    (select count(*) from people where logged_1 and logged_2 and logged_3)::int,
    null,
    null,
    (select string_agg(name, ', ') from (
      select name from people where logged_1 and logged_2 and logged_3 order by name limit 30) x)

  union all
  select 11, 'New follows (everyone)',
    (select count(*) from public.follows where created_at > now() - interval '7 days')::int,
    (select count(*) from public.follows
      where created_at > now() - interval '14 days' and created_at <= now() - interval '7 days')::int,
    (select count(*) from public.follows)::int,
    null

  union all
  select 12, 'Most-logged album, last 7 days',
    (select n from top_album),
    null,
    null,
    (select title || ' — ' || artist from top_album)
)

select * from answers order by "#";
