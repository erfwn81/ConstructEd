"use client";

import { useId, useState } from "react";
import { LONGEST_NAME } from "@/core/message-rules.ts";
import { useAction, useClassData, useClassSnapshot } from "@/data/class-data-context.tsx";
import type { StudyGroup } from "@/data/types.ts";
import { Button } from "../ui/button.tsx";
import { Problem, Sheet } from "../ui/sheet.tsx";

/**
 * Agreeing to show names. Until everyone has, it says the same thing to
 * everyone, so nobody can tell who is waiting or who would rather not.
 */
export function NamesPanel({ group }: { group: StudyGroup }) {
  const data = useClassData();
  const [asking, setAsking] = useState(false);
  const { busy, run } = useAction();
  const { shown, iAgreed } = group.names;

  if (shown) {
    return (
      <p role="status" className="text-center text-[15px] text-balance">
        Everyone agreed to show names. They stay in this group.
      </p>
    );
  }
  return (
    <div className="flex items-center justify-between gap-3 lg:justify-center lg:gap-6">
      <p className="text-[15px] leading-snug">Names appear when everyone agrees</p>
      {iAgreed ? (
        <Button
          look="outlineOnDeep"
          className="shrink-0"
          disabled={busy}
          onClick={() => run(() => data.agreeToNames(group.id, null))}
        >
          Take back my yes
        </Button>
      ) : (
        <Button look="white" className="shrink-0" onClick={() => setAsking(true)}>
          Show my name
        </Button>
      )}
      {asking && <NameSheet groupId={group.id} onClose={() => setAsking(false)} />}
    </div>
  );
}

function NameSheet({ groupId, onClose }: { groupId: string; onClose: () => void }) {
  const data = useClassData();
  const { me } = useClassSnapshot();
  const [name, setName] = useState(me.realName);
  const { busy, problem, run, clearProblem } = useAction();
  const inputId = useId();
  const hintId = useId();

  return (
    <Sheet title="Show my name" onClose={onClose}>
      <form
        onSubmit={async (event) => {
          event.preventDefault();
          if (await run(() => data.agreeToNames(groupId, name))) onClose();
        }}
      >
        <p className="mb-4">
          If everyone agrees, all your names appear together, only in this group. If not, nothing is shown, and nobody
          is told why.
        </p>
        <label htmlFor={inputId} className="mb-1.5 block font-bold">
          Your name, the way your group should see it
        </label>
        <input
          id={inputId}
          type="text"
          data-first-focus
          autoComplete="name"
          maxLength={LONGEST_NAME}
          aria-describedby={data.mode === "demo" ? hintId : undefined}
          value={name}
          onFocus={(event) => event.target.select()}
          onChange={(event) => {
            setName(event.target.value);
            clearProblem();
          }}
          className="h-13 w-full rounded-full border-2 border-seat bg-white px-5 text-lg text-ink"
        />
        {data.mode === "demo" && (
          <p id={hintId} className="mt-2 text-[15px]">
            This is a sample name. Type yours if you like. It stays in this tab.
          </p>
        )}
        <div className="mt-4">
          <Problem>{problem}</Problem>
          <Button type="submit" look="deep" className="w-full" disabled={busy}>
            Show my name
          </Button>
        </div>
      </form>
    </Sheet>
  );
}
