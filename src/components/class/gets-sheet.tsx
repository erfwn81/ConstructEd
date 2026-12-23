"use client";

import { useId, useState } from "react";
import { LONGEST_TOPIC } from "@/core/message-rules.ts";
import { useAction, useClassData, useClassSnapshot } from "@/data/class-data-context.tsx";
import { Button } from "../ui/button.tsx";
import { Problem, Sheet } from "../ui/sheet.tsx";
import { TopicList, useSimilarTopics } from "./topic-finder.tsx";

/** "I get this": pick something people are lost on right now. */
export function GetsSheet({ onClose, onPicked }: { onClose: () => void; onPicked: () => void }) {
  const data = useClassData();
  const { taps, topics } = useClassSnapshot();
  const [text, setText] = useState("");
  const similar = useSimilarTopics(text);
  const { busy, problem, run, clearProblem } = useAction();
  const inputId = useId();
  const isTyping = text.trim() !== "";
  const offered = isTyping ? similar : topics;

  return (
    <Sheet title="What can you help with?" onClose={onClose}>
      {taps.gets && (
        <div className="mb-4 flex items-center justify-between gap-3">
          <p>
            You offered to help with <strong>{taps.gets.label}</strong>.
          </p>
          <Button
            look="outline"
            disabled={busy}
            onClick={async () => {
              if (await run(() => data.clearTap("gets"))) onClose();
            }}
          >
            Clear it
          </Button>
        </div>
      )}
      <Problem>{problem}</Problem>
      <label htmlFor={inputId} className="mb-1.5 block font-bold">
        Look for a topic, or pick one below
      </label>
      <input
        id={inputId}
        type="text"
        autoComplete="off"
        autoCapitalize="none"
        maxLength={LONGEST_TOPIC}
        value={text}
        onChange={(event) => {
          setText(event.target.value);
          clearProblem();
        }}
        className="mb-4 h-12 w-full rounded-full border-2 border-seat bg-white px-5 text-ink"
      />
      <div aria-live="polite">
        {offered.length > 0 ? (
          <h3 className="mb-2 font-bold">{isTyping ? "Pick the one you get" : "People are lost on these"}</h3>
        ) : (
          <p>
            {isTyping
              ? "Nobody has written that yet. Try another word."
              : "No topic has three people on it yet. Type a word to see if anyone wrote about it."}
          </p>
        )}
        <TopicList
          topics={offered}
          disabled={busy}
          onPick={async (topic) => {
            if (await run(() => data.tapGetsIt(topic.id))) onPicked();
          }}
        />
      </div>
    </Sheet>
  );
}
