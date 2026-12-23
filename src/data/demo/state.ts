import type { FreeTime } from "@/core/free-times.ts";
import { FREE_TIMES } from "@/core/free-times.ts";
import type { MeetingOption } from "@/core/meeting.ts";
import { pickNickname } from "@/core/nicknames.ts";
import { createRandom, randomInt, shuffle, type Random } from "@/core/random.ts";
import type { Wording } from "@/core/similar.ts";
import type { TapKind } from "../types.ts";
import { CLASSMATE_NAMES, HISTORY, JUST_NOW, SAMPLE_REAL_NAME, TAGS, TOPICS } from "./content.ts";

/**
 * Everything the demo knows, secrets included: the part a real server would
 * keep to itself. Screens never see this. They get a ClassSnapshot, built from
 * it in snapshot.ts. It is plain data, so it survives a reload of the tab.
 */
export interface DemoState {
  version: typeof STATE_VERSION;
  seed: string;
  /** How many random numbers have been drawn, so a reload carries on from there. */
  draws: number;
  /** The visitor is person 0. */
  people: DemoPerson[];
  topics: Wording[];
  taps: DemoTap[];
  messages: DemoMessage[];
  /** How many of the oldest messages are not loaded yet. */
  olderMessages: number;
  groups: DemoGroup[];
  /** Sets of people that the visitor turned down, as identity ids. */
  turnedDown: string[][];
  /** Identity ids of classmates that the visitor blocked. */
  blocked: string[];
  /** Ids of messages and topics that the visitor reported. */
  reported: string[];
  /** Classmates who tapped because the visitor did, and the time they all have free. */
  company: { people: number[]; freeTime: FreeTime | null };
  /** Lines that were already said, so nobody repeats one. */
  saidLines: string[];
  chatterSaid: number;
  lastSentAt: number | null;
  queue: ScheduledEvent[];
}

export const STATE_VERSION = 2;
export const ME = 0;
export const MESSAGES_PER_PAGE = 20;

export interface DemoPerson {
  /** Identity id. Random, so it says nothing about the person. */
  id: string;
  nickname: string;
  realName: string;
  writesAsRealName: boolean;
  freeTimes: FreeTime[];
  tags: string[];
}

export interface DemoTap {
  person: number;
  kind: TapKind;
  topicId: string | null;
  at: number;
}

export interface DemoMessage {
  id: string;
  person: number;
  text: string;
  sentAt: number;
}

export interface DemoGroup {
  id: string;
  topicId: string | null;
  members: number[];
  helpers: number[];
  sharedTimes: FreeTime[];
  status: "gathering" | "open" | "closed";
  accepted: number[];
  messages: DemoMessage[];
  meeting: { round: number; option: MeetingOption; yes: number[]; isSet: boolean } | null;
  nameVotes: number[];
  namesShown: boolean;
  /** How much of the topic the helper has explained so far. */
  explained: number;
}

export type DemoEvent =
  | { kind: "chatter" }
  | { kind: "say"; person: number; text: string }
  | { kind: "tap"; person: number; tap: TapKind; topicId: string | null; because: "background" | "visitor" }
  | { kind: "untap"; people: number[]; topicId: string | null }
  | { kind: "match" }
  | { kind: "accept"; groupId: string; person: number }
  | { kind: "group-say"; groupId: string; person: number; text: string }
  | { kind: "explain"; groupId: string }
  | { kind: "meeting-yes"; groupId: string; person: number; round: number }
  | { kind: "agree-to-names"; groupId: string; person: number };

export interface ScheduledEvent {
  at: number;
  /** Keeps events due at the same moment in the order they were planned. */
  order: number;
  event: DemoEvent;
}

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

export function createDemoState(seed: string, now: number): DemoState {
  const random = createRandom(`people ${seed}`);
  const people = createPeople(random);
  const { taps, topics } = createTaps(random, people.length, now);
  const messages = createHistory(random, people, now);
  return {
    version: STATE_VERSION,
    seed,
    draws: 0,
    people,
    topics,
    taps,
    messages,
    olderMessages: Math.max(0, messages.length - MESSAGES_PER_PAGE),
    groups: [],
    turnedDown: [],
    blocked: [],
    reported: [],
    company: { people: [], freeTime: null },
    saidLines: [],
    chatterSaid: 0,
    lastSentAt: null,
    queue: [
      background(now + 4_000, 1, taps, people.length, "lost", "osmosis"),
      background(now + 16_000, 2, taps, people.length, "lost", "mitosis-meiosis"),
      { at: now + 7_000, order: 3, event: { kind: "chatter" } },
    ],
  };
}

function createPeople(random: Random): DemoPerson[] {
  const nicknames: string[] = [];
  const names = [SAMPLE_REAL_NAME, ...shuffle(random, CLASSMATE_NAMES)];
  return names.map((realName, index) => {
    const nickname = pickNickname(random, nicknames);
    nicknames.push(nickname);
    return {
      id: makeId("seat", random),
      nickname,
      realName,
      // About one in five writes under their real name.
      writesAsRealName: index !== ME && random() < 0.2,
      freeTimes: index === ME ? [] : shuffle(random, FREE_TIMES).slice(0, randomInt(random, 2, 4)),
      tags: index === ME ? [] : shuffle(random, TAGS).slice(0, randomInt(random, 0, 2)),
    };
  });
}

function createTaps(random: Random, people: number, now: number) {
  const free = shuffle(random, Array.from({ length: people - 1 }, (_, i) => i + 1));
  const taps: DemoTap[] = [];
  const tap = (kind: TapKind, topicId: string | null, count: number) => {
    for (const person of free.splice(0, count)) {
      taps.push({ person, kind, topicId, at: now - randomInt(random, 2, 90) * MINUTE });
    }
  };
  for (const topic of TOPICS) {
    tap("lost", topic.id, topic.lost);
    tap("gets", topic.id, topic.helpers);
  }
  tap("first-day", null, 3);
  const topics = TOPICS.map(({ id, label, alsoWritten }): Wording => ({ id, label, alsoWritten }));
  return { taps, topics };
}

function createHistory(random: Random, people: readonly DemoPerson[], now: number): DemoMessage[] {
  const cast = shuffle(random, Array.from({ length: people.length - 1 }, (_, i) => i + 1));
  const message = (who: number, sentAt: number, text: string): DemoMessage => ({
    id: makeId("msg", random),
    person: cast[who % cast.length]!,
    text,
    sentAt,
  });
  const earlier = HISTORY.map((line) => {
    const [hours = 0, minutes = 0] = line.at.split(":").map(Number);
    const day = new Date(now - line.daysAgo * DAY);
    day.setHours(hours, minutes, 0, 0);
    return message(line.who, day.getTime(), line.text);
  });
  const justNow = JUST_NOW.map((line) => message(line.who, now - line.minutesAgo * MINUTE, line.text));
  return [...earlier, ...justNow];
}

/** One more classmate taps on their own, so the class is moving when the visitor arrives. */
function background(
  at: number,
  order: number,
  taps: readonly DemoTap[],
  people: number,
  tap: TapKind,
  topicId: string,
): ScheduledEvent {
  const busy = new Set(taps.map((t) => t.person));
  const idle = Array.from({ length: people - 1 }, (_, i) => i + 1).filter((person) => !busy.has(person));
  return { at, order, event: { kind: "tap", person: idle[order]!, tap, topicId, because: "background" } };
}

export function makeId(prefix: string, random: Random): string {
  return `${prefix}-${Math.floor(random() * 36 ** 8).toString(36).padStart(8, "0")}`;
}
