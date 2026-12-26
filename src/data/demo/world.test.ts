import { describe, expect, it } from "vitest";
import { FREE_TIMES } from "@/core/free-times.ts";
import type { ClassSnapshot, StudyGroup } from "../types.ts";
import { createDemoState, ME, type DemoState } from "./state.ts";
import { DemoWorld } from "./world.ts";

const START = Date.parse("2026-12-28T16:00:00Z");

/** A visitor with a fake clock. */
class Visitor {
  readonly world: DemoWorld;
  now = START;

  constructor(seed: string | number = 1) {
    this.world = new DemoWorld(createDemoState(String(seed), START));
  }

  get seconds() {
    return (this.now - START) / 1000;
  }

  see(): ClassSnapshot {
    return this.world.snapshot(this.now);
  }

  wait(seconds: number) {
    this.now += seconds * 1000;
    this.world.advance(this.now);
    return this.see();
  }

  /** Waits a second at a time until something is on screen. */
  waitFor<T>(look: (seen: ClassSnapshot) => T | null | undefined | false, what: string): T {
    for (let i = 0; i < 90; i++) {
      const found = look(this.see());
      if (found) return found;
      this.wait(1);
    }
    throw new Error(`Waited 90 seconds for ${what}`);
  }

  joinSuggestedGroup(): StudyGroup {
    const suggestion = this.waitFor((seen) => seen.suggestion, "a suggestion");
    this.wait(3);
    expect(this.world.answerSuggestion(suggestion.id, true, this.now)).toEqual({ ok: true });
    return this.waitFor((seen) => seen.groups.find((g) => g.id === suggestion.id && g.status === "open"), "the group");
  }

  group(id: string): StudyGroup {
    return this.see().groups.find((group) => group.id === id)!;
  }
}

function secretsOf(state: DemoState): string[] {
  return state.people.filter((person, i) => i !== ME && person.kind === "nickname").map((person) => person.realName);
}

