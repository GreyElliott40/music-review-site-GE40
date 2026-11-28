-- ============================================================
-- Flipside database schema (Milestone 2, item 1)
-- Paste all of this into Supabase → SQL Editor → New query → Run.
-- Safe to run more than once: it only creates what's missing and replaces
-- the functions, triggers and policies with the versions below.
-- Changes:
--   item 1: profiles, reviews, RLS, triggers
--   item 2: the sign-up trigger saves the username chosen on the sign-up form
--
-- Tables:
--   profiles  one row per user, created automatically at sign-up
--   reviews   one row per (user, album)
--
-- Row Level Security (RLS) is turned on for BOTH tables before any policy is
-- added. With RLS on, a table allows nothing except what a policy allows:
--   - anyone (signed in or not) can read profiles and reviews
--   - only the signed-in owner can insert, update or delete their own rows
--
-- How the localStorage reviews (reviews.js) map onto this table (for item 3):
--   albumId → album_id      title → title        artist → artist
--   year "" → year null     coverUrl → cover_url
--   rating 0 → rating null  (0 means "no rating" in localStorage)
--   liked → liked           text → text          savedAt → created_at / updated_at
-- ============================================================


-- ---------- profiles ----------
create table if not exists public.profiles (
  -- Same id as the Supabase Auth user. Deleting the user deletes the profile.
  id uuid primary key references auth.users (id) on delete cascade,
  -- Filled in during sign-up (item 2). 3–20 lowercase letters, numbers or underscores.
  -- unique still allows several NULLs, so new profiles without one are fine.
  username text unique
    constraint username_format check (username ~ '^[a-z0-9_]{3,20}$'),
  display_name text
    constraint display_name_length check (char_length(display_name) between 1 and 50),
  created_at timestamptz not null default now()
);


-- ---------- reviews ----------
create table if not exists public.reviews (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  -- The MusicBrainz release-group id (always a UUID).
  album_id uuid not null,
  -- Album info saved with the review, so lists never need to call MusicBrainz.
  title text not null
    constraint title_length check (char_length(title) between 1 and 500),
  artist text not null
    constraint artist_length check (char_length(artist) between 1 and 500),
  -- Four-digit year, or null if MusicBrainz doesn't know it.
  year text
    constraint year_format check (year ~ '^[0-9]{4}$'),
  -- Only Cover Art Archive addresses, so a public profile can't be made to
  -- load images from anywhere else.
  cover_url text
    constraint cover_url_source check (cover_url like 'https://coverartarchive.org/%'),
  -- null = no rating; otherwise 0.5 to 5 in half steps.
  rating numeric(2, 1)
    constraint rating_half_steps check (rating >= 0.5 and rating <= 5 and rating * 2 = trunc(rating * 2)),
  liked boolean not null default false,
  text text not null default ''
    constraint text_length check (char_length(text) <= 1000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- One review per album per user.
  constraint one_review_per_album unique (user_id, album_id),
  -- Same rule as the site: a rating, a heart or some text, at least one.
  constraint not_empty check (rating is not null or liked or text <> '')
);

-- For "average rating per album" later. (user_id is already indexed by the unique constraint.)
create index if not exists reviews_album_id_idx on public.reviews (album_id);


-- ---------- updated_at trigger ----------
-- Sets updated_at to the current time on every update, so the browser can't fake it.
create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists reviews_set_updated_at on public.reviews;
create trigger reviews_set_updated_at
  before update on public.reviews
  for each row execute function public.set_updated_at();


-- ---------- create a profile at sign-up ----------
-- Runs whenever Supabase Auth adds a user. "security definer" lets it insert into
-- profiles even though the new user isn't signed in yet.
-- The sign-up form sends the chosen username along with the sign-up
-- (raw_user_meta_data.username). It's saved if it has the right format and is
-- still free. If not (someone took it a moment earlier), the profile is created
-- without a username and the site asks for one after the first log-in.
-- Sign-up itself never fails because of the username.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  wanted text := lower(new.raw_user_meta_data ->> 'username');
begin
  if wanted ~ '^[a-z0-9_]{3,20}$' then
    begin
      insert into public.profiles (id, username) values (new.id, wanted);
      return new;
    exception when unique_violation then
      -- Username taken: fall through and create the profile without one.
    end;
  end if;
  insert into public.profiles (id) values (new.id) on conflict (id) do nothing;
  return new;
end;
$$;

-- Only the trigger should ever run this function.
revoke execute on function public.handle_new_user() from public, anon, authenticated;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();


-- ---------- Row Level Security ----------
alter table public.profiles enable row level security;
alter table public.reviews enable row level security;

-- Table permissions: visitors (anon) may only read; signed-in users (authenticated)
-- may also write. RLS policies below then limit WHICH rows they can write.
-- TRUNCATE isn't covered by RLS, so nobody but the database owner gets it.
revoke all on public.profiles, public.reviews from anon, authenticated;
grant select on public.profiles, public.reviews to anon, authenticated;
grant insert, update, delete on public.profiles, public.reviews to authenticated;

-- (select auth.uid()) is the signed-in user's id. Wrapping it in "select" makes
-- Postgres work it out once per query instead of once per row.

-- profiles
drop policy if exists "Profiles are readable by everyone" on public.profiles;
create policy "Profiles are readable by everyone"
  on public.profiles for select
  to anon, authenticated
  using (true);

drop policy if exists "Users can create their own profile" on public.profiles;
create policy "Users can create their own profile"
  on public.profiles for insert
  to authenticated
  with check ((select auth.uid()) = id);

drop policy if exists "Users can update their own profile" on public.profiles;
create policy "Users can update their own profile"
  on public.profiles for update
  to authenticated
  using ((select auth.uid()) = id)
  with check ((select auth.uid()) = id);

drop policy if exists "Users can delete their own profile" on public.profiles;
create policy "Users can delete their own profile"
  on public.profiles for delete
  to authenticated
  using ((select auth.uid()) = id);

-- reviews
drop policy if exists "Reviews are readable by everyone" on public.reviews;
create policy "Reviews are readable by everyone"
  on public.reviews for select
  to anon, authenticated
  using (true);

drop policy if exists "Users can add their own reviews" on public.reviews;
create policy "Users can add their own reviews"
  on public.reviews for insert
  to authenticated
  with check ((select auth.uid()) = user_id);

drop policy if exists "Users can update their own reviews" on public.reviews;
create policy "Users can update their own reviews"
  on public.reviews for update
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "Users can delete their own reviews" on public.reviews;
create policy "Users can delete their own reviews"
  on public.reviews for delete
  to authenticated
  using ((select auth.uid()) = user_id);


-- ---------- Check ----------
-- The SQL Editor shows the result of this last query: both rows should say
-- rls_enabled = true, with 4 policies each.
select
  c.relname as table_name,
  c.relrowsecurity as rls_enabled,
  (select count(*) from pg_policies p
    where p.schemaname = 'public' and p.tablename = c.relname) as policies
from pg_class c
where c.relnamespace = 'public'::regnamespace
  and c.relname in ('profiles', 'reviews')
order by c.relname;
