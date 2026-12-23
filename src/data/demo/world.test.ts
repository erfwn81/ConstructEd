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
  return state.people.filter((person, i) => i !== ME && !person.writesAsRealName).map((person) => person.realName);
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
    expect(world.sendGroupMessage(id, "why does the water move at all?", visitor.now)).toEqual({ ok: true });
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
    expect(world.sendMessage("hello", visitor.now).ok).toBe(true);
    expect(world.sendMessage("hello again", visitor.now).ok).toBe(false);
    visitor.wait(4);
    expect(world.sendMessage("see notes.com", visitor.now).ok).toBe(false);
    expect(world.sendMessage("  ", visitor.now).ok).toBe(false);
    expect(world.sendMessage("does anyone get osmosis?", visitor.now).ok).toBe(true);
    const mine = visitor.wait(8).messages.filter((message) => message.mine);
    expect(mine.map((message) => message.text)).toEqual(["hello", "does anyone get osmosis?"]);
  });

  it("answers in class chat", () => {
    const visitor = new Visitor();
    const before = visitor.see().messages.length;
    visitor.world.sendMessage("I'm so lost on osmosis", visitor.now);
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
    visitor.world.sendMessage("hello", visitor.now);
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
    expect(world.sendGroupMessage(first.id, "still here?", visitor.now).ok).toBe(false);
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
