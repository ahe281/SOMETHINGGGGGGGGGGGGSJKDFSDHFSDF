// lib/auth.js
// ─────────────────────────────────────────────────────────────────────────────
// All authentication methods — powered by Supabase Auth
// Replaces Firebase auth.js (email/password, GitHub OAuth, Phone OTP)
// ─────────────────────────────────────────────────────────────────────────────
import { supabase } from "./supabase";
import { createUserProfile, getUserProfile } from "./db";

// ─── EMAIL / PASSWORD ─────────────────────────────────────────────────────────

/**
 * Register a new user with email + password.
 * Creates a profile row in public.profiles automatically via DB trigger,
 * but we also upsert here in case the trigger is not configured.
 */
export async function registerWithEmail(email, password, displayName) {
  const { data, error } = await supabase.auth.signUp({
    email,
    password,
    options: {
      data: { display_name: displayName, full_name: displayName },
    },
  });
  if (error) throw error;

  const user = data.user;
  if (user) {
    // Upsert profile (safe even if trigger already created it)
    await createUserProfile(user.id, { display_name: displayName, email });
  }
  return user;
}

export async function loginWithEmail(email, password) {
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) throw error;
  return data.user;
}

// ─── GITHUB OAUTH ─────────────────────────────────────────────────────────────

/**
 * Redirects the browser to GitHub for OAuth.
 * On return, Supabase handles the session automatically.
 * Use onAuth() to detect the signed-in user after the redirect.
 */
export async function loginWithGithub() {
  const { error } = await supabase.auth.signInWithOAuth({
    provider: "github",
    options: { redirectTo: typeof window !== "undefined" ? window.location.origin : undefined },
  });
  if (error) throw error;
  // (page will redirect — no return value)
}

// ─── PHONE / SMS OTP ──────────────────────────────────────────────────────────

/**
 * Send a one-time SMS code to the given phone number.
 * Requires Twilio to be configured in Supabase Dashboard → Auth → Phone.
 */
export async function sendPhoneOTP(phoneNumber) {
  const { error } = await supabase.auth.signInWithOtp({ phone: phoneNumber });
  if (error) throw error;
}

/**
 * Verify the OTP code the user received via SMS.
 */
export async function verifyPhoneOTP(phoneNumber, token) {
  const { data, error } = await supabase.auth.verifyOtp({
    phone: phoneNumber,
    token,
    type: "sms",
  });
  if (error) throw error;

  const user = data.user;
  if (user) {
    const existing = await getUserProfile(user.id);
    if (!existing) {
      await createUserProfile(user.id, {
        display_name: phoneNumber,
        phone: phoneNumber,
      });
    }
  }
  return user;
}

// ─── SIGN OUT ─────────────────────────────────────────────────────────────────

export async function logout() {
  const { error } = await supabase.auth.signOut();
  if (error) throw error;
}

// ─── AUTH STATE ───────────────────────────────────────────────────────────────

/**
 * Subscribe to auth state changes.
 * callback receives the Supabase User object (or null when signed out).
 * Returns an unsubscribe function.
 *
 * Usage:
 *   const unsub = onAuth(user => setUser(user));
 *   // later: unsub();
 */
export function onAuth(callback) {
  // Fire immediately with current session
  supabase.auth.getSession().then(({ data }) => {
    callback(data.session?.user ?? null);
  });

  const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
    callback(session?.user ?? null);
  });

  return () => subscription.unsubscribe();
}

/**
 * Get the currently signed-in user synchronously from the cached session.
 * Returns null if not signed in.
 */
export async function getCurrentUser() {
  const { data } = await supabase.auth.getUser();
  return data.user ?? null;
}
