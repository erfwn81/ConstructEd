import { hasBlockedWord } from "./blocked-words.ts";

export const LONGEST_MESSAGE = 500;
export const LONGEST_TOPIC = 80;
export const LONGEST_NAME = 40;
/** One message every few seconds. */
export const MESSAGE_GAP_MS = 3000;

export type TextProblem = "empty" | "too-long" | "link" | "blocked-word";

export function findTextProblem(
  text: string,
  rules: { longest: number; linksAllowed: boolean },
): TextProblem | null {
  const trimmed = text.trim();
  if (!/[\p{L}\p{N}\p{P}\p{S}]/u.test(trimmed)) return "empty";
  if (trimmed.length > rules.longest) return "too-long";
  if (!rules.linksAllowed && hasLink(trimmed)) return "link";
  if (hasBlockedWord(trimmed)) return "blocked-word";
  return null;
}

/** How long someone has to wait before their next message. 0 means go ahead. */
export function waitBeforeSending(lastSentAt: number | null, now: number): number {
  return lastSentAt === null ? 0 : Math.max(0, lastSentAt + MESSAGE_GAP_MS - now);
}

/** Common site endings. The short second list is also ordinary English, so it needs a slash. */
const LINKS = [
  /\b(?:https?|ftp):\/\//i,
  /\bwww\.[a-z0-9-]+\./i,
  /\b[a-z0-9-]+\.(?:com|org|net|edu|gov|io|gg|app|dev|xyz|info|link|site|online|shop|club|ly|ru|cn)\b/i,
  /\b[a-z0-9-]+\.(?:me|us|co|tv|be|to|it|is|so|in)\/\S/i,
];

export function hasLink(text: string): boolean {
  return LINKS.some((pattern) => pattern.test(text));
}

const QUESTION_WORDS = /^(a|an|the|why|how|what|when|where|which|who|if|whether|is|are|does|do|can|anything|everything|all)\b/i;
const LEAD_INS = [
  /^(?:i['’]?m|i am)\s+(?:(?:so|really|totally|completely|just|still)\s+)*(?:lost|confused|stuck)(?:\s+(?:on|about|with|by|at|in))?\s+/i,
  /^(?:lost|confused|stuck)\s+(?:on|about|with|by|at|in)\s+/i,
  /^(?:i\s+)?(?:(?:really|just|still)\s+)*(?:don['’]?t|do not|can['’]?t|cannot)\s+(?:(?:really|even)\s+)?(?:get|understand|follow|see)\s+/i,
];

/**
 * Tidies "I don't get how osmosis works?" into "how osmosis works", so it reads
 * well after "6 seats are lost on". The words stay the student's own.
 */
export function tidyTopic(text: string): string {
  let topic = text.trim().replace(/\s+/g, " ");
  for (const leadIn of LEAD_INS) topic = topic.replace(leadIn, "");
  topic = topic.replace(/[\s.!?…,;:]+$/u, "");
  return QUESTION_WORDS.test(topic) ? topic.charAt(0).toLowerCase() + topic.slice(1) : topic;
}

/** People's names: letters, spaces and the marks that real names use. */
export function findNameProblem(name: string): TextProblem | "not-a-name" | null {
  const problem = findTextProblem(name, { longest: LONGEST_NAME, linksAllowed: false });
  if (problem) return problem;
  return /^[\p{L}\p{M}][\p{L}\p{M}'’. -]*$/u.test(name.trim()) ? null : "not-a-name";
}

/** What to tell the student. Each one says what to do next. */
export const TEXT_PROBLEM_WORDS: Record<TextProblem | "not-a-name", string> = {
  empty: "Write something first.",
  "too-long": "That's too long. Try a shorter version.",
  link: "Nicknames can't post links. Say where to find it instead.",
  "blocked-word": "That has a word this class doesn't allow. Try saying it another way.",
  "not-a-name": "Use letters only, the way your group should read your name.",
};
