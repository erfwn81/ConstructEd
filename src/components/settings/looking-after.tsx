"use client";

import { useState } from "react";
import { useClassData, useClassSnapshot } from "@/data/class-data-context.tsx";
import { wordsFor } from "@/data/live/supabase.ts";
import type {
  ClassDetails,
  ClassSettings,
  Identity,
  LoggedAction,
  LookingAfter,
  Outcome,
  OwnerSettings,
  ReportedMessage,
  ReportReason,
  TeacherInvitation,
} from "@/data/types.ts";
import { useAction } from "@/data/use-action.ts";
import { useLoad } from "@/data/use-load.ts";
import { ClassFields, fromDraft, toDraft } from "../account/class-fields.tsx";
import { ClassLink, CopyLink } from "../class/share-link.tsx";
import { Button } from "../ui/button.tsx";
import { clockText, dayText } from "../ui/clock.ts";
import { SeatMark } from "../ui/seat-mark.tsx";
import { Problem, Sheet } from "../ui/sheet.tsx";
import { LinesField, TextField } from "../ui/text-field.tsx";
import { Part, People, Switch } from "./parts.tsx";

/** Everything for whoever looks after a real class. Nothing for anyone else. */
export function LookingAfterTheClass() {
  const { lookingAfter } = useClassData();
  const { reportsToReview } = useClassSnapshot();
  return lookingAfter && reportsToReview !== null && <Loaded lookingAfter={lookingAfter} />;
}

function Loaded({ lookingAfter }: { lookingAfter: LookingAfter }) {
  // Again after every action here, and when something changes elsewhere, such
  // as a new report or a helper's answer.
  const { version } = useClassSnapshot();
  const { result: settings, error, reload } = useLoad(lookingAfter.loadSettings, version);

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
        onReview={lookingAfter.reviewMessage}
        onMute={lookingAfter.mutePerson}
      />
      <Pause onPause={lookingAfter.pauseChat} />
      {settings.forOwner && <ForOwner settings={settings.forOwner} lookingAfter={lookingAfter} />}
      <Part title="Muted people">
        {settings.muted.length === 0 ? (
          <p>Nobody. To mute someone, tap the three dots next to their name in the class chat.</p>
        ) : (
          <People people={settings.muted} undo="Unmute" onUndo={lookingAfter.unmutePerson} />
        )}
      </Part>
      <Log actions={settings.log} />
    </>
  );
}

function ForOwner({ settings, lookingAfter }: { settings: OwnerSettings; lookingAfter: LookingAfter }) {
  const { course, shareLink, chatIsOn } = useClassSnapshot();
  return (
    <>
      <Switch
        title="Class chat"
        isOn={chatIsOn}
        whenOn="It's on. If you turn it off, the buttons and small groups keep working."
        whenOff="It's off. The buttons and small groups still work. Nothing was deleted, and it comes back when you turn it on."
        what="class chat"
        onSet={lookingAfter.setClassChat}
      />
      <Part title="Class link">
        <ClassLink link={shareLink ?? ""} />
        <ReplaceLink onReplace={lookingAfter.replaceLink} />
      </Part>
      <Part title="Helpers">
        <p className="mb-1">
          {settings.helpers.length === 0
            ? "Nobody yet. Up to three classmates can look after the class with you."
            : "They see reports, and can remove messages, mute people and pause the chat."}{" "}
          To ask someone, tap the three dots next to their name in the class chat.
        </p>
        <People
          people={settings.helpers.map((helper) => ({
            ...helper,
            note: helper.accepted ? "Helps you" : "Asked, no answer yet",
          }))}
          undo="Remove"
          onUndo={lookingAfter.removeHelper}
        />
      </Part>
      <Teachers
        course={course.name}
        teachers={settings.teachers}
        invitations={settings.invitations}
        onInvite={lookingAfter.inviteTeacher}
        onCancel={lookingAfter.cancelInvitation}
        onRemove={lookingAfter.removeTeacher}
      />
      <Details details={settings.details} onSave={lookingAfter.saveDetails} />
    </>
  );
}

