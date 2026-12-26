import { shownCount, tapIsActive } from "@/core/counts.ts";
import { sharedFreeTimes } from "@/core/free-times.ts";
import { LARGEST_GROUP } from "@/core/matching.ts";
import { meetingIsOver, wallClock } from "@/core/meeting.ts";
import type {
  ChatMessage,
  ClassSnapshot,
  GroupSeat,
  Identity,
  LitTopic,
  OpenGroup,
  Person,
  PrivateChat,
  StudyGroup,
} from "../types.ts";
import { COURSE } from "./content.ts";
import { ME, type DemoGroup, type DemoMessage, type DemoState, type DemoTap } from "./state.ts";

/**
 * The privacy boundary of the demo. This is the only place that turns private
 * state into something a screen can see, and it follows the same rules as the
 * real server: no count under three, no vote counts, no names before everyone
 * has agreed, and no hint of who sits in an open group.
 */
export function buildSnapshot(state: DemoState, now: number): ClassSnapshot {
  const me = state.people[ME]!;
  const taps = activeTaps(state, now);
  const mine = (kind: DemoTap["kind"]) => taps.find((tap) => tap.person === ME && tap.kind === kind);
  const label = (topicId: string | null | undefined) =>
    state.topics.find((topic) => topic.id === topicId)?.label ?? null;
  const topicTap = (kind: "lost" | "gets") => {
    const topicId = mine(kind)?.topicId;
    return topicId ? { topicId, label: label(topicId) ?? "" } : null;
  };

  const suggested = state.groups.find((group) => group.status === "gathering" && !group.accepted.includes(ME));
  const joined = state.groups.filter((group) => group.status !== "closed" && group.accepted.includes(ME));

  return {
    course: { ...COURSE, people: state.people.length },
    role: "student",
    me: {
      ...identityOf(state, ME),
      freeTimes: me.freeTimes,
      realName: me.realName,
      tags: me.tags,
      emailsOn: null,
      privateIsOn: state.privateIsOn,
    },
    topics: litTopics(state, taps),
    firstDay: shownCount(taps.filter((tap) => tap.kind === "first-day").length),
    taps: { lost: topicTap("lost"), gets: topicTap("gets"), firstDay: mine("first-day") !== undefined },
    messages: toChat(state, state.messages.slice(state.olderMessages)),
    hasOlderMessages: state.olderMessages > 0,
    suggestion: suggested
      ? {
          id: suggested.id,
          topic: label(suggested.topicId),
          seats: seatsOf(state, suggested),
          sharedTimes: suggested.sharedTimes,
        }
      : null,
    groups: joined.map(
      (group): StudyGroup => ({
        id: group.id,
        topic: label(group.topicId),
        status: group.status === "open" ? "open" : "gathering",
        seats: seatsOf(state, group),
        sharedTimes: group.sharedTimes,
        messages: toChat(state, group.messages),
        hasOlderMessages: false,
        meeting: group.meeting && {
          id: meetingId(group),
          option: group.meeting.option,
          isSet: group.meeting.isSet,
          isOver: meetingIsOver(group.meeting.option, group.meeting.isSet, wallClock(now)),
          iSaidYes: group.meeting.yes.includes(ME),
        },
        names: { shown: group.namesShown, iAgreed: group.nameVotes.includes(ME) },
      }),
    ),
    openGroups: groupsToJoin(state, now).map((group) => toOpenGroup(state, group, now)),
    privateChats: privateChats(state),
    blocked: state.blocked.map((id) => identityOf(state, state.people.findIndex((person) => person.id === id))),
    // Nobody looks after the demo class, and nobody else can join it.
    helping: [],
    chatIsOn: true,
    pausedUntil: null,
    iAmMuted: false,
    shareLink: null,
    reportsToReview: null,
    isOnline: true,
    version: 0,
  };
}

export function activeTaps(state: DemoState, now: number): DemoTap[] {
  return state.taps.filter((tap) => tapIsActive(tap.at, now));
}

export function meetingId(group: DemoGroup): string {
  return `${group.id}-meeting-${group.meeting?.round ?? 0}`;
}

export function countLost(taps: readonly DemoTap[], topicId: string): number {
  return taps.filter((tap) => tap.kind === "lost" && tap.topicId === topicId).length;
}

function litTopics(state: DemoState, taps: readonly DemoTap[]): LitTopic[] {
  return topicsFor(state)
    .flatMap(({ id, label }) => {
      const lost = shownCount(countLost(taps, id));
      return lost === null ? [] : [{ id, label, lost }];
    })
    .sort((a, b) => b.lost - a.lost || (a.label < b.label ? -1 : 1));
}

/** Topics without the ones the visitor reported. */
export function topicsFor(state: DemoState) {
  return state.topics.filter((topic) => !state.reported.includes(topic.id));
}

/**
 * The groups on the visitor's list, by the same rules as in a real class. A
 * block doesn't change the list, because that could tell who is in a group.
 */
