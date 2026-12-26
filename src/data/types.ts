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
  /** A teacher always goes by their real name. */
  kind: "nickname" | "real" | "teacher";
}

/** What a tap on someone's name shows. */
export interface Person extends Identity {
  /** A nickname's tags are left out until three people in the class share them. */
  tags: string[];
  /** Whether they were asked to help look after the class. Only its owner is told. */
  helping: "asked" | "yes" | null;
}

export interface ChatMessage {
  id: string;
  author: Identity;
  mine: boolean;
  /**
   * Why the words are left out, if they are: this student reported them, enough
   * people did, or whoever looks after the class removed them. "joined" has no
   * words: it marks where a teacher or a new group member began to read.
   */
  state: "shown" | "reported" | "hidden" | "removed" | "joined";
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
  /** Under the same rule as in Person. */
  tags: string[];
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
  /** Null until this chat has loaded, which starts with openChat. */
  messages: ChatMessage[] | null;
  hasOlderMessages: boolean;
  meeting: GroupMeeting | null;
  names: {
    shown: boolean;
    /** The student's own answer. Nobody else's is ever sent. */
    iAgreed: boolean;
  };
}

/** A group with a seat left. Who is in it only shows after joining. */
export interface OpenGroup {
  id: string;
  topic: string | null;
  /** How many of its four seats are taken. */
  taken: number;
  sharedTimes: FreeTime[];
  someoneGetsIt: boolean;
  /** Set once the group has agreed on it. */
  meets: { date: string; time: string } | null;
}

export interface PrivateChat {
  id: string;
  person: Identity;
  /** The student's own name in this chat. It stays the one the chat began with. */
  as: Identity;
  /** "waiting" until they say yes, whatever the reason. "request" when it's this student's turn to. */
  status: "open" | "waiting" | "request";
  /** Something arrived since this student last looked. */
  isNew: boolean;
  lastAt: number;
  /** Null until this chat has loaded, which starts with openChat. */
  messages: ChatMessage[] | null;
  hasOlderMessages: boolean;
}

export interface ClassSnapshot {
  course: { id: string; name: string; when: string | null; people: number };
  /** A teacher sees the class chat and nothing else. Everything below is empty for them. */
  role: "student" | "owner" | "teacher";
  me: Identity & {
    freeTimes: FreeTime[];
    /** What to offer in the "show my name" box. */
    realName: string;
    /** All of them, also the ones that others can't see yet. */
    tags: string[];
    /** Null in the demo, which sends none. */
    emailsOn: boolean | null;
    privateIsOn: boolean;
  };
  topics: LitTopic[];
  /** How many people want a first-day group, or null below three. */
  firstDay: number | null;
  taps: MyTaps;
  messages: ChatMessage[];
  hasOlderMessages: boolean;
  suggestion: GroupSuggestion | null;
  groups: StudyGroup[];
  /** Groups to join without waiting for a suggestion. */
  openGroups: OpenGroup[];
  /** Newest first. */
  privateChats: PrivateChat[];
  /** The names by which this student was asked to help look after the class. */
  helping: (Identity & { accepted: boolean })[];
  /** Whoever made the class can turn its chat off and keep the buttons and groups. */
  chatIsOn: boolean;
  /** When a pause for every chat ends, such as one for an exam. Null when there is none. */
  pausedUntil: number | null;
  iAmMuted: boolean;
  /** Names this student blocked. */
  blocked: Identity[];
  /** What classmates open to join. Null for a teacher, and in the demo, which nobody else can join. */
  shareLink: string | null;
  /** Reported messages to look at. Null for anyone who doesn't look after the class. */
  reportsToReview: number | null;
  /** False while the class can't be reached. What is on screen may be old. */
  isOnline: boolean;
  /** Goes up when anything but the messages may have changed. The settings load again with it. */
  version: number;
}

/** Every action says whether it worked. A refusal carries words to show the student. */
export type Outcome = { ok: true } | { ok: false; message: string };

