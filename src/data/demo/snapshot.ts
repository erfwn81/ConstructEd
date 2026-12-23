import { shownCount, tapIsActive } from "@/core/counts.ts";
import { meetingIsOver, wallClock } from "@/core/meeting.ts";
import type { ChatMessage, ClassSnapshot, GroupSeat, Identity, LitTopic, StudyGroup } from "../types.ts";
import { COURSE } from "./content.ts";
import { ME, type DemoGroup, type DemoMessage, type DemoPerson, type DemoState, type DemoTap } from "./state.ts";

/**
 * The privacy boundary of the demo. This is the only place that turns private
 * state into something a screen can see, and it follows the same rules as the
 * real server: no count under three, no vote counts, and no names before
 * everyone has agreed.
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
    me: { ...identityOf(me), freeTimes: me.freeTimes, realName: me.realName },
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
    blocked: state.blocked.map((id) => identityOf(state.people.find((person) => person.id === id)!)),
    // Nobody looks after the demo class, and nobody else can join it.
    chatIsOn: true,
    pausedUntil: null,
    iAmMuted: false,
    shareLink: null,
    reportsToReview: null,
    isOnline: true,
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

function identityOf(person: DemoPerson): Identity {
  return person.writesAsRealName
    ? { id: person.id, name: person.realName, kind: "real" }
    : { id: person.id, name: person.nickname, kind: "nickname" };
}

/** Messages the way the visitor sees them: none from people they blocked. */
function toChat(state: DemoState, messages: readonly DemoMessage[]): ChatMessage[] {
  return messages.flatMap((message) => {
    const author = identityOf(state.people[message.person]!);
    if (state.blocked.includes(author.id)) return [];
    const isReported = state.reported.includes(message.id);
    return {
      id: message.id,
      author,
      mine: message.person === ME,
      state: isReported ? "reported" : "shown",
      text: isReported ? "" : message.text,
      sentAt: message.sentAt,
    };
  });
}

function seatsOf(state: DemoState, group: DemoGroup): GroupSeat[] {
  return group.members.map((member) => {
    const person = state.people[member]!;
    return {
      identity: identityOf(person),
      isMe: member === ME,
      getsIt: group.helpers.includes(member),
      realName: group.namesShown ? person.realName : null,
    };
  });
}
