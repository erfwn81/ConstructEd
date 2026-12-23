"use client";

import { useCallback, useEffect, useState } from "react";

/**
 * Loads something when a screen opens, and again when it comes back into view
 * or the version changes. What is there stays on screen in the meantime.
 */
export function useLoad<T>(load: () => Promise<T>, version?: unknown) {
  const [state, setState] = useState<{ result?: T; error?: unknown }>({});
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let isLatest = true;
    load().then(
      (result) => isLatest && setState({ result }),
      (error: unknown) => isLatest && setState((old) => ({ ...old, error })),
    );
    return () => {
      isLatest = false;
    };
  }, [load, version, attempt]);

  const reload = useCallback(() => {
    setState(({ result }) => ({ result }));
    setAttempt((count) => count + 1);
  }, []);
  return { ...state, reload };
}