/** What the owner and the helpers of a class can do. None of it says who a nickname is. */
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

  // The rest is for the owner. The server refuses a helper.
  setClassChat(isOn: boolean): Promise<Outcome>;
  replaceLink(): Promise<Outcome>;
  saveDetails(details: ClassDetails): Promise<Outcome>;
  askToHelp(identityId: string): Promise<Outcome>;
  removeHelper(identityId: string): Promise<Outcome>;
  inviteTeacher(email: string): Promise<Outcome>;
  cancelInvitation(invitationId: string): Promise<Outcome>;
  /** Their messages go with them. */
  removeTeacher(identityId: string): Promise<Outcome>;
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
  where: "class" | "group" | "private";
  isHidden: boolean;
  /** How many people gave each reason. Never who. */
  reasons: Partial<Record<ReportReason, number>>;
}

export interface LoggedAction {
  id: number;
  at: number;
  by: "you" | "owner" | "helper";
  /** The name a helper was asked by. Null for the owner, who a helper may not know. */
  helper: string | null;
  action: string;
  about: string | null;
  detail: string | null;
}

export interface ClassSettings {
  reports: ReportedMessage[];
  muted: Identity[];
  log: LoggedAction[];
  /** Null for a helper. */
  forOwner: OwnerSettings | null;
}

export interface OwnerSettings {
  details: ClassDetails;
  helpers: (Identity & { accepted: boolean })[];
  teachers: Identity[];
  /** Addresses that the owner typed. Each one is gone once the teacher has joined. */
  invitations: TeacherInvitation[];
}

export interface TeacherInvitation {
  id: string;
  email: string;
  /** The page that lets this one address in as a teacher. */
  link: string;
}

export interface ClassData {
  readonly mode: "demo" | "live";

  readonly subscribe: (listener: () => void) => () => void;
  /** Returns the same object until something changes. */
  readonly getSnapshot: () => ClassSnapshot;

  // A chat is the class chat, which is null, or the id of a group or a private chat.
  sendMessage(chatId: string | null, text: string): Promise<Outcome>;
  loadOlderMessages(chatId: string | null): Promise<Outcome>;
  /** Call this when a group or a private chat comes on screen. */
  openChat(chatId: string): void;
  reportMessage(messageId: string, reason: ReportReason): Promise<Outcome>;

  /** Null when nobody here goes by it. */
  lookAtPerson(identityId: string): Promise<Person | null>;
  /** A block hides one name, and keeps the person behind it out of the student's groups. */
  blockPerson(identityId: string): Promise<Outcome>;
  unblockPerson(identityId: string): Promise<Outcome>;
  /** The first message to someone. It stays the only one until they say yes. */
  writePrivately(identityId: string, text: string): Promise<Outcome>;
  /** Nobody is told about a no. */
  answerPrivateRequest(chatId: string, accept: boolean): Promise<Outcome>;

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
  joinOpenGroup(groupId: string): Promise<Outcome>;
  leaveGroup(groupId: string): Promise<Outcome>;
  answerMeeting(groupId: string, meetingId: string, answer: "yes" | "another"): Promise<Outcome>;
  /** A name agrees to show it. Null takes the agreement back while names are still hidden. */
  agreeToNames(groupId: string, realName: string | null): Promise<Outcome>;

  // What a student can set about themselves.
  /** One way only. Everything from before stays with the nickname, and nothing links the two. */
  switchToRealName(name: string): Promise<Outcome>;
  saveTags(tags: readonly string[], major: string): Promise<Outcome>;
  setPrivateMessages(isOn: boolean): Promise<Outcome>;
  /** Real classes only, and for all classes of this student at once. */
  setEmails?(isOn: boolean): Promise<Outcome>;
  /** Real classes only. A no also works later on, to stop helping. */
  answerHelpRequest?(identityId: string, accept: boolean): Promise<Outcome>;

  /** Real classes only. The server refuses everyone who doesn't look after the class. */
  readonly lookingAfter?: LookingAfter;
  /** The demo only. */
  startOver?(): void;
}

export interface ClassLinks {
  class: string;
  group(groupId: string): string;
  /** All private chats, one of them, or the one with a person, who may not have been written to yet. */
  privately(which?: { chat: string } | { person: string }): string;
  settings: string;
}