describe("the visitor's two minutes", () => {
  const seeds = Array.from({ length: 40 }, (_, i) => i);

  it.each(seeds)("goes from I'm lost to names on the seats (class %i)", (seed) => {
    const visitor = new Visitor(seed);
    const { world } = visitor;

    visitor.wait(8);
    const before = visitor.see().topics.find((topic) => topic.id === "osmosis")!.lost;
    expect(world.tapLost({ topicId: "osmosis" }, visitor.now)).toEqual({ ok: true });
    expect(visitor.see().topics.find((topic) => topic.id === "osmosis")!.lost).toBe(before + 1);

    visitor.wait(6);
    expect(world.saveFreeTimes([FREE_TIMES[seed % 10]!], visitor.now)).toEqual({ ok: true });
    const suggestion = visitor.waitFor((seen) => seen.suggestion, "a suggestion");
    expect(visitor.see().topics.find((topic) => topic.id === "osmosis")!.lost).toBeGreaterThan(before + 1);
    expect(suggestion.topic).toBe("osmosis");
    expect(suggestion.seats.length).toBeGreaterThanOrEqual(3);
    expect(suggestion.seats.length).toBeLessThanOrEqual(4);
    expect(suggestion.seats.some((seat) => seat.getsIt)).toBe(true);
    expect(suggestion.seats.filter((seat) => seat.isMe)).toHaveLength(1);
    expect(suggestion.sharedTimes).toContain(FREE_TIMES[seed % 10]);

    const { id } = visitor.joinSuggestedGroup();
    visitor.wait(5);
    expect(visitor.group(id).messages!.length).toBeGreaterThan(0);
    expect(world.sendMessage(id, "why does the water move at all?", visitor.now)).toEqual({ ok: true });
    visitor.wait(4);
    expect(visitor.group(id).messages!.at(-1)!.mine).toBe(false);

    expect(world.answerMeeting(id, visitor.group(id).meeting!.id, "yes", visitor.now)).toEqual({ ok: true });
    visitor.waitFor((seen) => seen.groups[0]!.meeting!.isSet, "the meeting");

    visitor.wait(4);
    expect(world.agreeToNames(id, "Ada Byron", visitor.now)).toEqual({ ok: true });
    visitor.waitFor((seen) => seen.groups[0]!.names.shown, "the names");
    expect(visitor.group(id).seats.every((seat) => seat.realName)).toBe(true);
    expect(visitor.group(id).seats.find((seat) => seat.isMe)!.realName).toBe("Ada Byron");
    expect(visitor.seconds).toBeLessThan(75);
  });

  it.each(seeds)("works for a topic nobody has written yet (class %i)", (seed) => {
    const visitor = new Visitor(seed);
    visitor.wait(3);
    expect(visitor.world.tapLost({ text: "I don't get the krebs cycle" }, visitor.now)).toEqual({ ok: true });
    expect(visitor.see().taps.lost?.label).toBe("the krebs cycle");
    expect(visitor.see().topics.some((topic) => topic.label === "the krebs cycle"), "no count for one person").toBe(false);
    visitor.world.saveFreeTimes(["tue-eve"], visitor.now);
    visitor.waitFor((seen) => seen.topics.find((topic) => topic.label === "the krebs cycle"), "a count");
    const group = visitor.joinSuggestedGroup();
    expect(group.topic).toBe("the krebs cycle");
    expect(group.seats.some((seat) => seat.getsIt)).toBe(true);
    expect(visitor.seconds).toBeLessThan(40);
  });

  it.each(seeds)("works for someone who gets it (class %i)", (seed) => {
    const visitor = new Visitor(seed);
    visitor.world.saveFreeTimes(["wed-day", "fri-day"], visitor.now);
    expect(visitor.world.tapGetsIt("mitosis-meiosis", visitor.now)).toEqual({ ok: true });
    const group = visitor.joinSuggestedGroup();
    expect(group.seats.find((seat) => seat.isMe)!.getsIt).toBe(true);
    expect(group.seats.filter((seat) => !seat.getsIt).length).toBeGreaterThanOrEqual(2);
    expect(visitor.seconds).toBeLessThan(40);
  });

  it.each(seeds)("works for someone who knows nobody (class %i)", (seed) => {
    const visitor = new Visitor(seed);
    expect(visitor.world.tapFirstDay(visitor.now)).toEqual({ ok: true });
    visitor.wait(5);
    visitor.world.saveFreeTimes(["mon-day"], visitor.now);
    const group = visitor.joinSuggestedGroup();
    expect(group.topic).toBeNull();
    expect(visitor.see().taps.firstDay).toBe(false);
    expect(visitor.seconds).toBeLessThan(40);
  });

  it.each(seeds)("suggests a different group after a no (class %i)", (seed) => {
    const visitor = new Visitor(seed);
    visitor.world.tapLost({ topicId: "atp" }, visitor.now);
    visitor.world.saveFreeTimes(["thu-eve"], visitor.now);
    const first = visitor.waitFor((seen) => seen.suggestion, "a suggestion");
    visitor.world.answerSuggestion(first.id, false, visitor.now);
    expect(visitor.see().suggestion).toBeNull();
    expect(visitor.see().taps.lost, "still on the list").not.toBeNull();
    const second = visitor.waitFor((seen) => seen.suggestion, "another suggestion");
    const people = (seats: typeof first.seats) => seats.map((seat) => seat.identity.id).sort();
    expect(people(second.seats)).not.toEqual(people(first.seats));
  });
});

