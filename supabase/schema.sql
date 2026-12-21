-- ============================================================
-- Flipside database schema (Milestone 2, item 1)
-- Paste all of this into Supabase → SQL Editor → New query → Run.
-- Safe to run more than once: it only creates what's missing and replaces
-- the functions, triggers and policies with the versions below.
-- Changes:
--   item 1: profiles, reviews, RLS, triggers
--   item 2: the sign-up trigger saves the username chosen on the sign-up form
--   later list: album_ratings view (averages), track_ratings (song ratings),
--               lists + list_items (album lists, ranked or not, public or private)
--   following: follows (who follows whom; used by the Feed page and profiles)
--   display names: display_name_format (no leading "@", no hidden characters)
--   four favorites: favorites (up to 4 albums on a profile) + set_favorites()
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


-- ============================================================
-- Average ratings per album
-- ============================================================
-- A view is a saved query that works like a read-only table. This one adds up
-- everyone's reviews of each album. "security_invoker" makes it follow the
-- reviews table's own Row Level Security (everyone may read reviews anyway).
create or replace view public.album_ratings
with (security_invoker = true) as
select
  album_id,
  round(avg(rating), 2) as average,   -- null if nobody rated it (only hearts/text)
  count(rating)::int    as ratings,   -- how many people gave a star rating
  (count(*) filter (where liked))::int as likes,
  count(*)::int         as reviews
from public.reviews
group by album_id;

-- Read-only: visitors and users may only select from it.
revoke all on public.album_ratings from anon, authenticated;
grant select on public.album_ratings to anon, authenticated;


-- ============================================================
-- Song ratings
-- ============================================================
-- One row per user + song. A "recording" is MusicBrainz's id for a song; it's the
-- same on every edition of an album, so your rating follows the song.
create table if not exists public.track_ratings (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  recording_id uuid not null,
  -- Where it was rated, and the title, so a list of song ratings never needs MusicBrainz.
  album_id uuid not null,
  track_title text not null
    constraint track_title_length check (char_length(track_title) between 1 and 500),
  -- Half stars, 0.5 to 5. To remove a rating, the row is deleted.
  rating numeric(2, 1) not null
    constraint track_rating_half_steps check (rating >= 0.5 and rating <= 5 and rating * 2 = trunc(rating * 2)),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint one_rating_per_song unique (user_id, recording_id)
);

create index if not exists track_ratings_recording_id_idx on public.track_ratings (recording_id);

drop trigger if exists track_ratings_set_updated_at on public.track_ratings;
create trigger track_ratings_set_updated_at
  before update on public.track_ratings
  for each row execute function public.set_updated_at();


