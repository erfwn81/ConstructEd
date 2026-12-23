"use client";

import { useState } from "react";
import { useClassData, useClassSnapshot } from "@/data/class-data-context.tsx";
import type { ChatMessage, Identity, Outcome, ReportReason } from "@/data/types.ts";
import { useAction } from "@/data/use-action.ts";
import { Button } from "../ui/button.tsx";
import { Problem, Sheet } from "../ui/sheet.tsx";

const REASONS: [ReportReason, string][] = [
  ["mean", "It's mean or threatening"],
  ["identity", "It gives away who someone is"],
  ["spam", "It's spam or an ad"],
  ["other", "Something else is wrong"],
];

/** What to do about a message, or about the person who wrote it. */
export function MessageSheet({
  name,
  messages,
  inGroup,
  onClose,
  onBlocked,
}: {
  name: string;
  /** Messages in a row from one person. */
  messages: readonly ChatMessage[];
  inGroup: boolean;
  onClose: () => void;
  onBlocked: (person: Identity) => void;
}) {
  const data = useClassData();
  const { reportsToReview } = useClassSnapshot();
  const { busy, problem, run } = useAction();
  const readable = messages.filter((message) => message.state === "shown");
  const [pickedId, setPickedId] = useState(readable.at(-1)?.id);
  const author = messages[0]!.author;
  const lookingAfter = reportsToReview !== null && !inGroup ? data.lookingAfter : undefined;

  const act = async (action: () => Promise<Outcome>) => {
    const isDone = await run(action);
    if (isDone) onClose();
    return isDone;
  };

  return (
    <Sheet title={name} onClose={onClose}>
      <Problem>{problem}</Problem>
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
            {name} isn&apos;t told. Once three people report a message it&apos;s hidden for everyone.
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
        You won&apos;t see what they write as {author.name}, and Rowmate won&apos;t seat you together. They aren&apos;t
        told.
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
