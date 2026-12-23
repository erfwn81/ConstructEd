"use client";

import { useRef } from "react";
import { meetingTimeText } from "@/core/meeting.ts";
import { useClassData } from "@/data/class-data-context.tsx";
import type { GroupMeeting } from "@/data/types.ts";
import { useAction } from "@/data/use-action.ts";
import { Button } from "../ui/button.tsx";
import { CheckIcon } from "../ui/icons.tsx";
import { Problem } from "../ui/sheet.tsx";

/** When and where to meet. It says what the student answered, never what others did. */
export function MeetingCard({ groupId, meeting }: { groupId: string; meeting: GroupMeeting }) {
  const data = useClassData();
  const { busy, problem, run } = useAction();
  const { id, option, isSet, isOver, iSaidYes } = meeting;
  const card = useRef<HTMLElement>(null);
  const answer = (choice: "yes" | "another") => run(() => data.answerMeeting(groupId, id, choice));

  return (
    <section
      ref={card}
      tabIndex={-1}
      aria-label="Meeting"
      className="mx-4 border-b-2 border-pale pt-5 pb-3 focus:outline-none sm:mx-6 short:pt-4 short:pb-2"
    >
      <p role="status" className="flex items-center gap-1.5 text-[15px]">
        {isSet && <CheckIcon size={16} />}
        {isOver
          ? isSet
            ? "This is when you met. Want to do it again?"
            : "That time has passed before everyone said yes."
          : isSet
            ? "Your meeting is set"
            : iSaidYes
              ? "You said yes. It's set once everyone does."
              : "Everyone is free then. Does it work for you?"}
      </p>
      <h2 className="text-xl leading-snug font-extrabold">{meetingTimeText(option)}</h2>
      <p>{option.place}</p>
      {(!isSet || isOver) && (
        <div className="mt-3 flex flex-wrap gap-2 short:mt-2">
          {!iSaidYes && !isOver && (
            <Button
              look="deep"
              disabled={busy}
              onClick={async () => {
                // This button goes away, so hand its focus to the card.
                if (await answer("yes")) card.current?.focus();
              }}
            >
              Yes, that works
            </Button>
          )}
          <Button look="outline" disabled={busy} onClick={() => answer("another")}>
            {isOver ? "Find a new time" : "Ask for another"}
          </Button>
        </div>
      )}
      {problem && (
        <div className="mt-2">
          <Problem>{problem}</Problem>
        </div>
      )}
    </section>
  );
}
