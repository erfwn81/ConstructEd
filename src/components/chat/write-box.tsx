"use client";

import { useClassSnapshot } from "@/data/class-data-context.tsx";
import { clockText } from "../ui/clock.ts";
import { Composer } from "./composer.tsx";

/** The message box, or why there isn't one right now. A half-typed message waits behind it. */
export function WriteBox(props: Parameters<typeof Composer>[0]) {
  const { iAmMuted, pausedUntil } = useClassSnapshot();
  const reason = iAmMuted
    ? "You're muted in this class. You can read, but not write."
    : pausedUntil !== null
      ? `Chat is paused until ${clockText(pausedUntil)}.`
      : null;
  return (
    <>
      <div role="status">
        {reason && <p className="flex min-h-12 items-center justify-center rounded-3xl bg-pale px-5 py-2 text-center font-bold">{reason}</p>}
      </div>
      <div hidden={reason !== null}>
        <Composer {...props} />
      </div>
    </>
  );
}
