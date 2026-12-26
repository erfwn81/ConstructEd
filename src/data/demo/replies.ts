import { pickOne, type Random } from "@/core/random.ts";
import { findSimilar } from "@/core/similar.ts";
import { ANY_TOPIC, CLASS_REPLIES, GROUP_REPLIES, PRIVATE_REPLIES, TOPICS } from "./content.ts";
import { ME, type DemoGroup, type DemoPrivateChat, type DemoState } from "./state.ts";

/** Simple word spotting. The demo has no language model, and says so on its label. */
const HELLO = /^(hi+|hey+|hello|yo|hiya|good (morning|afternoon|evening))\b/i;
const THANKS = /\b(thanks?|thank you|thx|ty)\b/i;
const MEETING = /\b(when|where|time|meet(ing)?|library|union|monday|tuesday|wednesday|thursday|friday)\b/i;
const LOST = /\b(lost|confused|stuck|don'?t (get|understand)|no idea|help)\b/i;

/** What a classmate says back in class chat, or null when there is nothing left to say. */
export function chooseClassReply(text: string, state: DemoState, random: Random, first: boolean): string | null {
  const unused = (lines: readonly string[]) => lines.filter((line) => !state.saidLines.includes(line));
  const topic = findSimilar(text, state.topics, 1)[0];
  const aboutTopic = TOPICS.find(({ id }) => id === topic?.id)?.chat ?? [];

  const choices = [
    HELLO.test(text) ? CLASS_REPLIES.hello : [],
    aboutTopic,
    /\b(exam|midterm|final|test|quiz)\b/i.test(text) ? CLASS_REPLIES.exam : [],
    /\blabs?\b/i.test(text) ? CLASS_REPLIES.lab : [],
    /\b(homework|hw|problem set|assignment|due)\b/i.test(text) ? CLASS_REPLIES.homework : [],
    THANKS.test(text) ? CLASS_REPLIES.thanks : [],
    LOST.test(text) ? CLASS_REPLIES.lost : [],
    text.includes("?") ? CLASS_REPLIES.question : [],
    // Only the first reply may be small talk, so an odd message does not get two.
    first ? CLASS_REPLIES.other : [],
  ];
  const lines = choices.map(unused).find((left) => left.length > 0);
  return lines ? pickOne(random, lines) : null;
}

/** What the other person in a private chat says back, or null when they have run out of words. */
export function choosePrivateReply(text: string, chat: DemoPrivateChat, state: DemoState, random: Random): string | null {
  const choices = [
    // Whatever the visitor wrote first, this is the yes to it.
    chat.status === "waiting" ? PRIVATE_REPLIES.first : [],
    HELLO.test(text) && text.trim().length < 25 ? PRIVATE_REPLIES.hello : [],
    THANKS.test(text) ? PRIVATE_REPLIES.thanks : [],
    MEETING.test(text) ? PRIVATE_REPLIES.meeting : [],
    text.includes("?") ? PRIVATE_REPLIES.question : [],
    PRIVATE_REPLIES.other,
  ];
  const lines = choices
    .map((options) => options.filter((line) => !state.saidLines.includes(`${chat.id} ${line}`)))
    .find((left) => left.length > 0);
  return lines ? pickOne(random, lines) : null;
}

export type GroupReply = { kind: "explain" } | { kind: "say"; person: number; text: string };

/** Who answers the visitor in a group, and with what. */
export function chooseGroupReply(
  text: string,
  group: DemoGroup,
  state: DemoState,
  random: Random,
): GroupReply | null {
  const others = group.members.filter((member) => member !== ME);
  const helper = others.find((person) => group.helpers.includes(person));
  const lost = others.filter((person) => person !== helper);
  const lines = TOPICS.find(({ id }) => id === group.topicId) ?? ANY_TOPIC;

  const say = (options: readonly string[], person = pickOne(random, lost.length > 0 ? lost : others)): GroupReply | null => {
    const unused = options.filter((line) => !state.saidLines.includes(`${group.id} ${line}`));
    return unused.length > 0 ? { kind: "say", person, text: pickOne(random, unused) } : null;
  };

  const isShortHello = HELLO.test(text) && text.trim().length < 25;
  const isMeeting = MEETING.test(text) && !LOST.test(text);
  return (
    (isShortHello ? say(GROUP_REPLIES.hello) : null) ??
    (THANKS.test(text) ? say(GROUP_REPLIES.thanks, helper) : null) ??
    (isMeeting && !group.meeting?.isSet ? say(GROUP_REPLIES.meeting) : null) ??
    (group.topicId === null ? say(GROUP_REPLIES.firstDay) : null) ??
    (helper !== undefined && group.explained < lines.explains.length ? ({ kind: "explain" } as const) : null) ??
    (group.helpers.includes(ME) ? say(GROUP_REPLIES.helped) : null) ??
    (group.topicId === null ? null : say(lines.asks)) ??
    say(GROUP_REPLIES.other)
  );
}
