"use client";

import { useId, useRef, useState } from "react";
import { LONGEST_MESSAGE } from "@/core/message-rules.ts";
import { useAction } from "@/data/class-data-context.tsx";
import type { Outcome } from "@/data/types.ts";
import { Button } from "../ui/button.tsx";
import { Problem } from "../ui/sheet.tsx";

/** The message box. What was typed stays in it until the message is really sent. */
export function Composer({ writeAs, onSend }: { writeAs: string; onSend: (text: string) => Promise<Outcome> }) {
  const [text, setText] = useState("");
  const { busy, problem, run, clearProblem } = useAction();
  const box = useRef<HTMLTextAreaElement>(null);
  const inputId = useId();

  const send = async () => {
    if (busy || text.trim() === "") return;
    const sent = text;
    if (await run(() => onSend(sent))) setText((now) => (now === sent ? "" : now));
    box.current?.focus();
  };

  return (
    <form
      data-composer
      onSubmit={(event) => {
        event.preventDefault();
        void send();
      }}
    >
      <Problem>{problem}</Problem>
      <div className="flex items-end gap-2">
        <label htmlFor={inputId} className="sr-only">
          Write as {writeAs}
        </label>
        <textarea
          ref={box}
          id={inputId}
          rows={1}
          maxLength={LONGEST_MESSAGE}
          enterKeyHint="send"
          placeholder={`Write as ${writeAs}`}
          value={text}
          onChange={(event) => {
            setText(event.target.value);
            clearProblem();
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
              event.preventDefault();
              void send();
            }
          }}
          className="max-h-28 min-h-12 min-w-0 flex-1 resize-none rounded-3xl border-2 border-seat bg-white px-4 py-2.5 text-ink [field-sizing:content] placeholder:text-ink/75"
        />
        <Button
          type="submit"
          look="deep"
          className="min-h-12"
          disabled={busy || text.trim() === ""}
          // Keeps focus in the box, so a phone's keyboard stays open.
          onMouseDown={(event) => event.preventDefault()}
        >
          Send
        </Button>
      </div>
    </form>
  );
}
