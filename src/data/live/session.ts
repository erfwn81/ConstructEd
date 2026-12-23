"use client";

import type { AuthError } from "@supabase/supabase-js";
import { useSyncExternalStore } from "react";
import type { Outcome } from "../types.ts";
import { ask, supabase, TRY_AGAIN } from "./supabase.ts";

export interface Session {
  userId: string;
  email: string;
}

/** Undefined until the browser has looked for an earlier sign-in. */
let current: Session | null | undefined;
let isWatching = false;
const listeners = new Set<() => void>();

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  if (!isWatching) {
    isWatching = true;
    // It answers right away with the sign-in that this browser kept, then again
    // after every change, in other tabs too.
    supabase().auth.onAuthStateChange((_event, session) => {
      const user = session?.user;
      if (current?.userId === user?.id && current !== undefined) return;
      current = user ? { userId: user.id, email: user.email ?? "" } : null;
      for (const each of listeners) each();
    });
  }
  return () => listeners.delete(listener);
}

/** Who is signed in here: undefined while it's being looked up, null for nobody. */
export function useSession(): Session | null | undefined {
  return useSyncExternalStore(
    subscribe,
    () => current,
    () => undefined,
  );
}

/** What is wrong with an address, or null. The link says which class it is for. */
export async function findAddressProblem(email: string, link: string | null): Promise<string | null> {
  return ask<string | null>(supabase(), "check_address", { p_email: email, p_link: link });
}

/** Supabase can be set to send codes of 6 to 10 digits. Ours have 8. */
export const SHORTEST_CODE = 6;
export const LONGEST_CODE = 10;
/** Supabase sends one email a minute to an address. */
export const NEXT_CODE_MS = 60_000;

export async function sendCode(email: string): Promise<Outcome> {
  const { error } = await supabase().auth.signInWithOtp({
    email: email.trim(),
    // Only for emails with a link in them, which is what Supabase sends until
    // the project has its own email service. The link comes back to this page.
    options: { emailRedirectTo: window.location.href.split("#")[0] },
  });
  return toOutcome(error);
}

export async function signInWithCode(email: string, code: string): Promise<Outcome> {
  const { error } = await supabase().auth.verifyOtp({ email: email.trim(), token: code, type: "email" });
  return toOutcome(error);
}

/** Only this browser. A shared library computer shouldn't sign a phone out. */
export async function signOut(): Promise<void> {
  await supabase().auth.signOut({ scope: "local" });
}

const SIGN_IN_WORDS: Record<string, string> = {
  otp_expired: "That code is wrong or too old. Check it, or ask for a new one.",
  over_email_send_rate_limit: "A lot of codes went out just now. Wait a few minutes, then try again.",
  over_request_rate_limit: "That was a lot of tries. Wait a few minutes, then try again.",
  email_address_invalid: "That doesn't look like an email address. Check it for a typo.",
  validation_failed: "That doesn't look right. Check it for a typo.",
  email_address_not_authorized:
    "This copy of Rowmate can't send email to you yet. Whoever runs it has to set up an email service first.",
};

function toOutcome(error: AuthError | null): Outcome {
  if (!error) return { ok: true };
  // The same code covers one address and the whole project. Only the text differs.
  const isTooSoon = error.code === "over_email_send_rate_limit" && /after \d+ second/.test(error.message);
  const words = isTooSoon ? "Wait a minute before asking for another code." : SIGN_IN_WORDS[error.code ?? ""];
  if (!words && error.status) console.error("Signing in failed", error);
  return { ok: false, message: words ?? TRY_AGAIN };
}