describe("what a screen may know", () => {
  it("never holds a count under three", () => {
    const visitor = new Visitor();
    for (let i = 0; i < 40; i++) {
      const seen = visitor.wait(1);
      for (const topic of seen.topics) expect(topic.lost).toBeGreaterThanOrEqual(3);
      expect(seen.firstDay === null || seen.firstDay >= 3).toBe(true);
    }
    const [suggestion] = visitor.world.findSimilarTopics("ATP", visitor.now);
    expect(suggestion).toEqual({ id: "atp", label: "what ATP actually does", lost: null });
  });

  it("holds no real name before everyone agrees, and no hint of who has", () => {
    const visitor = new Visitor("names");
    visitor.world.tapLost({ topicId: "osmosis" }, visitor.now);
    visitor.world.saveFreeTimes(["tue-eve"], visitor.now);
    const { id } = visitor.joinSuggestedGroup();
    const secrets = secretsOf(visitor.world.state);

    visitor.world.agreeToNames(id, "Ada Byron", visitor.now);
    let quiet: string | null = null;
    while (!visitor.group(id).names.shown) {
      const seen = visitor.see();
      const text = JSON.stringify(seen);
      for (const name of secrets) expect(text).not.toContain(name);
      // The part about names must not change at all while the others make up their minds.
      const names = JSON.stringify([visitor.group(id).names, visitor.group(id).seats]);
      quiet ??= names;
      expect(names).toBe(quiet);
      visitor.wait(0.25);
    }
    expect(Object.keys(visitor.group(id).names).sort()).toEqual(["iAgreed", "shown"]);

    // Once shown, the names are in this group and nowhere else.
    const { groups, ...rest } = visitor.see();
    const elsewhere = JSON.stringify([rest, groups.map((group) => group.messages)]);
    for (const name of secrets) expect(elsewhere).not.toContain(name);
  });

  it("lets the visitor take back their yes until names are shown", () => {
    const visitor = new Visitor("undo");
    visitor.world.tapFirstDay(visitor.now);
    visitor.world.saveFreeTimes(["tue-eve"], visitor.now);
    const { id } = visitor.joinSuggestedGroup();
    visitor.world.agreeToNames(id, "Ada Byron", visitor.now);
    visitor.world.agreeToNames(id, null, visitor.now);
    visitor.wait(60);
    expect(visitor.group(id).names).toEqual({ shown: false, iAgreed: false });
    visitor.world.agreeToNames(id, "Ada Byron", visitor.now);
    visitor.waitFor((seen) => seen.groups[0]!.names.shown, "the names");
  });
});