-- ============================================================
-- Lists ("Top 10 albums of 2025")
-- ============================================================
create table if not exists public.lists (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  title text not null
    constraint list_title_length check (char_length(title) between 1 and 100),
  description text not null default ''
    constraint list_description_length check (char_length(description) <= 1000),
  is_ranked boolean not null default false,  -- numbered 1, 2, 3 and reorderable
  is_public boolean not null default true,   -- private lists are only visible to their owner
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists lists_user_id_idx on public.lists (user_id);

drop trigger if exists lists_set_updated_at on public.lists;
create trigger lists_set_updated_at
  before update on public.lists
  for each row execute function public.set_updated_at();

-- The albums in a list, with the same album info reviews carry.
create table if not exists public.list_items (
  id uuid primary key default gen_random_uuid(),
  list_id uuid not null references public.lists (id) on delete cascade,
  album_id uuid not null,
  title text not null
    constraint item_title_length check (char_length(title) between 1 and 500),
  artist text not null
    constraint item_artist_length check (char_length(artist) between 1 and 500),
  year text
    constraint item_year_format check (year ~ '^[0-9]{4}$'),
  cover_url text
    constraint item_cover_url_source check (cover_url like 'https://coverartarchive.org/%'),
  position int not null
    constraint item_position_positive check (position >= 1),  -- 1 = first
  added_at timestamptz not null default now(),
  constraint album_once_per_list unique (list_id, album_id)
);

-- At most 100 albums per list.
create or replace function public.limit_list_items()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (select count(*) from public.list_items where list_id = new.list_id) >= 100 then
    raise exception 'A list can hold at most 100 albums' using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

drop trigger if exists list_items_limit on public.list_items;
create trigger list_items_limit
  before insert on public.list_items
  for each row execute function public.limit_list_items();


-- ---------- Row Level Security for the new tables ----------
alter table public.track_ratings enable row level security;
alter table public.lists enable row level security;
alter table public.list_items enable row level security;

revoke all on public.track_ratings, public.lists, public.list_items from anon, authenticated;
grant select on public.track_ratings, public.lists, public.list_items to anon, authenticated;
grant insert, update, delete on public.track_ratings, public.lists, public.list_items to authenticated;

-- track_ratings: anyone reads; only the owner writes.
drop policy if exists "Song ratings are readable by everyone" on public.track_ratings;
create policy "Song ratings are readable by everyone"
  on public.track_ratings for select
  to anon, authenticated
  using (true);

drop policy if exists "Users can add their own song ratings" on public.track_ratings;
create policy "Users can add their own song ratings"
  on public.track_ratings for insert
  to authenticated
  with check ((select auth.uid()) = user_id);

drop policy if exists "Users can update their own song ratings" on public.track_ratings;
create policy "Users can update their own song ratings"
  on public.track_ratings for update
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "Users can delete their own song ratings" on public.track_ratings;
create policy "Users can delete their own song ratings"
  on public.track_ratings for delete
  to authenticated
  using ((select auth.uid()) = user_id);

-- lists: public ones are readable by everyone, private ones only by their owner.
drop policy if exists "Public lists, and your own, are readable" on public.lists;
create policy "Public lists, and your own, are readable"
  on public.lists for select
  to anon, authenticated
  using (is_public or (select auth.uid()) = user_id);

drop policy if exists "Users can create their own lists" on public.lists;
create policy "Users can create their own lists"
  on public.lists for insert
  to authenticated
  with check ((select auth.uid()) = user_id);

drop policy if exists "Users can update their own lists" on public.lists;
create policy "Users can update their own lists"
  on public.lists for update
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "Users can delete their own lists" on public.lists;
create policy "Users can delete their own lists"
  on public.lists for delete
  to authenticated
  using ((select auth.uid()) = user_id);

-- list_items: follow their list. You can see an item if you can see its list,
-- and change it only if the list is yours.
drop policy if exists "Items of visible lists are readable" on public.list_items;
create policy "Items of visible lists are readable"
  on public.list_items for select
  to anon, authenticated
  using (exists (
    select 1 from public.lists l
    where l.id = list_id and (l.is_public or l.user_id = (select auth.uid()))
  ));

drop policy if exists "Users can add to their own lists" on public.list_items;
create policy "Users can add to their own lists"
  on public.list_items for insert
  to authenticated
  with check (exists (
    select 1 from public.lists l where l.id = list_id and l.user_id = (select auth.uid())
  ));

drop policy if exists "Users can change their own lists' items" on public.list_items;
create policy "Users can change their own lists' items"
  on public.list_items for update
  to authenticated
  using (exists (
    select 1 from public.lists l where l.id = list_id and l.user_id = (select auth.uid())
  ))
  with check (exists (
    select 1 from public.lists l where l.id = list_id and l.user_id = (select auth.uid())
  ));

drop policy if exists "Users can remove items from their own lists" on public.list_items;
create policy "Users can remove items from their own lists"
  on public.list_items for delete
  to authenticated
  using (exists (
    select 1 from public.lists l where l.id = list_id and l.user_id = (select auth.uid())
  ));


-- ============================================================
-- Display names
-- ============================================================
-- Profiles can show a display name instead of @username (in reviews, the feed,
-- follower lists). So nobody can pose as someone else, a display name may not
-- start with "@" (that's how usernames look), and it may not contain hidden
-- control characters or start/end with spaces. NULL (no display name) is fine.
-- Dropped and added again so this file stays safe to re-run.
alter table public.profiles drop constraint if exists display_name_format;
alter table public.profiles add constraint display_name_format check (
  display_name = btrim(display_name)
  and display_name !~ '^@'
  and display_name !~ '[[:cntrl:]]'
);


-- ============================================================
-- Following
-- ============================================================
-- One row per "A follows B". Following is one-way (like Letterboxd): B doesn't
-- have to follow back. Who follows whom is public, like on Letterboxd.
-- The two foreign keys get names so the website can say which one to follow
-- when it asks for a follow's profile (there are two links to profiles here).
create table if not exists public.follows (
  follower_id uuid not null,
  followed_id uuid not null,
  created_at timestamptz not null default now(),
  primary key (follower_id, followed_id),  -- you can't follow someone twice
  constraint follows_follower_fkey foreign key (follower_id)
    references public.profiles (id) on delete cascade,
  constraint follows_followed_fkey foreign key (followed_id)
    references public.profiles (id) on delete cascade,
  constraint no_self_follow check (follower_id <> followed_id)
);

-- "Who follows this person?" (the primary key already covers "who does A follow?")
create index if not exists follows_followed_id_idx on public.follows (followed_id);

alter table public.follows enable row level security;

revoke all on public.follows from anon, authenticated;
grant select on public.follows to anon, authenticated;
grant insert, update, delete on public.follows to authenticated;

-- Anyone reads; you can only add, change or remove follows where YOU are the follower.
drop policy if exists "Follows are readable by everyone" on public.follows;
create policy "Follows are readable by everyone"
  on public.follows for select
  to anon, authenticated
  using (true);

drop policy if exists "Users can follow others as themselves" on public.follows;
create policy "Users can follow others as themselves"
  on public.follows for insert
  to authenticated
  with check ((select auth.uid()) = follower_id);

drop policy if exists "Users can update their own follows" on public.follows;
create policy "Users can update their own follows"
  on public.follows for update
  to authenticated
  using ((select auth.uid()) = follower_id)
  with check ((select auth.uid()) = follower_id);

drop policy if exists "Users can unfollow as themselves" on public.follows;
create policy "Users can unfollow as themselves"
  on public.follows for delete
  to authenticated
  using ((select auth.uid()) = follower_id);


-- ============================================================
-- Four favorites
-- ============================================================
-- Up to four albums shown at the top of a profile, in the owner's order.
-- position (1 to 4) is part of the primary key, so nobody can have more than
-- four. The album info is saved with them, like reviews and lists.
create table if not exists public.favorites (
  user_id uuid not null references public.profiles (id) on delete cascade,
  position smallint not null
    constraint favorite_position_range check (position between 1 and 4),
  album_id uuid not null,
  title text not null
    constraint favorite_title_length check (char_length(title) between 1 and 500),
  artist text not null
    constraint favorite_artist_length check (char_length(artist) between 1 and 500),
  year text
    constraint favorite_year_format check (year ~ '^[0-9]{4}$'),
  cover_url text
    constraint favorite_cover_url_source check (cover_url like 'https://coverartarchive.org/%'),
  created_at timestamptz not null default now(),
  primary key (user_id, position),
  constraint album_once_in_favorites unique (user_id, album_id)  -- no album twice
);

alter table public.favorites enable row level security;

revoke all on public.favorites from anon, authenticated;
grant select on public.favorites to anon, authenticated;
grant insert, update, delete on public.favorites to authenticated;

-- Anyone reads (favorites are on public profiles); only you change yours.
drop policy if exists "Favorites are readable by everyone" on public.favorites;
create policy "Favorites are readable by everyone"
  on public.favorites for select
  to anon, authenticated
  using (true);

drop policy if exists "Users can add their own favorites" on public.favorites;
create policy "Users can add their own favorites"
  on public.favorites for insert
  to authenticated
  with check ((select auth.uid()) = user_id);

drop policy if exists "Users can update their own favorites" on public.favorites;
create policy "Users can update their own favorites"
  on public.favorites for update
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "Users can delete their own favorites" on public.favorites;
create policy "Users can delete their own favorites"
  on public.favorites for delete
  to authenticated
  using ((select auth.uid()) = user_id);

-- Saves ALL of your favorites at once. The profile page sends the whole new
-- list after every add, remove or move, e.g.
--   [{"album_id": "...", "title": "...", "artist": "...", "year": "1997", "cover_url": "..."}, ...]
-- and the order of the list becomes positions 1, 2, 3, 4.
-- A function runs as ONE transaction: if anything is wrong (a fifth album,
-- the same album twice, a bad cover address), nothing changes at all, so
-- your old favorites are never lost halfway through.
-- "security invoker" = it runs as YOU, so the policies above still apply:
-- it can only ever delete and add your own rows.
create or replace function public.set_favorites(new_favorites jsonb)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
begin
  delete from public.favorites where user_id = (select auth.uid());
  insert into public.favorites (user_id, position, album_id, title, artist, year, cover_url)
  select
    (select auth.uid()),
    item.n,                                   -- 1st in the list = position 1
    (item.value ->> 'album_id')::uuid,
    item.value ->> 'title',
    item.value ->> 'artist',
    nullif(item.value ->> 'year', ''),        -- "" → no year
    nullif(item.value ->> 'cover_url', '')    -- "" → no cover
  from jsonb_array_elements(new_favorites) with ordinality as item(value, n);
end;
$$;

-- Only signed-in users may call it (visitors have no favorites to save).
revoke execute on function public.set_favorites(jsonb) from public, anon;
grant execute on function public.set_favorites(jsonb) to authenticated;

-- Tell Supabase's API about the new function right away.
notify pgrst, 'reload schema';


-- ---------- Check ----------
-- The SQL Editor shows the result of this last query: all seven tables should
-- say rls_enabled = true, with 4 policies each.
select
  c.relname as table_name,
  c.relrowsecurity as rls_enabled,
  (select count(*) from pg_policies p
    where p.schemaname = 'public' and p.tablename = c.relname) as policies
from pg_class c
where c.relnamespace = 'public'::regnamespace
  and c.relname in ('profiles', 'reviews', 'track_ratings', 'lists', 'list_items', 'follows', 'favorites')
order by c.relname;
