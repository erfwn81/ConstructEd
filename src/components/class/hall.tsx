"use client";

import { useState } from "react";
import { SMALLEST_SHOWN_COUNT } from "@/core/counts.ts";
import { listFreeTimes } from "@/core/free-times.ts";
import { useClassData, useClassLinks, useClassSnapshot } from "@/data/class-data-context.tsx";
import type { ClassSnapshot, GroupSuggestion, LitTopic, TapKind } from "@/data/types.ts";
import { useAction } from "@/data/use-action.ts";
import { GroupSeats } from "../group/group-seats.tsx";
import { Button, ButtonLink } from "../ui/button.tsx";
import { useKeepFocus } from "../ui/keep-focus.ts";
import { SeatingChart } from "./seating-chart.tsx";
import { ShareButton } from "./share-link.tsx";
import { freeTogether, groupTitle, helpSentence, peopleCount } from "./words.ts";

/**
 * The blue part of the class screen. It shows one thing at a time: who is lost,
 * then that a group is being found, then the group itself.
 */
export function Hall({
  onNeedTimes,
  onShowOpenGroups,
  onJoined,
}: {
  onNeedTimes: () => void;
  onShowOpenGroups: () => void;
  onJoined: (groupId: string) => void;
}) {
  const snapshot = useClassSnapshot();
  const { course, suggestion } = snapshot;

  return (
    <section
      {...useKeepFocus<HTMLElement>()}
      aria-label="Lecture hall"
      className="surface-deep shrink-0 px-4 pt-3 pb-11 focus:outline-none sm:px-6 short:pt-1.5 short:pb-9 writing:hidden lg:flex lg:min-h-0 lg:flex-col lg:overflow-y-auto lg:px-10 lg:pt-8 lg:pb-10"
    >
      <header className="mb-2 flex items-baseline justify-between gap-3 lg:mb-4">
        <h1 className="text-xl leading-tight font-extrabold lg:text-3xl">{course.name}</h1>
        <p className="shrink-0 text-[15px] text-pale">{peopleCount(course.people)}</p>
      </header>
      <WaysOn onShowOpenGroups={onShowOpenGroups} />
      <div className="lg:my-auto lg:py-6">
        <p role="status" className="sr-only">
          {suggestion ? `${groupTitle(suggestion.topic)} is ready for you to look at.` : ""}
        </p>
        {suggestion ? (
          <SuggestedGroup key={suggestion.id} suggestion={suggestion} onJoined={onJoined} />
        ) : (
          <SeatsAndTopics snapshot={snapshot} onNeedTimes={onNeedTimes} />
        )}
      </div>
    </section>
  );
}

/** From here to the student's own groups, to groups with a seat left, and to private messages. */
function WaysOn({ onShowOpenGroups }: { onShowOpenGroups: () => void }) {
  const { groups, privateChats, me } = useClassSnapshot();
  const links = useClassLinks();
  const newCount = privateChats.filter((chat) => chat.isNew).length;
  const privately = (
    <ButtonLink
      key="private"
      href={links.privately()}
      look={newCount > 0 ? "white" : "outlineOnDeep"}
      className="shrink-0 px-4 text-[15px]"
    >
      {newCount === 0 ? "Private messages" : newCount === 1 ? "New private message" : `${newCount} new private messages`}
    </ButtonLink>
  );
  return (
    <div className="no-scrollbar -mx-4 mb-2 flex gap-2 overflow-x-auto px-4 py-1 sm:-mx-6 sm:px-6 short:mb-0.5 lg:mx-0 lg:mb-4 lg:flex-wrap lg:px-0">
      {/* First in the row while there is something new, where a phone doesn't cut it off. */}
      {me.privateIsOn && newCount > 0 && privately}
      {groups.length > 0 && (
        <nav aria-label="Your groups" className="flex shrink-0 gap-2 lg:shrink lg:flex-wrap">
          {groups.map((group) => (
            <ButtonLink key={group.id} href={links.group(group.id)} look="white" className="shrink-0 px-4 text-[15px]">
              <span aria-hidden="true" className="flex gap-0.5">
                {group.seats.map((seat) => (
                  <span key={seat.identity.id} className="seat-shape h-3 w-3.5 bg-seat" />
                ))}
              </span>
              {group.topic === null ? "First-day group" : `Group on ${group.topic}`}
            </ButtonLink>
          ))}
        </nav>
      )}
      <Button
        look="outlineOnDeep"
        className="shrink-0 px-4 text-[15px]"
        aria-haspopup="dialog"
        onClick={onShowOpenGroups}
      >
        Open groups
      </Button>
      {me.privateIsOn && newCount === 0 && privately}
    </div>
  );
}