describe("the demo's rules", () => {
  it("limits messages the way a real class does", () => {
    const visitor = new Visitor();
    const { world } = visitor;
    expect(world.sendMessage(null, "hello", visitor.now).ok).toBe(true);
    expect(world.sendMessage(null, "hello again", visitor.now).ok).toBe(false);
    visitor.wait(4);
    expect(world.sendMessage(null, "see notes.com", visitor.now).ok).toBe(false);
    expect(world.sendMessage(null, "  ", visitor.now).ok).toBe(false);
    expect(world.sendMessage(null, "does anyone get osmosis?", visitor.now).ok).toBe(true);
    const mine = visitor.wait(8).messages.filter((message) => message.mine);
    expect(mine.map((message) => message.text)).toEqual(["hello", "does anyone get osmosis?"]);
  });

  it("answers in class chat", () => {
    const visitor = new Visitor();
    const before = visitor.see().messages.length;
    visitor.world.sendMessage(null, "I'm so lost on osmosis", visitor.now);
    visitor.wait(5);
    expect(visitor.see().messages.length).toBeGreaterThan(before + 1);
    expect(visitor.see().messages.at(-1)!.mine).toBe(false);
  });

  it("never merges a topic by itself, and asks when the words are the same", () => {
    const visitor = new Visitor();
    expect(visitor.world.tapLost({ text: "Osmosis" }, visitor.now).ok).toBe(false);
    expect(visitor.see().taps.lost).toBeNull();
    expect(visitor.world.tapLost({ text: "osmosis in plants" }, visitor.now).ok).toBe(true);
    expect(visitor.see().taps.lost!.topicId).not.toBe("osmosis");
  });

  it("offers a new time when asked for another, and starts the yeses again", () => {
    const visitor = new Visitor("meeting");
    visitor.world.tapFirstDay(visitor.now);
    visitor.world.saveFreeTimes(["tue-eve"], visitor.now);
    const { id } = visitor.joinSuggestedGroup();
    const first = visitor.group(id).meeting!;
    visitor.wait(15);
    expect(visitor.group(id).meeting!.isSet, "not without the visitor").toBe(false);
    expect(visitor.world.answerMeeting(id, first.id, "another", visitor.now).ok).toBe(true);
    const second = visitor.group(id).meeting!;
    expect(second.option).not.toEqual(first.option);
    expect(visitor.world.answerMeeting(id, first.id, "yes", visitor.now).ok, "a late yes to the old time").toBe(false);
    visitor.world.answerMeeting(id, second.id, "yes", visitor.now);
    expect(visitor.group(id).meeting!.isSet).toBe(false);
    visitor.waitFor((seen) => seen.groups[0]!.meeting!.isSet, "the meeting");
  });

  it("clears a tap, and stops looking", () => {
    const visitor = new Visitor();
    visitor.world.tapLost({ topicId: "osmosis" }, visitor.now);
    visitor.world.saveFreeTimes(["tue-eve"], visitor.now);
    visitor.world.clearTap("lost");
    visitor.wait(20);
    expect(visitor.see().suggestion).toBeNull();
    expect(visitor.see().taps.lost).toBeNull();
  });

  it("drops taps after 24 hours", () => {
    const visitor = new Visitor();
    visitor.world.tapLost({ topicId: "osmosis" }, visitor.now);
    visitor.wait(25 * 60 * 60);
    expect(visitor.see().taps.lost).toBeNull();
    expect(visitor.see().topics).toEqual([]);
  });

  it("needs at least one free time", () => {
    expect(new Visitor().world.saveFreeTimes([], START).ok).toBe(false);
  });

  it("loads older messages until there are none", () => {
    const visitor = new Visitor();
    let seen = visitor.see();
    const first = seen.messages.length;
    for (let i = 0; seen.hasOlderMessages && i < 20; i++) {
      visitor.world.loadOlderMessages();
      seen = visitor.see();
    }
    expect(seen.hasOlderMessages).toBe(false);
    expect(seen.messages.length).toBeGreaterThan(first);
    const times = seen.messages.map((message) => message.sentAt);
    expect([...times].sort((a, b) => a - b)).toEqual(times);
  });

  it("carries on the same way after a reload", () => {
    const visitor = new Visitor("reload");
    visitor.world.tapLost({ topicId: "osmosis" }, visitor.now);
    visitor.world.saveFreeTimes(["tue-eve"], visitor.now);
    visitor.wait(2);
    const reloaded = new DemoWorld(JSON.parse(JSON.stringify(visitor.world.state)) as DemoState);
    visitor.wait(20);
    reloaded.advance(visitor.now);
    expect(reloaded.snapshot(visitor.now)).toEqual(visitor.see());
    expect(reloaded.snapshot(visitor.now).suggestion).not.toBeNull();
  });

  it("can form several groups in a row", () => {
    const visitor = new Visitor("several");
    visitor.world.saveFreeTimes(["tue-eve", "thu-day"], visitor.now);
    for (const topicId of ["osmosis", "atp", "punnett", "light-reactions"]) {
      expect(visitor.world.tapLost({ topicId }, visitor.now).ok).toBe(true);
      visitor.joinSuggestedGroup();
      expect(visitor.world.tapLost({ topicId }, visitor.now).ok, "one group for each topic").toBe(false);
    }
    expect(visitor.see().groups).toHaveLength(4);
    const others = visitor.see().groups.flatMap((g) => g.seats.filter((s) => !s.isMe).map((s) => s.identity.id));
    expect(new Set(others).size, "nobody sits in two of the groups").toBe(others.length);
  });

  it("hides the words of a message the visitor reports, but not from their own", () => {
    const visitor = new Visitor();
    const theirs = visitor.see().messages.find((message) => !message.mine)!;
    expect(visitor.world.reportMessage(theirs.id)).toEqual({ ok: true });
    const seen = visitor.see().messages.find(({ id }) => id === theirs.id)!;
    expect(seen).toMatchObject({ state: "reported", text: "" });
    visitor.world.sendMessage(null, "hello", visitor.now);
    const mine = visitor.see().messages.find((message) => message.mine)!;
    expect(visitor.world.reportMessage(mine.id).ok).toBe(false);
    expect(visitor.see().messages.find(({ id }) => id === mine.id)!.text).toBe("hello");
  });

  it("takes a reported topic off the screen and out of the suggestions", () => {
    const visitor = new Visitor();
    const { world } = visitor;
    expect(world.findSimilarTopics("osmosis", visitor.now).map(({ id }) => id)).toContain("osmosis");
    expect(world.reportTopic("osmosis")).toEqual({ ok: true });
    expect(visitor.see().topics.map(({ id }) => id)).not.toContain("osmosis");
    expect(world.findSimilarTopics("osmosis", visitor.now).map(({ id }) => id)).not.toContain("osmosis");
  });

  it("keeps a blocked classmate out of the chat and out of every group, until the block is lifted", () => {
    const visitor = new Visitor("block");
    const { world } = visitor;
    world.saveFreeTimes(["tue-eve"], visitor.now);
    world.tapLost({ topicId: "osmosis" }, visitor.now);
    const suggestion = visitor.waitFor((seen) => seen.suggestion, "a suggestion");
    const { identity } = suggestion.seats.find((seat) => !seat.isMe)!;
    expect(world.blockPerson(identity.id)).toEqual({ ok: true });
    expect(visitor.see().blocked).toEqual([identity]);
    world.answerSuggestion(suggestion.id, false, visitor.now);
    const seatsBeside = () => visitor.see().suggestion?.seats.map((seat) => seat.identity.id) ?? [];
    for (let i = 0; i < 4; i++) {
      const next = visitor.waitFor((seen) => seen.suggestion, "another suggestion");
      expect(seatsBeside()).not.toContain(identity.id);
      world.answerSuggestion(next.id, false, visitor.now);
    }

    const talker = visitor.see().messages.find((message) => !message.mine)!.author;
    const count = () => visitor.see().messages.filter((message) => message.author.id === talker.id).length;
    const before = count();
    world.blockPerson(talker.id);
    expect(count()).toBe(0);
    world.unblockPerson(talker.id);
    expect(count()).toBe(before);
    expect(world.blockPerson(visitor.see().me.id).ok, "not yourself").toBe(false);
    expect(world.blockPerson("nobody").ok).toBe(false);
  });

  it("lets the visitor leave a group and find another one", () => {
    const visitor = new Visitor("leave");
    const { world } = visitor;
    world.saveFreeTimes(["tue-eve"], visitor.now);
    world.tapLost({ topicId: "osmosis" }, visitor.now);
    const first = visitor.joinSuggestedGroup();
    expect(world.leaveGroup(first.id)).toEqual({ ok: true });
    expect(visitor.see().groups).toEqual([]);
    expect(world.sendMessage(first.id, "still here?", visitor.now).ok).toBe(false);
    expect(world.leaveGroup(first.id).ok, "only once").toBe(false);
    visitor.wait(30);
    expect(visitor.see().groups, "nobody pulls them back in").toEqual([]);
    expect(world.tapLost({ topicId: "osmosis" }, visitor.now)).toEqual({ ok: true });
    const second = visitor.joinSuggestedGroup();
    const names = (group: StudyGroup) => group.seats.map((seat) => seat.identity.id).sort();
    expect(names(second)).not.toEqual(names(first));
  });

  it("finds a new time once a meeting is over", () => {
    const visitor = new Visitor("over");
    visitor.world.tapFirstDay(visitor.now);
    visitor.world.saveFreeTimes(["tue-eve"], visitor.now);
    const { id } = visitor.joinSuggestedGroup();
    const { id: first } = visitor.group(id).meeting!;
    visitor.world.answerMeeting(id, first, "yes", visitor.now);
    visitor.waitFor((seen) => seen.groups[0]!.meeting!.isSet, "the meeting");
    expect(visitor.group(id).meeting!.isOver).toBe(false);
    expect(visitor.world.answerMeeting(id, first, "another", visitor.now).ok, "it is settled").toBe(false);

    visitor.wait(3 * 24 * 60 * 60);
    expect(visitor.group(id).meeting!.isOver).toBe(true);
    expect(visitor.world.answerMeeting(id, first, "yes", visitor.now).ok, "too late").toBe(false);
    expect(visitor.world.answerMeeting(id, first, "another", visitor.now)).toEqual({ ok: true });
    const next = visitor.group(id).meeting!;
    expect(next).toMatchObject({ isSet: false, isOver: false, iSaidYes: false });
    visitor.world.answerMeeting(id, next.id, "yes", visitor.now);
    visitor.waitFor((seen) => seen.groups[0]!.meeting!.isSet, "the next meeting");
  });
});

