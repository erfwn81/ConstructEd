"use client";

import Link from "next/link";
import { useCallback, useState, type ReactNode } from "react";
import { wordsFor } from "@/data/live/supabase.ts";
import { useLoad } from "@/data/live/use-load.ts";
import { useClassData, useClassLinks, useClassSnapshot } from "@/data/class-data-context.tsx";
import type {
  ClassDetails,
  ClassSettings,
  Identity,
  LoggedAction,
  LookingAfter,
  Outcome,
  ReportedMessage,
  ReportReason,
} from "@/data/types.ts";
import { useAction } from "@/data/use-action.ts";
import { ClassFields, fromDraft, toDraft } from "../account/class-fields.tsx";
import { Button } from "../ui/button.tsx";
import { clockText, dayText } from "../ui/clock.ts";
import { BackIcon } from "../ui/icons.tsx";
import { useKeepFocus } from "../ui/keep-focus.ts";
import { SeatMark } from "../ui/seat-mark.tsx";
import { Problem, Sheet } from "../ui/sheet.tsx";
import { LinesField } from "../ui/text-field.tsx";
import { ClassLink } from "./share-link.tsx";
import { peopleCount } from "./words.ts";

/** What each student can set, and everything for whoever looks after the class. */
export function SettingsScreen() {
  const data = useClassData();
  const links = useClassLinks();
  const { course, me, reportsToReview } = useClassSnapshot();
  const { lookingAfter } = data;

  return (
    <main className="surface-deep min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto w-full max-w-2xl px-5 pt-1 pb-6 sm:px-8 lg:pt-6">
        <Link
          href={links.class}
          className="-ml-2 inline-flex min-h-11 items-center gap-1 rounded-full pr-3 pl-1 text-[15px] font-bold hover:underline"
        >
          <BackIcon />
          Class
        </Link>
        <h1 className="mt-1 text-3xl leading-tight font-extrabold lg:text-4xl">{course.name}</h1>
        <p className="mt-1 text-pale">
          {peopleCount(course.people)}. You&apos;re here as {me.name}.
        </p>
      </div>
      <div className="surface-white min-h-full rounded-t-sheet">
        <div className="mx-auto max-w-2xl space-y-10 px-5 pt-8 pb-14 sm:px-8">
          {lookingAfter && reportsToReview !== null && (
            <LookingAfterTheClass lookingAfter={lookingAfter} reportsToReview={reportsToReview} />
          )}
          <BlockedPeople />
        </div>
      </div>
    </main>
  );
}

function Part({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section {...useKeepFocus<HTMLElement>()} aria-label={title} className="focus:outline-none">
      <h2 className="mb-2 text-2xl leading-tight font-extrabold">{title}</h2>
      {children}
    </section>
  );
}

function BlockedPeople() {
  const data = useClassData();
  const { blocked } = useClassSnapshot();
  return (
    <Part title="People you blocked">
      {blocked.length === 0 ? (
        <p>Nobody. To block someone, tap the three dots next to their name in a chat.</p>
      ) : (
        <People people={blocked} undo="Unblock" onUndo={(id) => data.unblockPerson(id)} />
      )}
    </Part>
  );
}

function People({
  people,
  undo,
  onUndo,
}: {
  people: readonly Identity[];
  undo: string;
  onUndo: (id: string) => Promise<Outcome>;
}) {
  const { busy, problem, run } = useAction();
  return (
    <>
      <Problem>{problem}</Problem>
      <ul className="divide-y-2 divide-pale">
        {people.map(({ id, name, kind }) => (
          <li key={id} className="flex items-center gap-2 py-2">
            <SeatMark kind={kind} />
            <span className="flex-1 font-bold wrap-anywhere">{name}</span>
            <Button look="outline" disabled={busy} aria-label={`${undo} ${name}`} onClick={() => run(() => onUndo(id))}>
              {undo}
            </Button>
          </li>
        ))}
      </ul>
    </>
  );
}