function SeatsAndTopics({ snapshot, onNeedTimes }: { snapshot: ClassSnapshot; onNeedTimes: () => void }) {
  const { course, topics, taps, me } = snapshot;
  const [pickedId, setPickedId] = useState<string | null>(null);

  // What the student is lost on comes first, then what they picked here, then
  // what they offered to help with, then the biggest.
  const wanted = taps.lost?.topicId ?? pickedId ?? taps.gets?.topicId;
  const shown = topics.find((topic) => topic.id === wanted) ?? (taps.lost ? undefined : topics[0]);
  const others = topics.filter((topic) => topic !== shown);
  const waitingFor: TapKind | null = taps.lost ? "lost" : taps.gets ? "gets" : taps.firstDay ? "first-day" : null;

  return (
    <>
      <SeatingChart
        people={course.people}
        lost={shown?.lost ?? null}
        lostOn={shown?.label ?? null}
        imLost={taps.lost !== null && taps.lost.topicId === shown?.id}
        seed={`${course.id} ${me.id}`}
        className="mx-auto block max-h-[18dvh] min-h-28 w-full short:min-h-20 short:max-h-[17dvh] lg:max-h-[48dvh]"
      />
      <div className="mt-3 short:mt-1.5 lg:mt-6">
        <Headline shown={shown} lostOn={taps.lost?.label ?? null} waiting={waitingFor !== null} onNeedTimes={onNeedTimes} />
        {waitingFor && <Waiting kind={waitingFor} onNeedTimes={onNeedTimes} />}
      </div>
      {!taps.lost && shown && others.length > 0 && (
        <div className="no-scrollbar -mx-4 mt-1.5 flex items-center gap-2 overflow-x-auto px-4 py-1 sm:-mx-6 sm:px-6 lg:mx-0 lg:mt-4 lg:flex-wrap lg:px-0">
          <span className="shrink-0 text-[15px] text-pale">Also lost</span>
          {others.map((topic) => (
            <Button key={topic.id} look="outlineOnDeep" className="shrink-0 px-4 text-[15px]" onClick={() => setPickedId(topic.id)}>
              {topic.label}
            </Button>
          ))}
        </div>
      )}
    </>
  );
}

function Headline({
  shown,
  lostOn,
  waiting,
  onNeedTimes,
}: {
  shown: LitTopic | undefined;
  lostOn: string | null;
  waiting: boolean;
  onNeedTimes: () => void;
}) {
  const data = useClassData();
  const { me, course } = useClassSnapshot();
  const { busy, problem, run } = useAction();

  if (course.people < SMALLEST_SHOWN_COUNT) {
    return (
      <div className="flex items-center justify-between gap-4">
        <p className="text-lg leading-snug font-bold lg:text-2xl">
          {course.people === 1 ? "You're the first one here. " : "There are two of you so far. "}
          It takes three for seats to light up.
        </p>
        <ShareButton look="white" className="shrink-0">
          Share the link
        </ShareButton>
      </div>
    );
  }
  if (!shown) {
    return (
      <p className="text-lg leading-snug font-bold lg:text-2xl">
        {lostOn
          ? `You're lost on ${lostOn}. Seats light up once three people are.`
          : "Nobody is lost right now. Seats light up when three people are lost on the same thing."}
      </p>
    );
  }
  return (
    <>
      <div className="flex items-center justify-between gap-4">
        <h2 aria-live="polite" className="text-[1.35rem] leading-[1.2] font-extrabold lg:text-4xl">
          {shown.lost} seats are lost on {shown.label}
        </h2>
        {!waiting && (
          <Button
            look="amber"
            className="shrink-0"
            disabled={busy}
            onClick={async () => {
              const joined = await run(() => data.tapLost({ topicId: shown.id }));
              if (joined && me.freeTimes.length === 0) onNeedTimes();
            }}
          >
            Sit with them
          </Button>
        )}
      </div>
      <div role="alert">{problem && <p className="mt-2 text-[15px] font-bold">{problem}</p>}</div>
    </>
  );
}

/** While the app looks for a group: what happens next, and how to stop it. */
function Waiting({ kind, onNeedTimes }: { kind: TapKind; onNeedTimes: () => void }) {
  const data = useClassData();
  const { me, taps } = useClassSnapshot();
  const { busy, run } = useAction();
  const needsTimes = me.freeTimes.length === 0;
  const what =
    kind === "lost" ? "a group" : kind === "gets" ? `a group to help with ${taps.gets?.label}` : "a first-day group";

  return (
    <div className="mt-2 flex items-center justify-between gap-3">
      <p role="status" className="text-[15px] leading-snug lg:text-lg">
        {needsTimes
          ? "Say when you're free to get a group."
          : `Finding you ${what}. You're free ${listFreeTimes(me.freeTimes)}.`}
      </p>
      <div className="flex shrink-0 gap-2">
        {needsTimes && (
          <Button look={kind === "lost" ? "amber" : "white"} onClick={onNeedTimes}>
            Pick times
          </Button>
        )}
        <Button look="outlineOnDeep" disabled={busy} onClick={() => run(() => data.clearTap(kind))}>
          Stop
        </Button>
      </div>
    </div>
  );
}

function SuggestedGroup({ suggestion, onJoined }: { suggestion: GroupSuggestion; onJoined: (groupId: string) => void }) {
  const data = useClassData();
  const { busy, problem, run } = useAction();
  const { id, topic, seats, sharedTimes } = suggestion;

  return (
    <div>
      <h2 className="mb-3 text-center text-[1.35rem] leading-[1.2] font-extrabold lg:mb-8 lg:text-4xl">{groupTitle(topic)}</h2>
      <GroupSeats seats={seats} />
      <p className="mx-auto mt-1 max-w-[30rem] text-center leading-snug text-balance lg:mt-6 lg:text-lg">
        {helpSentence(topic, seats)} {freeTogether(sharedTimes)}
      </p>
      <div role="alert">{problem && <p className="mt-2 text-center font-bold">{problem}</p>}</div>
      <div className="mt-3 flex justify-center gap-3 lg:mt-6">
        <Button look="outlineOnDeep" disabled={busy} onClick={() => run(() => data.answerSuggestion(id, false))}>
          Not this one
        </Button>
        <Button
          look={topic === null ? "white" : "amber"}
          disabled={busy}
          onClick={async () => {
            if (await run(() => data.answerSuggestion(id, true))) onJoined(id);
          }}
        >
          Join this group
        </Button>
      </div>
    </div>
  );
}
