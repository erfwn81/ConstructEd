/**
 * The one interface between the screens and a class. The demo implements it in
 * the browser, and Supabase implements it for real classes.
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
  /**
   * Why the words are left out, if they are: this student reported them, enough
   * people did, or whoever looks after the class removed them.
   */
  state: "shown" | "reported" | "hidden" | "removed";
  /** Empty unless the message is shown. Hidden words never reach the browser. */
  text: string;
  sentAt: number;
}

export type ReportReason = "mean" | "identity" | "spam" | "other";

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
  /** The time has passed, so the group can ask for another one. */
  isOver: boolean;
  iSaidYes: boolean;
}

export interface StudyGroup {
  id: string;
  topic: string | null;
  /** "gathering" until everyone who was asked has answered. */
  status: "gathering" | "open";
  seats: GroupSeat[];
  sharedTimes: FreeTime[];
  /** Null until this chat has loaded, which starts with openGroupChat. */
  messages: ChatMessage[] | null;
  hasOlderMessages: boolean;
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
  /** Whoever made the class can turn its chat off and keep the buttons and groups. */
  chatIsOn: boolean;
  /** When a pause for every chat ends, such as one for an exam. Null when there is none. */
  pausedUntil: number | null;
  iAmMuted: boolean;
  /** Names this student blocked. */
  blocked: Identity[];
  /** What classmates open to join. Null in the demo, which nobody else can join. */
  shareLink: string | null;
  /** Reported messages to look at. Null for anyone who doesn't look after the class. */
  reportsToReview: number | null;
  /** False while the class can't be reached. What is on screen may be old. */
  isOnline: boolean;
}

/** Every action says whether it worked. A refusal carries words to show the student. */
export type Outcome = { ok: true } | { ok: false; message: string };

/** What whoever looks after a class can do. None of it says who a nickname is. */
export interface LookingAfter {
  /** A fresh copy every time. It isn't part of the snapshot, because few people need it. */
  loadSettings(): Promise<ClassSettings>;
  deleteMessage(messageId: string): Promise<Outcome>;
  /** Settles the reports about a message: keep it, or remove it for good. */
  reviewMessage(messageId: string, keep: boolean): Promise<Outcome>;
  mutePerson(identityId: string): Promise<Outcome>;
  unmutePerson(identityId: string): Promise<Outcome>;
  /** Stops all writing in the class. Null ends the pause. */
  pauseChat(minutes: number | null): Promise<Outcome>;
  setClassChat(isOn: boolean): Promise<Outcome>;
  replaceLink(): Promise<Outcome>;
  saveDetails(details: ClassDetails): Promise<Outcome>;
}

export interface ClassDetails {
  name: string;
  room: string;
  /** Plain words, such as "Tue and Thu, 9:30 am". */
  meets: string;
  endings: string[];
  places: string[];
}

export interface ReportedMessage {
  messageId: string;
  author: Identity;
  text: string;
  sentAt: number;
  inGroup: boolean;
  isHidden: boolean;
  /** How many people gave each reason. Never who. */
  reasons: Partial<Record<ReportReason, number>>;
}

export interface LoggedAction {
  id: number;
  at: number;
  by: "you" | "owner" | "helper";
  action: string;
  about: string | null;
  detail: string | null;
}

export interface ClassSettings {
  details: ClassDetails;
  reports: ReportedMessage[];
  muted: Identity[];
  log: LoggedAction[];
}

export interface ClassData {
  readonly mode: "demo" | "live";

  readonly subscribe: (listener: () => void) => () => void;
  /** Returns the same object until something changes. */
  readonly getSnapshot: () => ClassSnapshot;

  sendMessage(text: string): Promise<Outcome>;
  /** Null means the class chat. */
  loadOlderMessages(groupId: string | null): Promise<Outcome>;
  reportMessage(messageId: string, reason: ReportReason): Promise<Outcome>;
  /** A block hides one name, and keeps the person behind it out of the student's groups. */
  blockPerson(identityId: string): Promise<Outcome>;
  unblockPerson(identityId: string): Promise<Outcome>;

  /** Up to three similar things classmates already wrote. */
  findSimilarTopics(text: string): Promise<TopicSuggestion[]>;
  tapLost(on: { topicId: string } | { text: string }): Promise<Outcome>;
  tapGetsIt(topicId: string): Promise<Outcome>;
  tapFirstDay(): Promise<Outcome>;
  clearTap(kind: TapKind): Promise<Outcome>;
  /** The whole class can read a topic, so it can be reported like a message. */
  reportTopic(topicId: string): Promise<Outcome>;
  saveFreeTimes(times: readonly FreeTime[]): Promise<Outcome>;

  answerSuggestion(groupId: string, accept: boolean): Promise<Outcome>;
  leaveGroup(groupId: string): Promise<Outcome>;
  /** Call this when a group comes on screen. */
  openGroupChat(groupId: string): void;
  sendGroupMessage(groupId: string, text: string): Promise<Outcome>;
  answerMeeting(groupId: string, meetingId: string, answer: "yes" | "another"): Promise<Outcome>;
  /** A name agrees to show it. Null takes the agreement back while names are still hidden. */
  agreeToNames(groupId: string, realName: string | null): Promise<Outcome>;

  /** Real classes only. The server refuses everyone who doesn't look after the class. */
  readonly lookingAfter?: LookingAfter;
  /** The demo only. */
  startOver?(): void;
}

export interface ClassLinks {
  class: string;
  group(groupId: string): string;
  /** Null in the demo, which has nothing to set. */
  settings: string | null;
}