export function groupsToJoin(state: DemoState, now: number): DemoGroup[] {
  const mine = state.people[ME]!.freeTimes;
  const myTopics = state.groups
    .filter((group) => group.status !== "closed" && group.members.includes(ME))
    .map((group) => group.topicId);
  return state.groups.filter(
    (group) =>
      group.status === "open" &&
      group.members.length < LARGEST_GROUP &&
      !group.namesShown &&
      // One group for each topic at a time.
      !myTopics.includes(group.topicId) &&
      !state.turnedAway.includes(group.id) &&
      !(group.topicId && state.reported.includes(group.topicId)) &&
      // Someone who hasn't said when they're free sees them all.
      (mine.length === 0 || timesOf(group, now).some((time) => mine.includes(time))),
  );
}

/** When the group meets, or could. */
function timesOf(group: DemoGroup, now: number) {
  const meeting = comingMeeting(group, now);
  return meeting ? [meeting.freeTime] : group.sharedTimes;
}

/** The meeting that a group has agreed on and not had yet. */
export function comingMeeting({ meeting }: DemoGroup, now: number) {
  return meeting?.isSet && !meetingIsOver(meeting.option, true, wallClock(now)) ? meeting.option : null;
}

function toOpenGroup(state: DemoState, group: DemoGroup, now: number): OpenGroup {
  const mine = state.people[ME]!.freeTimes;
  const meeting = comingMeeting(group, now);
  return {
    id: group.id,
    topic: state.topics.find((topic) => topic.id === group.topicId)?.label ?? null,
    taken: group.members.length,
    sharedTimes: mine.length === 0 ? group.sharedTimes : sharedFreeTimes([group.sharedTimes, mine]),
    someoneGetsIt: group.helpers.length > 0,
    meets: meeting && { date: meeting.date, time: meeting.time },
  };
}

function privateChats(state: DemoState): PrivateChat[] {
  if (!state.privateIsOn) return [];
  return state.privateChats
    .flatMap((chat): PrivateChat[] => {
      const person = identityOf(state, chat.person);
      if (chat.status === "ignored" || state.blocked.includes(person.id)) return [];
      return [
        {
          id: chat.id,
          person,
          as: identityOf(state, ME, chat.underOldName),
          status: chat.status,
          isNew: chat.messages.slice(chat.seen).some((message) => message.person !== ME),
          lastAt: chat.messages.at(-1)!.sentAt,
          messages: toChat(state, chat.messages),
          hasOlderMessages: false,
        },
      ];
    })
    .sort((a, b) => b.lastAt - a.lastAt);
}

/** The name the class sees. Whatever the visitor did before they switched stays with their nickname. */
function identityOf(state: DemoState, person: number, underOldName = false): Identity {
  if (person === ME && underOldName && state.oldName) {
    return { id: state.oldName.id, name: state.oldName.name, kind: "nickname" };
  }
  const { id, name, kind } = state.people[person]!;
  return { id, name, kind };
}

/** What a tap on a name shows, or null when nobody goes by it. */
export function lookAt(state: DemoState, identityId: string): Person | null {
  const isOldName = state.oldName?.id === identityId;
  const person = isOldName ? ME : state.people.findIndex(({ id }) => id === identityId);
  if (person < 0) return null;
  return {
    ...identityOf(state, person, isOldName),
    tags: shownTags(state, person, isOldName),
    helping: null,
  };
}

/** All tags of a real name. A nickname's tags stay hidden until three people share them. */
function shownTags(state: DemoState, person: number, underOldName = false): string[] {
  const { kind, tags } = underOldName && state.oldName ? { kind: "nickname", tags: state.oldName.tags } : state.people[person]!;
  if (kind === "real") return [...tags];
  const isSame = (a: string) => (b: string) => a.toLowerCase() === b.toLowerCase();
  return tags.flatMap((tag) => {
    const sharing = state.people.filter(
      ({ tags: theirs }, i) => theirs.some(isSame(tag)) || (i === ME && state.oldName?.tags.some(isSame(tag))),
    );
    // Spelled the way a classmate does, so that a spelling gives nobody away.
    return shownCount(sharing.length) === null ? [] : [sharing.at(-1)!.tags.find(isSame(tag)) ?? tag];
  });
}

/** Messages the way the visitor sees them: none from people they blocked. */
function toChat(state: DemoState, messages: readonly DemoMessage[]): ChatMessage[] {
  return messages.flatMap(({ id, person, text, sentAt, underOldName }) => {
    const author = identityOf(state, person, underOldName);
    if (state.blocked.includes(author.id)) return [];
    const why = text === null ? "joined" : state.reported.includes(id) ? "reported" : "shown";
    return { id, author, mine: person === ME, state: why, text: why === "shown" ? text! : "", sentAt };
  });
}

function seatsOf(state: DemoState, group: DemoGroup): GroupSeat[] {
  return group.members.map((member) => {
    const underOldName = member === ME && group.underOldName;
    return {
      identity: identityOf(state, member, underOldName),
      isMe: member === ME,
      getsIt: group.helpers.includes(member),
      tags: shownTags(state, member, underOldName),
      realName: group.namesShown ? state.people[member]!.realName : null,
    };
  });
}
