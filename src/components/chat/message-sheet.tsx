"use client";

import { useCallback, useState } from "react";
import { useClassData, useClassLinks, useClassSnapshot } from "@/data/class-data-context.tsx";
import type { ChatMessage, Identity, Outcome, ReportReason } from "@/data/types.ts";
import { useAction } from "@/data/use-action.ts";
import { useLoad } from "@/data/use-load.ts";
import { Button, ButtonLink } from "../ui/button.tsx";
import { Problem, Sheet } from "../ui/sheet.tsx";
import type { ChatPlace } from "./chat-log.tsx";

const REASONS: [ReportReason, string][] = [
  ["mean", "It's mean or threatening"],
  ["identity", "It gives away who someone is"],
  ["spam", "It's spam or an ad"],
  ["other", "Something else is wrong"],
];

/** What follows from a report. */
const AFTER_REPORT: Record<ChatPlace, string> = {
  class: "Once three people report a message it's hidden for everyone.",
  group: "Whoever looks after the class gets to read this one message, and nothing else from your group.",
  private: "Whoever looks after the class gets to read this one message, and nothing else from this chat.",
};

/** What to do about a message, or about the person who wrote it. */
export function MessageSheet({
  name,
  messages,
  where,
  onClose,
  onBlocked,
}: {
  name: string;
  /** Messages in a row from one person. */
  messages: readonly ChatMessage[];
  where: ChatPlace;
  onClose: () => void;
  onBlocked: (person: Identity) => void;
}) {
  const data = useClassData();
  const links = useClassLinks();
  const { role, reportsToReview } = useClassSnapshot();
  const { busy, problem, run } = useAction();
  const readable = messages.filter((message) => message.state === "shown");
  const [pickedId, setPickedId] = useState(readable.at(-1)?.id);
  const author = messages[0]!.author;
  const lookingAfter = reportsToReview !== null && where === "class" ? data.lookingAfter : undefined;
  const isBetweenStudents = author.kind !== "teacher" && role !== "teacher";
  // The rest of the sheet works without it, so nobody has to wait for this or hear that it failed.
  const { result: person } = useLoad(useCallback(() => data.lookAtPerson(author.id), [data, author.id]));

  const act = async (action: () => Promise<Outcome>) => {
    const isDone = await run(action);
    if (isDone) onClose();
    return isDone;
  };

  return (
    <Sheet title={name} onClose={onClose}>
      <Problem>{problem}</Problem>
      {person && person.tags.length > 0 && (
        <ul aria-label="Tags" className="mb-4 flex flex-wrap gap-1.5">
          {person.tags.map((tag) => (
            <li key={tag} className="rounded-full bg-pale px-3.5 py-1 text-[15px] font-bold">
              {tag}
            </li>
          ))}
        </ul>
      )}
      {isBetweenStudents && where !== "private" && (
        <ButtonLink look="deep" href={links.privately({ person: author.id })} className="mb-6 min-h-12 w-full">
          Write to {author.name} privately
        </ButtonLink>
      )}
      {pickedId && (
        <>
          <MessagePicker messages={readable} pickedId={pickedId} onPick={setPickedId} />
          <h3 className="mt-5 mb-2 font-bold">Report it</h3>
          <ul className="space-y-2">
            {REASONS.map(([reason, words]) => (
              <li key={reason}>
                <Button
                  look="pale"
                  className="min-h-12 w-full justify-start px-5 text-left"
                  disabled={busy}
                  onClick={() => act(() => data.reportMessage(pickedId, reason))}
                >
                  {words}
                </Button>
              </li>
            ))}
          </ul>
          <p className="mt-2 text-[15px] leading-snug">
            {name} isn&apos;t told. {AFTER_REPORT[where]}
          </p>
          {lookingAfter && (
            <Button
              look="deep"
              className="mt-4 min-h-12 w-full"
              disabled={busy}
              onClick={() => act(() => lookingAfter.deleteMessage(pickedId))}
            >
              Remove it for everyone
            </Button>
          )}
        </>
      )}
      <h3 className="mt-6 mb-2 font-bold">Stop hearing from them</h3>
      <Button
        look="outline"
        className="min-h-12 w-full"
        disabled={busy}
        onClick={async () => {
          if (await act(() => data.blockPerson(author.id))) onBlocked(author);
        }}
      >
        Block {author.name}
      </Button>
      <p className="mt-2 text-[15px] leading-snug">
        You won&apos;t see what they write as {author.name}
        {isBetweenStudents && ", and Rowmate won't seat you together"}. They aren&apos;t told.
      </p>
      {lookingAfter && (
        <>
          <Button
            look="outline"
            className="mt-4 min-h-12 w-full"
            disabled={busy}
            onClick={() => act(() => lookingAfter.mutePerson(author.id))}
          >
            Mute {author.name}
          </Button>
          <p className="mt-2 text-[15px] leading-snug">
            They can still read, but they can&apos;t write anywhere in this class until you lift it.
          </p>
        </>
      )}
      {lookingAfter && role === "owner" && isBetweenStudents && person && (
        <>
          <h3 className="mt-6 mb-2 font-bold">Look after the class together</h3>
          {person.helping === null ? (
            <>
              <Button
                look="outline"
                className="min-h-12 w-full"
                disabled={busy}
                onClick={() => act(() => lookingAfter.askToHelp(author.id))}
              >
                Ask {author.name} to help
              </Button>
              <p className="mt-2 text-[15px] leading-snug">
                If they say yes, they can remove messages, mute people, look at reports and pause the chat. You can have
                three helpers.
              </p>
            </>
          ) : (
            <p>
              {person.helping === "yes"
                ? `${author.name} helps you look after the class.`
                : `You asked ${author.name} to help. They haven't answered yet.`}
            </p>
          )}
        </>
      )}
    </Sheet>
  );
}

function MessagePicker({
  messages,
  pickedId,
  onPick,
}: {
  messages: readonly ChatMessage[];
  pickedId: string;
  onPick: (id: string) => void;
}) {
  if (messages.length === 1) {
    return <p className="line-clamp-4 rounded-2xl bg-pale px-4 py-2.5 wrap-anywhere">{messages[0]!.text}</p>;
  }
  return (
    <fieldset>
      <legend className="mb-2 font-bold">Which message?</legend>
      <div className="space-y-1.5">
        {messages.map(({ id, text }) => (
          <label
            key={id}
            className="flex min-h-11 cursor-pointer items-start gap-3 rounded-2xl px-4 py-2.5 has-checked:bg-pale has-focus-visible:outline-3 has-focus-visible:outline-deep"
          >
            <input
              type="radio"
              name="message"
              checked={id === pickedId}
              onChange={() => onPick(id)}
              className="mt-1 size-4.5 shrink-0 accent-deep"
            />
            <span className="line-clamp-3 wrap-anywhere">{text}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
