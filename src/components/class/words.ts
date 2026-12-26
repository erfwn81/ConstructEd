import { listFreeTimes, type FreeTime } from "@/core/free-times.ts";
import type { GroupSeat } from "@/data/types.ts";

export function groupTitle(topic: string | null): string {
  return topic === null ? "A first-day group" : `A group on ${topic}`;
}

/** On a list, where it says what the group is about and nothing else. */
export function topicTitle(topic: string | null): string {
  return topic ?? "First-day group";
}

export function yourGroupTitle(topic: string | null): string {
  return topic === null ? "Your first-day group" : `Your group on ${topic}`;
}

/** Says who gets it, and says so just as plainly when nobody does. */
export function helpSentence(topic: string | null, seats: readonly GroupSeat[]): string {
  if (topic === null) return "You all said you don't know anyone here.";
  const helpers = seats.filter((seat) => seat.getsIt);
  const other = helpers.find((seat) => !seat.isMe);
  if (helpers.some((seat) => seat.isMe)) return "You get this one. They'd like your help.";
  if (other) return `${other.identity.name} gets this.`;
  return "Nobody here gets this yet, so you'd work it out together.";
}

export function freeTogether(times: readonly FreeTime[]): string {
  return `You're all free ${listFreeTimes(times)}.`;
}

export function peopleCount(count: number): string {
  return count === 1 ? "1 person" : `${count} people`;
}
