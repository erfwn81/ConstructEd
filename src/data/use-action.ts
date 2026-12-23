"use client";

import { useCallback, useState } from "react";
import type { Outcome } from "./types.ts";

/**
 * Runs one action at a time and keeps the words to show when it is refused.
 * A dropped connection is reported the same way as any other refusal.
 */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const run = useCallback(async (action: () => Promise<Outcome>): Promise<boolean> => {
    setBusy(true);
    setProblem(null);
    let outcome: Outcome;
    try {
      outcome = await action();
    } catch {
      outcome = { ok: false, message: "That didn't go through. Check your connection and try again." };
    }
    setBusy(false);
    if (!outcome.ok) setProblem(outcome.message);
    return outcome.ok;
  }, []);

  return { busy, problem, run, clearProblem: useCallback(() => setProblem(null), []) };
}