describe("open groups", () => {
  it("lists groups with a seat left, and never who is in them", () => {
    const visitor = new Visitor("open");
    const { openGroups } = visitor.see();
    expect(openGroups.map(({ topic, taken }) => [topic, taken])).toEqual([
      ["osmosis", 2],
      ["mitosis vs meiosis", 3],
      [null, 3],
      ["how DNA copies itself", 3],
    ]);
    const text = JSON.stringify(openGroups);
    for (const { id, name, realName } of visitor.world.state.people) {
      for (const secret of [id, name, realName]) expect(text).not.toContain(secret);
    }
  });

  it.each(FREE_TIMES)("has one for someone who is free only then: %s", (time) => {
    const visitor = new Visitor("week");
    visitor.world.saveFreeTimes([time], visitor.now);
    const { openGroups } = visitor.see();
    expect(openGroups.length).toBeGreaterThan(0);
    expect(openGroups.length, "only the ones that fit").toBeLessThan(4);
    for (const group of openGroups) expect(group.sharedTimes).toEqual([time]);

    // The start of a class differs each time, so try a few.
    for (let seed = 0; seed < 5; seed++) {
      const other = new Visitor(seed);
      other.world.saveFreeTimes([time], other.now);
      const [first] = other.see().openGroups;
      expect(other.world.joinOpenGroup(first!.id, other.now)).toEqual({ ok: true });
      const group = other.group(first!.id);
      expect(group.seats).toHaveLength(first!.taken + 1);
      expect(group.sharedTimes).toEqual([time]);
      expect(group.meeting!.option.freeTime).toBe(time);
    }
  });

  it("takes the visitor all the way to names, reading only from when they joined", () => {
    const visitor = new Visitor("join");
    const { world } = visitor;
    world.saveFreeTimes(["tue-eve"], visitor.now);
    world.tapLost({ topicId: "osmosis" }, visitor.now);
    const { id } = visitor.see().openGroups.find((group) => group.topic === "osmosis")!;
    expect(world.joinOpenGroup(id, visitor.now)).toEqual({ ok: true });

    const group = visitor.group(id);
    expect(group).toMatchObject({ status: "open", topic: "osmosis" });
    expect(group.messages).toMatchObject([{ mine: true, state: "joined", text: "" }]);
    expect(visitor.see().taps.lost, "they have a group now").toBeNull();
    expect(visitor.see().openGroups.map((open) => open.topic), "one group for each topic").not.toContain("osmosis");

    visitor.wait(6);
    expect(visitor.group(id).messages!.filter((message) => !message.mine).length).toBeGreaterThan(0);
    world.answerMeeting(id, visitor.group(id).meeting!.id, "yes", visitor.now);
    visitor.waitFor(() => visitor.group(id).meeting!.isSet, "the meeting");
    world.agreeToNames(id, "Ada Byron", visitor.now);
    visitor.waitFor(() => visitor.group(id).names.shown, "the names");
    expect(visitor.see().suggestion, "nobody else is asked for the same topic").toBeNull();
  });

  it("counts joining as a yes to a meeting that the list already shows", () => {
    const visitor = new Visitor("set");
    const open = visitor.see().openGroups.find((group) => group.meets)!;
    visitor.world.joinOpenGroup(open.id, visitor.now);
    const { meeting } = visitor.group(open.id);
    expect(meeting).toMatchObject({ isSet: true, iSaidYes: true });
    expect(meeting!.option).toMatchObject(open.meets!);
  });

  it("doesn't let a block show who is in a group", () => {
    const visitor = new Visitor("probe");
    const { world } = visitor;
    const before = visitor.see().openGroups;
    const group = world.state.groups.find(({ id }) => id === before[0]!.id)!;
    world.blockPerson(world.state.people[group.members[0]!]!.id);
    expect(visitor.see().openGroups).toEqual(before);
    const refusal = world.joinOpenGroup(group.id, visitor.now);
    expect(refusal).toEqual(world.joinOpenGroup("gone", visitor.now));
    expect(refusal.ok).toBe(false);
    expect(visitor.see().openGroups).toEqual(before.slice(1));
  });
});

