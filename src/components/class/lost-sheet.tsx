"use client";

import { useState } from "react";
import { LONGEST_TOPIC } from "@/core/message-rules.ts";
import { useClassData, useClassSnapshot } from "@/data/class-data-context.tsx";
import { useAction } from "@/data/use-action.ts";
import { Button } from "../ui/button.tsx";
import { Problem, Sheet } from "../ui/sheet.tsx";
import { TextField } from "../ui/text-field.tsx";
import { TopicList, useSimilarTopics } from "./topic-finder.tsx";

/** "I'm lost": say it in your own words, or tap one that already says it. */
export function LostSheet({ onClose, onPicked }: { onClose: () => void; onPicked: () => void }) {
  const data = useClassData();
  const { taps, topics } = useClassSnapshot();
  const [text, setText] = useState("");
  const similar = useSimilarTopics(text);
  const { busy, problem, run, clearProblem } = useAction();
  const [isReporting, setIsReporting] = useState(false);
  const [reported, setReported] = useState<string[]>([]);
  const isTyping = text.trim() !== "";
  const offered = (isTyping ? similar : topics).filter((topic) => !reported.includes(topic.id));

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
        <TextField
          label="Say it your way. One word is enough."
          data-first-focus
          autoComplete="off"
          autoCapitalize="none"
          maxLength={LONGEST_TOPIC}
          value={text}
          onChange={(event) => {
            setText(event.target.value);
            clearProblem();
          }}
          className="mb-4"
        />
        <div aria-live="polite">
          {offered.length > 0 && (
            <h3 className="mb-2 font-bold">
              {isReporting
                ? "Which one doesn't belong here?"
                : isTyping
                  ? "Does one of these mean the same?"
                  : "Lost right now"}
            </h3>
          )}
          <TopicList
            topics={offered}
            disabled={busy}
            onPick={async (topic) => {
              if (!isReporting) {
                if (await run(() => data.tapLost({ topicId: topic.id }))) onPicked();
              } else if (await run(() => data.reportTopic(topic.id))) {
                setReported([...reported, topic.id]);
                setIsReporting(false);
              }
            }}
          />
          {offered.length > 0 && (
            <button
              type="button"
              onClick={() => setIsReporting(!isReporting)}
              className="mt-1 min-h-11 rounded-full text-[15px] font-bold text-deep underline underline-offset-4 hover:no-underline"
            >
              {isReporting ? "Don't report anything" : "Report one of these"}
            </button>
          )}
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