function Teachers({
  course,
  teachers,
  invitations,
  onInvite,
  onCancel,
  onRemove,
}: {
  course: string;
  teachers: readonly Identity[];
  invitations: readonly TeacherInvitation[];
  onInvite: (email: string) => Promise<Outcome>;
  onCancel: (invitationId: string) => Promise<Outcome>;
  onRemove: (identityId: string) => Promise<Outcome>;
}) {
  const [email, setEmail] = useState("");
  const [removing, setRemoving] = useState<Identity | null>(null);
  const invite = useAction();
  const other = useAction();
  return (
    <Part title="Teachers">
      <p className="mb-4">
        A teacher reads and writes in the class chat from the moment they join, under their real name with a Teacher
        label. They never see small groups, private messages or who is behind a nickname.
      </p>
      <Problem>{removing ? null : other.problem}</Problem>
      <ul className="mb-4 divide-y-2 divide-pale empty:hidden">
        {teachers.map((teacher) => (
          <li key={teacher.id} className="flex items-center gap-2 py-2">
            <SeatMark kind="teacher" />
            <span className="flex-1 font-bold wrap-anywhere">{teacher.name}</span>
            <Button
              look="outline"
              aria-haspopup="dialog"
              aria-label={`Remove ${teacher.name}`}
              onClick={() => {
                other.clearProblem();
                setRemoving(teacher);
              }}
            >
              Remove
            </Button>
          </li>
        ))}
        {invitations.map(({ id, email: invited, link }) => (
          <li key={id} className="py-4">
            <p className="leading-snug wrap-anywhere">
              <strong>{invited}</strong> isn&apos;t here yet. Send them this link. It only works for that address.
            </p>
            <CopyLink link={link} label={`Invitation for ${invited}`} copied="Copied. Paste it in an email to them." />
            <div className="flex flex-wrap gap-2">
              <a
                href={invitationEmail(invited, course, link)}
                className="inline-flex min-h-11 items-center rounded-full border-2 border-seat px-5 py-2 leading-tight font-bold text-deep hover:border-deep"
              >
                Write the email
              </a>
              <Button
                look="outline"
                disabled={other.busy}
                aria-label={`Cancel invitation for ${invited}`}
                onClick={() => other.run(() => onCancel(id))}
              >
                Cancel invitation
              </Button>
            </div>
          </li>
        ))}
      </ul>
      <form
        noValidate
        onSubmit={async (event) => {
          event.preventDefault();
          if (!invite.busy && (await invite.run(() => onInvite(email)))) setEmail("");
        }}
      >
        <TextField
          label="Invite a teacher"
          hint="Their school email. You get a link to send them."
          type="email"
          autoComplete="off"
          value={email}
          onChange={(event) => {
            setEmail(event.target.value);
            invite.clearProblem();
          }}
        />
        <div className="mt-3">
          <Problem>{invite.problem}</Problem>
          <Button type="submit" look="deep" className="min-h-12" disabled={invite.busy || email.trim() === ""}>
            Make the invitation
          </Button>
        </div>
      </form>
      {removing && (
        <Sheet title={`Remove ${removing.name}?`} onClose={() => setRemoving(null)}>
          <p className="mb-5">
            They can&apos;t open the class any more, and everything they wrote in it is deleted. To have them back, make
            a new invitation.
          </p>
          <Problem>{other.problem}</Problem>
          <Button
            look="deep"
            className="min-h-12 w-full"
            disabled={other.busy}
            onClick={async () => {
              if (await other.run(() => onRemove(removing.id))) setRemoving(null);
            }}
          >
            Remove {removing.name}
          </Button>
        </Sheet>
      )}
    </Part>
  );
}

/** Opens the owner's own email program, so an invitation never waits for an email service. */
function invitationEmail(to: string, course: string, link: string): string {
  const subject = `The class chat for ${course}`;
  const body = [
    "Hello,",
    `Our class uses Rowmate to chat about ${course}, and I'd like to invite you. Open this link and confirm your school email:`,
    link,
    "You'd see what the class writes from the moment you join. The chat says that you joined, and shows your name with a Teacher label. Small study groups and private messages stay with the students.",
  ].join("\n\n");
  return `mailto:${encodeURIComponent(to)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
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
          {reports.map(({ messageId, author, text, sentAt, where, isHidden, reasons }) => (
            <li key={messageId} className="py-4 first:pt-1">
              <p className="flex flex-wrap items-center gap-x-2 leading-tight">
                <SeatMark kind={author.kind} />
                <span className="font-bold">{author.name}</span>
                <span className="text-[15px]">
                  {dayText(sentAt)}, {clockText(sentAt)}
                  {where === "group" && ", in a small group"}
                  {where === "private" && ", in a private message"}
                </span>
              </p>
              <p className="mt-1.5 rounded-2xl bg-pale px-4 py-2.5 wrap-anywhere whitespace-pre-wrap">{text}</p>
              <p className="mt-1.5 text-[15px]">
                {Object.entries(reasons)
                  .map(([reason, count]) => `${count} said ${REASON_WORDS[reason as ReportReason]}`)
                  .join(", ")}
                .{" "}
                {isHidden
                  ? "Hidden from everyone for now."
                  : where === "class"
                    ? "Everyone else can still see it."
                    : "The others in that chat can still see it."}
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
    case "ask-to-help":
      return `asked ${about} to help`;
    case "remove-helper":
      return `removed ${about} as a helper`;
    case "invite-teacher":
      return "invited a teacher";
    case "remove-teacher":
      return `removed ${detail}, a teacher`;
    default:
      return action;
  }
}

function Log({ actions }: { actions: ClassSettings["log"] }) {
  return (
    <Part title="What was done">
      {actions.length === 0 ? (
        <p>Nothing yet. Everything that you and your helpers do to look after the class is listed here.</p>
      ) : (
        <ul className="space-y-2">
          {actions.map((entry) => (
            <li key={entry.id} className="leading-snug">
              <span className="font-bold">
                {entry.by === "you" ? "You" : entry.by === "owner" ? "The class owner" : (entry.helper ?? "A helper")}{" "}
                {actionWords(entry)}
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