describe("private messages", () => {
  const someone = (visitor: Visitor) => visitor.see().messages.find((message) => !message.mine)!.author;

  it("starts with one message, and goes on once they say yes", () => {
    const visitor = new Visitor("private");
    const { world } = visitor;
    const person = someone(visitor);
    expect(world.writePrivately(person.id, "hi, do you have the slides?", visitor.now)).toEqual({ ok: true });
    const [chat] = visitor.see().privateChats;
    expect(chat).toMatchObject({ person, status: "waiting", isNew: false });
    visitor.now += 4_000;
    // The answer is due by now, but nothing has played it yet.
    expect(world.sendMessage(chat!.id, "hello?", visitor.now).ok, "one message until then").toBe(false);

    const open = visitor.waitFor((seen) => seen.privateChats.find(({ status }) => status === "open"), "a yes");
    expect(open.isNew).toBe(true);
    expect(world.sawPrivateChat(open.id)).toBe(true);
    expect(visitor.see().privateChats[0]!.isNew).toBe(false);
    expect(world.sendMessage(open.id, "thanks!", visitor.now)).toEqual({ ok: true });
    visitor.wait(5);
    expect(visitor.see().privateChats).toHaveLength(1);
    expect(visitor.see().privateChats[0]!.messages!.map((message) => message.mine)).toEqual([true, false, true, false]);
  });

  it("brings one request, which the visitor can take or leave", () => {
    for (const accept of [true, false]) {
      const visitor = new Visitor("request");
      const { world } = visitor;
      world.sendMessage(null, "hello all", visitor.now);
      const request = visitor.waitFor((seen) => seen.privateChats[0], "a request");
      expect(visitor.seconds).toBeLessThan(20);
      expect(request).toMatchObject({ status: "request", isNew: true });
      expect(world.answerPrivateRequest(request.id, accept, visitor.now)).toEqual({ ok: true });
      expect(world.answerPrivateRequest(request.id, accept, visitor.now).ok, "only once").toBe(false);
      const chats = visitor.wait(200).privateChats;
      expect(chats.length, "no second one").toBe(accept ? 1 : 0);
      if (accept) expect(chats[0]!.messages!.length).toBe(2);
    }
  });

  it("lets nothing through while they are off, or from someone blocked", () => {
    const visitor = new Visitor("off");
    const { world } = visitor;
    const person = someone(visitor);
    world.writePrivately(person.id, "hi there", visitor.now);
    world.blockPerson(person.id);
    expect(visitor.wait(10).privateChats).toEqual([]);
    expect(world.writePrivately(person.id, "hi again", visitor.now).ok).toBe(false);
    world.unblockPerson(person.id);
    expect(visitor.see().privateChats[0]!.messages, "what came in between is lost").toHaveLength(1);

    world.setPrivateMessages(false);
    expect(visitor.wait(200).privateChats).toEqual([]);
    const other = visitor.see().messages.find((message) => !message.mine && message.author.id !== person.id)!.author;
    expect(world.writePrivately(other.id, "hello", visitor.now).ok).toBe(false);
    world.setPrivateMessages(true);
    expect(visitor.see().privateChats).toHaveLength(1);
  });
});

