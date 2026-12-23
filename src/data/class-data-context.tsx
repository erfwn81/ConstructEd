"use client";

import { createContext, use, useCallback, useState, useSyncExternalStore, type ReactNode } from "react";
import type { ClassData, ClassLinks, ClassSnapshot, Outcome } from "./types.ts";

const ClassDataContext = createContext<{ data: ClassData; links: ClassLinks } | null>(null);

export function ClassDataProvider(props: { data: ClassData; links: ClassLinks; children: ReactNode }) {
  const { data, links, children } = props;
  const [value] = useState({ data, links });
  return <ClassDataContext value={value}>{children}</ClassDataContext>;
}

function useClassContext() {
  const value = use(ClassDataContext);
  if (!value) throw new Error("This screen needs a ClassDataProvider around it");
  return value;
}

export function useClassData(): ClassData {
  return useClassContext().data;
}

export function useClassLinks(): ClassLinks {
  return useClassContext().links;
}

export function useClassSnapshot(): ClassSnapshot {
  const data = useClassData();
  return useSyncExternalStore(data.subscribe, data.getSnapshot, data.getSnapshot);
}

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
