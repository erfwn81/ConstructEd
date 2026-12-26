import { LONGEST_TOPIC } from "../../../src/core/message-rules.ts";
import { findAlike } from "../../../src/core/similar.ts";
import { forClassmates, type ClassRequest } from "../_shared/for-classmates.ts";
import { findMeaning, likeness } from "../_shared/meaning.ts";

interface CurrentTopic {
  id: string;
  label: string;
  /** Null below three people. The database leaves it out, not this function. */
  lost: number | null;
  /** Null while nobody has worked out what the topic means. */
  likeness: number | null;
}

/** Someone is typing, so the model gets this long in all. After that, plain words have to do. */
const MODEL_WAIT_MS = 900;

/**
 * Up to three things classmates wrote that mean about the same as what a
 * student is typing. It answers with those and never with the whole list.
 *
 * Request:  {"classId": "6f1c...", "text": "why does water move into cells"}
 * Response: {"topics": [{"id": "0b7e...", "label": "osmosis", "lost": 4}]}
 */
export default forClassmates(async ({ body, callAsServer }) => {
  const text = typeof body.text === "string" ? body.text.slice(0, LONGEST_TOPIC).trim() : "";
  if (text === "") return { topics: [] };
  const deadline = Date.now() + MODEL_WAIT_MS;
  const meaning = await inTime(findMeaning(text), deadline);
  const topics = await callAsServer<CurrentTopic[]>(
    "current_topics",
    meaning ? { p_meaning: JSON.stringify(meaning) } : {},
  );
  if (meaning) await workOutNewOnes(topics, meaning, deadline, callAsServer);
  return { topics: findAlike(text, topics).map(({ id, label, lost }) => ({ id, label, lost })) };
});

/** A topic is new once, so the first person to type after it was posted waits for this. */
async function workOutNewOnes(
  topics: CurrentTopic[],
  meaning: readonly number[],
  deadline: number,
  callAsServer: ClassRequest["callAsServer"],
): Promise<void> {
  const found: { id: string; meaning: number[] }[] = [];
  for (const topic of topics) {
    if (topic.likeness !== null) continue;
    const its = await inTime(findMeaning(topic.label), deadline);
    if (!its) break;
    topic.likeness = likeness(meaning, its);
    found.push({ id: topic.id, meaning: its });
  }
  // If they can't be kept, the next person's request works them out again.
  if (found.length > 0) {
    await callAsServer("save_meanings", { p_meanings: found }).catch((error: unknown) => console.error(error));
  }
}

/** What the model says, or null when it fails or takes too long. */
async function inTime<T>(work: Promise<T>, deadline: number): Promise<T | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const tooLate = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), Math.max(0, deadline - Date.now()));
  });
  try {
    return await Promise.race([work, tooLate]);
  } catch (error) {
    console.error("Similar topics go by words alone for now.", error);
    return null;
  } finally {
    clearTimeout(timer);
  }
}