describe("the visitor's own name and tags", () => {
  it("starts the real name afresh, and leaves everything from before to the nickname", () => {
    const visitor = new Visitor("switch");
    const { world } = visitor;
    const before = visitor.see().me;
    world.sendMessage(null, "hello", visitor.now);
    world.saveTags(["First year"], "Biology");
    world.joinOpenGroup(visitor.see().openGroups[0]!.id, visitor.now);
    visitor.wait(4);
    const talker = visitor.see().messages.find((message) => !message.mine)!.author;
    world.writePrivately(talker.id, "hi", visitor.now);
    visitor.wait(4);

    expect(world.switchToRealName("  Ada   Byron ")).toEqual({ ok: true });
    const seen = visitor.see();
    expect(seen.me).toMatchObject({ name: "Ada Byron", kind: "real", realName: "Ada Byron", tags: [] });
    expect(seen.me.id).not.toBe(before.id);
    const nickname = { id: before.id, name: before.name, kind: "nickname" };
    expect(seen.messages.find((message) => message.mine)!.author).toEqual(nickname);
    expect(seen.groups[0]!.seats.find((seat) => seat.isMe)!.identity).toEqual(nickname);
    expect(seen.privateChats[0]!.as).toEqual(nickname);

    // New things carry the new name. Old chats go on under the old one.
    world.sendMessage(null, "hello again", visitor.now);
    visitor.wait(4);
    world.sendMessage(seen.groups[0]!.id, "see you there", visitor.now);
    visitor.wait(4);
    world.writePrivately(talker.id, "hi, we haven't talked", visitor.now);
    const after = visitor.see();
    const mine = after.messages.filter((message) => message.mine).map((message) => message.author.name);
    expect(mine).toEqual([before.name, "Ada Byron"]);
    const inGroup = after.groups[0]!.messages!.filter((message) => message.mine);
    expect(new Set(inGroup.map((message) => message.author.name))).toEqual(new Set([before.name]));
    const withThem = after.privateChats.filter((chat) => chat.person.id === talker.id);
    expect(withThem.map((chat) => chat.as.name)).toEqual(["Ada Byron", before.name]);
    expect(world.switchToRealName("Someone Else").ok, "one way only").toBe(false);
  });

  it("refuses what isn't a name", () => {
    const visitor = new Visitor("names");
    const nickname = visitor.see().messages.find((message) => message.author.kind === "nickname")!.author.name;
    for (const name of ["", "  ", "x@y.com", nickname, nickname.toLowerCase()]) {
      expect(visitor.world.switchToRealName(name).ok, name).toBe(false);
    }
    expect(visitor.see().me.kind).toBe("nickname");
  });

  it("shows a nickname's tag only when three people share it", () => {
    const visitor = new Visitor("tags");
    const { world } = visitor;
    for (const [i, person] of world.state.people.entries()) {
      person.tags = i === 1 || i === 2 ? ["Transfer", "Nursing"] : [];
      if (i === 1) person.kind = "real";
    }
    const tagsOf = (person: number) => world.lookAtPerson(world.state.people[person]!.id)!.tags;
    expect(tagsOf(1), "a real name shows all of them").toEqual(["Transfer", "Nursing"]);
    expect(tagsOf(2)).toEqual([]);
    expect(world.saveTags(["Transfer", "First year", "made up"], "  history of   art ")).toEqual({ ok: true });
    expect(visitor.see().me.tags).toEqual(["history of art", "First year", "Transfer"]);
    expect(tagsOf(2)).toEqual(["Transfer"]);
    expect(tagsOf(ME)).toEqual(["Transfer"]);
    expect(world.saveTags([], "see notes.com").ok).toBe(false);
    expect(world.lookAtPerson("nobody")).toBeNull();
  });
});

describe("a long visit", () => {
  it.each(Array.from({ length: 10 }, (_, i) => i))("still finds groups when everyone has one (class %i)", (seed) => {
    const visitor = new Visitor(`busy ${seed}`);
    const { world } = visitor;
    world.saveFreeTimes(["tue-eve", "thu-day"], visitor.now);
    for (const group of visitor.see().openGroups) world.joinOpenGroup(group.id, visitor.now);
    const joined = visitor.see().groups.length;
    for (let i = 0; i < 12; i++) {
      expect(world.tapLost({ text: `question number ${i}` }, visitor.now)).toEqual({ ok: true });
      const group = visitor.joinSuggestedGroup();
      expect(new Set(group.seats.map((seat) => seat.identity.id)).size).toBe(group.seats.length);
    }
    expect(visitor.see().groups).toHaveLength(joined + 12);
    world.sendMessage(null, "is anyone still here?", visitor.now);
    expect(visitor.wait(8).messages.at(-1)!.mine).toBe(false);
  });
});
