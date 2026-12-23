"use client";

import { useEffect, useState } from "react";
import { useClassData } from "@/data/class-data-context.tsx";
import type { TopicSuggestion } from "@/data/types.ts";
import { peopleCount } from "./words.ts";

/** Long enough that a real server is not asked about every letter. */
const PAUSE_MS = 150;

/** Similar things classmates already wrote, looked up as the student types. */
export function useSimilarTopics(text: string): TopicSuggestion[] {
  const data = useClassData();
  const [found, setFound] = useState<{ text: string; topics: TopicSuggestion[] }>({ text: "", topics: [] });
  const wanted = text.trim();

  useEffect(() => {
    if (wanted === "") return;
    let isLatest = true;
    const timer = setTimeout(async () => {
      // Suggestions are a help, not a gate: if they fail, posting still works.
      const topics = await data.findSimilarTopics(wanted).catch(() => []);
      if (isLatest) setFound({ text: wanted, topics });
    }, PAUSE_MS);
    return () => {
      isLatest = false;
      clearTimeout(timer);
    };
  }, [data, wanted]);

  // Keep the last answer up while the next one loads, so the list does not blink.
  return wanted === "" ? [] : found.topics;
}

export function TopicList({
  topics,
  disabled,
  onPick,
}: {
  topics: readonly TopicSuggestion[];
  disabled: boolean;
  onPick: (topic: TopicSuggestion) => void;
}) {
  return (
    <ul className="space-y-2">
      {topics.map((topic) => (
        <li key={topic.id}>
          <button
            type="button"
            disabled={disabled}
            onClick={() => onPick(topic)}
            className="flex min-h-12 w-full items-center justify-between gap-3 rounded-full bg-pale px-5 py-2.5 text-left text-ink hover:brightness-95 disabled:opacity-60"
          >
            <span className="font-bold">{topic.label}</span>
            {topic.lost !== null && <span className="shrink-0 text-[15px]">{peopleCount(topic.lost)}</span>}
          </button>
        </li>
      ))}
    </ul>
  );
}