function LookingAfterTheClass({ lookingAfter, reportsToReview }: { lookingAfter: LookingAfter; reportsToReview: number }) {
  // A new report while this page is open loads it again.
  const { result: settings, error, reload } = useLoad(lookingAfter.loadSettings, reportsToReview);
  const { shareLink } = useClassSnapshot();
  const thenReload = useCallback(
    async (action: Promise<Outcome>) => {
      const outcome = await action;
      reload();
      return outcome;
    },
    [reload],
  );

  if (!settings) {
    if (!error) {
      return (
        <p role="status" className="font-bold">
          Loading the settings
        </p>
      );
    }
    return (
      <div>
        <Problem>{wordsFor(error)}</Problem>
        <Button look="deep" onClick={reload}>
          Try again
        </Button>
      </div>
    );
  }
  return (
    <>
      <Reports
        reports={settings.reports}
        onReview={(id, keep) => thenReload(lookingAfter.reviewMessage(id, keep))}
        onMute={(id) => thenReload(lookingAfter.mutePerson(id))}
      />
      <Pause onPause={(minutes) => thenReload(lookingAfter.pauseChat(minutes))} />
      <ClassChat onSet={(isOn) => thenReload(lookingAfter.setClassChat(isOn))} />
      <Part title="Class link">
        <ClassLink link={shareLink ?? ""} />
        <ReplaceLink onReplace={() => thenReload(lookingAfter.replaceLink())} />
      </Part>
      <Details details={settings.details} onSave={(details) => thenReload(lookingAfter.saveDetails(details))} />
      <Part title="Muted people">
        {settings.muted.length === 0 ? (
          <p>Nobody. To mute someone, tap the three dots next to their name in the class chat.</p>
        ) : (
          <People people={settings.muted} undo="Unmute" onUndo={(id) => thenReload(lookingAfter.unmutePerson(id))} />
        )}
      </Part>
      <Log actions={settings.log} />
    </>
  );
}

const REASON_WORDS: Record<ReportReason, string> = {
  mean: "mean or threatening",
  identity: "gives away who someone is",
  spam: "spam",
  other: "something else",
};

