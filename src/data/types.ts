/**
 * The one interface between the screens and a class. The demo implements it in
 * the browser. Supabase implements it for real classes from milestone 2.
 *
 * A snapshot holds only what this browser is allowed to know. If something must
 * stay secret (a count under three, who agreed to show names, which account is
 * behind a nickname) there is no field for it here, so no screen can leak it.
 */
import type { FreeTime } from "@/core/free-times.ts";
import type { MeetingOption } from "@/core/meeting.ts";

/** A name someone goes by in one class. The id says nothing about the account behind it. */
export interface Identity {
  id: string;
  name: string;
  kind: "nickname" | "real";
}

export interface ChatMessage {
  id: string;
  author: Identity;
  mine: boolean;
  text: string;
  sentAt: number;
}

/** Something at least three people are lost on right now. */
export interface LitTopic {
  id: string;
  label: string;
  lost: number;
}

/** Offered while typing. `lost` is null when fewer than three people are lost on it. */
export interface TopicSuggestion {
  id: string;
  label: string;
  lost: number | null;
}

export type TapKind = "lost" | "gets" | "first-day";

export interface MyTaps {
  lost: { topicId: string; label: string } | null;
  gets: { topicId: string; label: string } | null;
  firstDay: boolean;
}

export interface GroupSeat {
  identity: Identity;
  isMe: boolean;
  getsIt: boolean;
  /** Set for every seat at once, when everyone has agreed. Null until then. */
  realName: string | null;
}

export interface GroupSuggestion {
  id: string;
  /** Null for a first-day group. */
  topic: string | null;
  seats: GroupSeat[];
  sharedTimes: FreeTime[];
}

export interface GroupMeeting {
  id: string;
  option: MeetingOption;
  isSet: boolean;
  iSaidYes: boolean;
}

export interface StudyGroup {
  id: string;
  topic: string | null;
  /** "gathering" until everyone who was asked has answered. */
  status: "gathering" | "open";
  seats: GroupSeat[];
  sharedTimes: FreeTime[];
  messages: ChatMessage[];
  meeting: GroupMeeting | null;
  names: {
    shown: boolean;
    /** The student's own answer. Nobody else's is ever sent. */
    iAgreed: boolean;
  };
}

export interface ClassSnapshot {
  course: { id: string; name: string; when: string | null; people: number };
  me: Identity & {
    freeTimes: FreeTime[];
    /** What to offer in the "show my name" box. */
    realName: string;
  };
  topics: LitTopic[];
  /** How many people want a first-day group, or null below three. */
  firstDay: number | null;
  taps: MyTaps;
  messages: ChatMessage[];
  hasOlderMessages: boolean;
  suggestion: GroupSuggestion | null;
  groups: StudyGroup[];
}

/** Every action says whether it worked. A refusal carries words to show the student. */
export type Outcome = { ok: true } | { ok: false; message: string };

export interface ClassData {
  readonly mode: "demo" | "live";

  readonly subscribe: (listener: () => void) => () => void;
  /** Returns the same object until something changes. */
  readonly getSnapshot: () => ClassSnapshot;

  sendMessage(text: string): Promise<Outcome>;
  loadOlderMessages(): Promise<Outcome>;

  /** Up to three similar things classmates already wrote. */
  findSimilarTopics(text: string): Promise<TopicSuggestion[]>;
  tapLost(on: { topicId: string } | { text: string }): Promise<Outcome>;
  tapGetsIt(topicId: string): Promise<Outcome>;
  tapFirstDay(): Promise<Outcome>;
  clearTap(kind: TapKind): Promise<Outcome>;
  saveFreeTimes(times: readonly FreeTime[]): Promise<Outcome>;

  answerSuggestion(groupId: string, accept: boolean): Promise<Outcome>;
  sendGroupMessage(groupId: string, text: string): Promise<Outcome>;
  answerMeeting(groupId: string, meetingId: string, answer: "yes" | "another"): Promise<Outcome>;
  /** A name agrees to show it. Null takes the agreement back while names are still hidden. */
  agreeToNames(groupId: string, realName: string | null): Promise<Outcome>;

  /** The demo only. */
  startOver?(): void;
}

export interface ClassLinks {
  class: string;
  group(groupId: string): string;
}
