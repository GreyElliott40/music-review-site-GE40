/* ============================================================
   supabase.js — creates the ONE Supabase client every page shares.
   Load order on each page:
     1. the Supabase library from the CDN (defines the global "supabase")
     2. this file (defines "supabaseClient")
     3. the page's own scripts
   Nothing uses the client yet: sign-up/log-in is Milestone 2 item 2,
   and saving reviews to the database is item 3.
   ============================================================ */


const SUPABASE_URL = "https://pleyxkcbtjneanhzocug.supabase.co";

// Why it's safe to put this key in public code:
// The PUBLISHABLE key only identifies the project. It gives the same access as an
// anonymous visitor, and what that visitor may read or write is decided by the
// database's Row Level Security policies (supabase/schema.sql), not by the key.
// Every visitor's browser has to see this key anyway, so hiding it isn't possible.
// NEVER put the SECRET key (sb_secret_...) or the database password in this
// project: those skip Row Level Security entirely.
const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_3Kf0h5Yxq9m0c03Zq0dLfA_oq69aXtc";


// Links in Supabase emails (confirm email, reset password) bring the result after
// a "#" in the address, including errors like an expired link. The client reads it
// and then removes it, so keep a copy for login.js and reset-password.js.
const urlHashAtLoad = window.location.hash;


// The CDN library creates a global named "supabase", so our client gets a
// different name ("supabaseClient") to avoid clashing with it.
// If the library didn't load (CDN down, blocked by an extension...), the client
// is null and the rest of the site keeps working as before.
let supabaseClient = null;

if (window.supabase && typeof window.supabase.createClient === "function") {
  supabaseClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY);
} else {
  console.warn("Supabase library didn't load; account features are unavailable.");
}
