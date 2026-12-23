/**
 * Runs one thing at a time. A call during a run waits for one more run, and
 * everyone who calls meanwhile shares it, so ten live events in a row cost two
 * requests. When a call resolves, a run that started after it has finished.
 */
export function oneAtATime(run: () => Promise<void>): () => Promise<void> {
  let last: Promise<void> = Promise.resolve();
  let next: Promise<void> | null = null;
  return () => {
    next ??= last = last
      .catch(() => {})
      .then(() => {
        next = null;
        return run();
      });
    return next;
  };
}
