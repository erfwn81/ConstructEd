import { LONGEST_TOPIC } from "../../../src/core/message-rules.ts";
import { findSimilar } from "../../../src/core/similar.ts";
import { forClassmates } from "../_shared/for-classmates.ts";

interface CurrentTopic {
  id: string;
  label: string;
  /** Null below three people. The database leaves it out, not this function. */
  lost: number | null;
}

/**
 * Up to three things classmates wrote that sound like what a student is typing.
 * It answers with those and never with the whole list.
 *
 * Request:  {"classId": "6f1c...", "text": "osmo"}
 * Response: {"topics": [{"id": "0b7e...", "label": "osmosis", "lost": 4}]}
 */
export default forClassmates(async ({ body, callAsServer }) => {
  const text = typeof body.text === "string" ? body.text.slice(0, LONGEST_TOPIC) : "";
  if (text.trim() === "") return { topics: [] };
  return { topics: findSimilar(text, await callAsServer<CurrentTopic[]>("current_topics")) };
});
