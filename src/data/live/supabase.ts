import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Outcome } from "../types.ts";
import { SUPABASE_PUBLISHABLE_KEY, SUPABASE_URL } from "./setup.ts";

let client: SupabaseClient | undefined;

/** One client for the whole tab, made when it is first needed. */
export function supabase(): SupabaseClient {
  client ??= createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY);
  return client;
}

/** The database said no, in words meant for the student. */
export class Refusal extends Error {
  /** RM400: against the rules. RM401: sign in first. RM404: not here, or not yours to see. */
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}

/** No answer came back, so the network or the server is down. */
export class NoAnswer extends Error {}

const LONGEST_WAIT_MS = 15_000;

/**
 * Runs one of the database functions in supabase/migrations. They are the only
 * way in: the tables themselves are closed to everyone.
 */
export async function ask<T>(from: SupabaseClient, name: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error, status } = await from.rpc(name, args).abortSignal(AbortSignal.timeout(LONGEST_WAIT_MS));
  if (!error) return data as T;
  if (error.code?.startsWith("RM")) throw new Refusal(error.code, error.message);
  // An id in the address bar that isn't an id at all.
  if (error.code === "22P02") throw new Refusal("RM404", "This isn't here. Check the link.");
  if (status === 0 || status >= 500) throw new NoAnswer(error.message);
  // Anything else is a mistake in the setup, such as a migration that hasn't run.
  console.error(`${name} failed`, error);
  throw new Error(error.message);
}

export const TRY_AGAIN = "That didn't go through. Check your connection and try again.";

/** The words to show for something that went wrong. */
export function wordsFor(error: unknown): string {
  return error instanceof Refusal ? error.message : TRY_AGAIN;
}

export async function outcomeOf(action: Promise<unknown>): Promise<Outcome> {
  try {
    await action;
    return { ok: true };
  } catch (error) {
    return { ok: false, message: wordsFor(error) };
  }
}
