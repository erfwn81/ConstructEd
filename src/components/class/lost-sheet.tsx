"use client";

import { useId, useState } from "react";
import { LONGEST_TOPIC } from "@/core/message-rules.ts";
import { useAction, useClassData, useClassSnapshot } from "@/data/class-data-context.tsx";
import { Button } from "../ui/button.tsx";
import { Problem, Sheet } from "../ui/sheet.tsx";
import { TopicList, useSimilarTopics } from "./topic-finder.tsx";

/** "I'm lost": say it in your own words, or tap one that already says it. */
export function LostSheet({ onClose, onPicked }: { onClose: () => void; onPicked: () => void }) {
  const data = useClassData();
  const { taps, topics } = useClassSnapshot();
  const [text, setText] = useState("");
  const similar = useSimilarTopics(text);
  const { busy, problem, run, clearProblem } = useAction();
  const inputId = useId();
  const isTyping = text.trim() !== "";
  const offered = isTyping ? similar : topics;

  return (
    <Sheet title="What lost you?" onClose={onClose}>
      {taps.lost && (
        <div className="mb-4 flex items-center justify-between gap-3">
          <p>
            You&apos;re lost on <strong>{taps.lost.label}</strong>.
          </p>
          <Button
            look="outline"
            disabled={busy}
            onClick={async () => {
              if (await run(() => data.clearTap("lost"))) onClose();
            }}
          >
            Clear it
          </Button>
        </div>
      )}
      <form
        onSubmit={async (event) => {
          event.preventDefault();
          if (await run(() => data.tapLost({ text }))) onPicked();
        }}
      >
        <label htmlFor={inputId} className="mb-1.5 block font-bold">
          Say it your way. One word is enough.
        </label>
        <input
          id={inputId}
          type="text"
          data-first-focus
          autoComplete="off"
          autoCapitalize="none"
          maxLength={LONGEST_TOPIC}
          value={text}
          onChange={(event) => {
            setText(event.target.value);
            clearProblem();
          }}
          className="mb-4 h-13 w-full rounded-full border-2 border-seat bg-white px-5 text-lg text-ink"
        />
        <div aria-live="polite">
          {offered.length > 0 && (
            <h3 className="mb-2 font-bold">
              {isTyping ? "Does one of these mean the same?" : "Lost right now"}
            </h3>
          )}
          <TopicList
            topics={offered}
            disabled={busy}
            onPick={async (topic) => {
              if (await run(() => data.tapLost({ topicId: topic.id }))) onPicked();
            }}
          />
        </div>
        <div className="mt-4">
          <Problem>{problem}</Problem>
          {isTyping && (
            <Button type="submit" look="amber" className="w-full" disabled={busy}>
              {similar.length > 0 ? "No, post mine as new" : "Post it"}
            </Button>
          )}
        </div>
      </form>
      <p className="mt-3 text-[15px]">Your name is never shown with it. A count appears once three people are lost.</p>
    </Sheet>
  );
}
