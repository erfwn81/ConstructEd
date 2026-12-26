"use client";

import { listFreeTimes } from "@/core/free-times.ts";
import { LARGEST_GROUP } from "@/core/matching.ts";
import { meetingTimeText } from "@/core/meeting.ts";
import { useClassData, useClassSnapshot } from "@/data/class-data-context.tsx";
import type { OpenGroup } from "@/data/types.ts";
import { useAction } from "@/data/use-action.ts";
import { Button } from "../ui/button.tsx";
import { Problem, Sheet } from "../ui/sheet.tsx";
import { topicTitle } from "./words.ts";

/** Groups with a seat left. It says what they are about and when they can meet, and never who is in one. */
export function OpenGroupsSheet({
  onClose,
  onNeedTimes,
  onJoined,
}: {
  onClose: () => void;
  onNeedTimes: () => void;
  onJoined: (groupId: string) => void;
}) {
  const data = useClassData();
  const { openGroups, me } = useClassSnapshot();
  const { busy, problem, run } = useAction();
  const hasTimes = me.freeTimes.length > 0;

  return (
    <Sheet title="Open groups" onClose={onClose}>
      {openGroups.length > 0 ? (
        <>
          <p className="mb-2">
            {hasTimes ? "These have a seat left and fit your times." : "These have a seat left."} You see who is in one
            when you join it.
          </p>
          <Problem>{problem}</Problem>
          <ul className="divide-y-2 divide-pale">
            {openGroups.map((group) => (
              <Row
                key={group.id}
                group={group}
                busy={busy}
                onJoin={async () => {
                  if (await run(() => data.joinOpenGroup(group.id))) onJoined(group.id);
                }}
              />
            ))}
          </ul>
        </>
      ) : (
        <>
          <Problem>{problem}</Problem>
          <p>
            {hasTimes ? "No group with a seat left fits your times right now." : "No group has a seat left right now."}{" "}
            Tap a button such as &quot;I&apos;m lost&quot; and Rowmate finds you a new one.
          </p>
        </>
      )}
      <Button look="pale" className="mt-4 min-h-12 w-full" onClick={onNeedTimes}>
        {hasTimes ? "Change my free times" : "Only show groups that fit my times"}
      </Button>
    </Sheet>
  );
}

function Row({ group, busy, onJoin }: { group: OpenGroup; busy: boolean; onJoin: () => void }) {
  const { topic, taken, sharedTimes, someoneGetsIt, meets } = group;
  const title = `${topicTitle(topic)}, ${taken} of ${LARGEST_GROUP}`;
  return (
    <li className="flex items-center gap-4 py-4">
      <div className="min-w-0 flex-1">
        <h3 className="text-lg leading-tight font-extrabold wrap-anywhere">{title}</h3>
        <span aria-hidden="true" className="mt-2 mb-1.5 flex gap-1">
          {Array.from({ length: LARGEST_GROUP }, (_, i) => (
            <span key={i} className={`seat-shape h-5 w-6 ${i < taken ? "bg-light" : "border-2 border-seat"}`} />
          ))}
        </span>
        <p className="text-[15px] leading-snug">
          {topic !== null && (someoneGetsIt ? "Someone there gets it. " : "Nobody there gets it yet. ")}
          {meets
            ? `They meet ${meetingTimeText(meets)}. Join if you can make it.`
            : `Free ${listFreeTimes(sharedTimes)}.`}
        </p>
      </div>
      <Button look="deep" className="shrink-0" disabled={busy} aria-label={`Join ${title}`} onClick={onJoin}>
        Join
      </Button>
    </li>
  );
}