function Reports({
  reports,
  onReview,
  onMute,
}: {
  reports: readonly ReportedMessage[];
  onReview: (messageId: string, keep: boolean) => Promise<Outcome>;
  onMute: (identityId: string) => Promise<Outcome>;
}) {
  const { busy, problem, run } = useAction();
  return (
    <Part title="Reported messages">
      <Problem>{problem}</Problem>
      {reports.length === 0 ? (
        <p>Nothing to look at. Three reports hide a message until you decide, so the class is fine without you.</p>
      ) : (
        <ul className="divide-y-2 divide-pale">
          {reports.map(({ messageId, author, text, sentAt, inGroup, isHidden, reasons }) => (
            <li key={messageId} className="py-4 first:pt-1">
              <p className="flex flex-wrap items-center gap-x-2 leading-tight">
                <SeatMark kind={author.kind} />
                <span className="font-bold">{author.name}</span>
                <span className="text-[15px]">
                  {dayText(sentAt)}, {clockText(sentAt)}
                  {inGroup && ", in a small group"}
                </span>
              </p>
              <p className="mt-1.5 rounded-2xl bg-pale px-4 py-2.5 wrap-anywhere whitespace-pre-wrap">{text}</p>
              <p className="mt-1.5 text-[15px]">
                {Object.entries(reasons)
                  .map(([reason, count]) => `${count} said ${REASON_WORDS[reason as ReportReason]}`)
                  .join(", ")}
                . {isHidden ? "Hidden from everyone for now." : "Everyone else can still see it."}
              </p>
              <div className="mt-2.5 flex flex-wrap gap-2">
                <Button look="deep" disabled={busy} onClick={() => run(() => onReview(messageId, false))}>
                  Remove it
                </Button>
                <Button look="outline" disabled={busy} onClick={() => run(() => onReview(messageId, true))}>
                  Keep it
                </Button>
                <Button look="outline" disabled={busy} onClick={() => run(() => onMute(author.id))}>
                  Mute {author.name}
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </Part>
  );
}

function Pause({ onPause }: { onPause: (minutes: number | null) => Promise<Outcome> }) {
  const { pausedUntil } = useClassSnapshot();
  const { busy, problem, run } = useAction();
  return (
    <Part title="Pause for an exam">
      <p className="mb-3">
        {pausedUntil === null
          ? "Nobody can write anywhere in the class, small groups included. It starts again by itself."
          : `All chats are paused until ${clockText(pausedUntil)}.`}
      </p>
      <Problem>{problem}</Problem>
      <div className="flex flex-wrap gap-2">
        {pausedUntil === null ? (
          [1, 2, 3].map((hours) => (
            <Button key={hours} look="outline" disabled={busy} onClick={() => run(() => onPause(hours * 60))}>
              {hours === 1 ? "1 hour" : `${hours} hours`}
            </Button>
          ))
        ) : (
          <Button look="deep" disabled={busy} onClick={() => run(() => onPause(null))}>
            End the pause
          </Button>
        )}
      </div>
    </Part>
  );
}

function ClassChat({ onSet }: { onSet: (isOn: boolean) => Promise<Outcome> }) {
  const { chatIsOn } = useClassSnapshot();
  const { busy, problem, run } = useAction();
  return (
    <Part title="Class chat">
      <p className="mb-3">
        {chatIsOn
          ? "It's on. If you turn it off, the buttons and small groups keep working."
          : "It's off. The buttons and small groups still work. Nothing was deleted, and it comes back when you turn it on."}
      </p>
      <Problem>{problem}</Problem>
      <Button look={chatIsOn ? "outline" : "deep"} disabled={busy} onClick={() => run(() => onSet(!chatIsOn))}>
        {chatIsOn ? "Turn class chat off" : "Turn class chat on"}
      </Button>
    </Part>
  );
}

function ReplaceLink({ onReplace }: { onReplace: () => Promise<Outcome> }) {
  const [isAsking, setIsAsking] = useState(false);
  const { busy, problem, run } = useAction();
  return (
    <>
      <Button look="outline" className="mt-5" aria-haspopup="dialog" onClick={() => setIsAsking(true)}>
        Replace the link
      </Button>
      {isAsking && (
        <Sheet title="Replace the link?" onClose={() => setIsAsking(false)}>
          <p className="mb-5">
            Do this if it got out to people who shouldn&apos;t have it. The old link stops working right away. Everyone
            who is already in the class stays.
          </p>
          <Problem>{problem}</Problem>
          <Button
            look="deep"
            className="min-h-12 w-full"
            disabled={busy}
            onClick={async () => {
              if (await run(onReplace)) setIsAsking(false);
            }}
          >
            Replace the link
          </Button>
        </Sheet>
      )}
    </>
  );
}

function Details({ details, onSave }: { details: ClassDetails; onSave: (details: ClassDetails) => Promise<Outcome> }) {
  const [typed, setTyped] = useState<ReturnType<typeof toDraft> | null>(null);
  const [isSaved, setIsSaved] = useState(false);
  const { busy, problem, run } = useAction();
  const draft = typed ?? toDraft(details);
  const change = (next: typeof draft) => {
    setTyped(next);
    setIsSaved(false);
  };
  return (
    <Part title="Class details">
      <form
        noValidate
        onSubmit={async (event) => {
          event.preventDefault();
          if (!busy && (await run(() => onSave(fromDraft(draft))))) setIsSaved(true);
        }}
      >
        <ClassFields draft={draft} onChange={change} />
        <LinesField
          className="mt-5 mb-6"
          label="Public places where groups can meet"
          hint="Put each place on its own line, such as Library, first floor."
          lines={draft.places}
          onChange={(places) => change({ ...draft, places })}
        />
        <Problem>{problem}</Problem>
        <div className="flex items-center gap-3">
          <Button type="submit" look="deep" className="min-h-12" disabled={busy || typed === null || isSaved}>
            Save the details
          </Button>
          <p role="status">{isSaved && "Saved"}</p>
        </div>
      </form>
    </Part>
  );
}

/** Said the way the log reads: "You muted Quiet Heron". */
function actionWords({ action, about, detail }: LoggedAction): string {
  switch (action) {
    case "delete-message":
      return `removed a message by ${about}`;
    case "keep-message":
      return `kept a reported message by ${about}`;
    case "mute":
      return `muted ${about}`;
    case "unmute":
      return `unmuted ${about}`;
    case "pause-chat":
      return `paused chat for ${Number(detail) === 60 ? "1 hour" : Number(detail) % 60 ? `${detail} minutes` : `${Number(detail) / 60} hours`}`;
    case "resume-chat":
      return "ended the pause";
    case "chat-on":
      return "turned class chat on";
    case "chat-off":
      return "turned class chat off";
    case "replace-link":
      return "replaced the class link";
    case "save-details":
      return "changed the class details";
    case "take-down-topic":
      return "took down a topic";
    default:
      return action;
  }
}

function Log({ actions }: { actions: ClassSettings["log"] }) {
  return (
    <Part title="What was done">
      {actions.length === 0 ? (
        <p>Nothing yet. Everything that you do to look after the class is listed here.</p>
      ) : (
        <ul className="space-y-2">
          {actions.map((entry) => (
            <li key={entry.id} className="leading-snug">
              <span className="font-bold">
                {entry.by === "you" ? "You" : entry.by === "owner" ? "The class owner" : "A helper"} {actionWords(entry)}
              </span>{" "}
              <span className="text-[15px] text-ink/75">
                {dayText(entry.at)}, {clockText(entry.at)}
              </span>
            </li>
          ))}
        </ul>
      )}
    </Part>
  );
}
