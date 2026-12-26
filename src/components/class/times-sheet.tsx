"use client";

import { useState } from "react";
import type { FreeTime } from "@/core/free-times.ts";
import { useClassData, useClassSnapshot } from "@/data/class-data-context.tsx";
import { useAction } from "@/data/use-action.ts";
import { Button } from "../ui/button.tsx";
import { Problem, Sheet } from "../ui/sheet.tsx";
import { FreeTimeGrid } from "./free-time-grid.tsx";
import { peopleCount } from "./words.ts";

/** The last step before a group: the times the student can meet. */
export function TimesSheet({ save = "Find my group", onClose }: { save?: string; onClose: () => void }) {
  const data = useClassData();
  const { me, taps } = useClassSnapshot();
  const [chosen, setChosen] = useState<FreeTime[]>(me.freeTimes);
  const { busy, problem, run, clearProblem } = useAction();

  return (
    <Sheet title="When are you free?" onClose={onClose}>
      <p className="mb-4">Your group will have a time in common. Classmates don&apos;t see this grid.</p>
      <FreeTimeGrid
        chosen={chosen}
        onChange={(times) => {
          setChosen(times);
          clearProblem();
        }}
      />
      <div className="mt-5">
        <Problem>{problem}</Problem>
        <Button
          look={taps.lost ? "amber" : "deep"}
          className="w-full"
          disabled={busy}
          onClick={async () => {
            if (await run(() => data.saveFreeTimes(chosen))) onClose();
          }}
        >
          {save}
        </Button>
      </div>
    </Sheet>
  );
}

/** "I don't know anyone here": the same grid, with no topic to type first. */
export function FirstDaySheet({ onClose }: { onClose: () => void }) {
  const data = useClassData();
  const { me, taps, firstDay } = useClassSnapshot();
  const [chosen, setChosen] = useState<FreeTime[]>(me.freeTimes);
  const { busy, problem, run, clearProblem } = useAction();

  if (taps.firstDay) {
    return (
      <Sheet title="You're on the list" onClose={onClose}>
        <p className="mb-5">We&apos;re finding you a first-day group. You can keep chatting in the meantime.</p>
        <Problem>{problem}</Problem>
        <Button
          look="outline"
          className="w-full"
          disabled={busy}
          onClick={async () => {
            if (await run(() => data.clearTap("first-day"))) onClose();
          }}
        >
          Take me off the list
        </Button>
      </Sheet>
    );
  }

  return (
    <Sheet title="Find people to sit with" onClose={onClose}>
      <p className="mb-4">
        Three or four of you, free at the same time, no topic needed.
        {firstDay !== null && ` ${peopleCount(firstDay)} are looking right now.`}
      </p>
      <h3 className="mb-2 font-bold">When are you free?</h3>
      <FreeTimeGrid
        chosen={chosen}
        onChange={(times) => {
          setChosen(times);
          clearProblem();
        }}
      />
      <div className="mt-5">
        <Problem>{problem}</Problem>
        <Button
          look="deep"
          className="w-full"
          disabled={busy}
          onClick={async () => {
            const saved = await run(() => data.saveFreeTimes(chosen));
            if (saved && (await run(() => data.tapFirstDay()))) onClose();
          }}
        >
          Find my group
        </Button>
      </div>
    </Sheet>
  );
}
