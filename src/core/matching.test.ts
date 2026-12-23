import { describe, expect, it } from "vitest";
import { FREE_TIMES, type FreeTime } from "./free-times.ts";
import {
  LARGEST_GROUP,
  matchGroups,
  SMALLEST_GROUP,
  type MatchInput,
  type MatchPerson,
  type MatchResult,
} from "./matching.ts";
import { createRandom, randomInt, shuffle, type Random } from "./random.ts";

const anyTime = [...FREE_TIMES];

function person(id: string, freeTimes: readonly FreeTime[] = anyTime, tags: string[] = []): MatchPerson {
  return { id, freeTimes, tags };
}

function input(parts: Partial<MatchInput>): MatchInput {
  return { seed: 1, people: [], lost: [], helpers: [], firstDay: [], blocks: [], ...parts };
}

function on(topicId: string, ...ids: string[]) {
  return ids.map((personId) => ({ personId, topicId }));
}

/** A made-up class with uneven free times, several topics and a few blocks. */
function madeUpClass(seed: string | number, size: number, options: { helperShare?: number } = {}): MatchInput {
  const random = createRandom(`class ${seed}`);
  const people: MatchPerson[] = [];
  const lost: MatchInput["lost"][number][] = [];
  const helpers: MatchInput["helpers"][number][] = [];
  const firstDay: string[] = [];
  const topicCount = randomInt(random, 1, Math.max(2, Math.round(size / 10)));
  for (let i = 0; i < size; i++) {
    const id = `p${String(i).padStart(3, "0")}`;
    people.push({
      id,
      freeTimes: shuffle(random, FREE_TIMES).slice(0, randomInt(random, 0, 4)),
      tags: shuffle(random, ["biology", "commuter", "transfer", "first year"]).slice(0, randomInt(random, 0, 2)),
    });
    const topicId = `t${randomInt(random, 1, topicCount)}`;
    const roll = random();
    const helperShare = options.helperShare ?? 0.25;
    if (roll < helperShare) helpers.push({ personId: id, topicId });
    else if (roll < 0.75) lost.push({ personId: id, topicId });
    if (random() < 0.15) helpers.push({ personId: id, topicId: `t${randomInt(random, 1, topicCount)}` });
    if (random() < 0.3) firstDay.push(id);
  }
  const blocks = Array.from({ length: Math.round(size / 5) }, () => {
    const [a, b] = shuffle(random, people);
    return [a!.id, b!.id] as const;
  });
  return { seed, people, lost, helpers, firstDay, blocks };
}

/** Every hard rule, checked against the input and not against the function. */
function expectRulesToHold(given: MatchInput, result: MatchResult) {
  const people = new Map(given.people.map((p) => [p.id, p]));
  const seen = new Set<string>();
  for (const group of result.groups) {
    expect(group.memberIds.length).toBeGreaterThanOrEqual(SMALLEST_GROUP);
    expect(group.memberIds.length).toBeLessThanOrEqual(LARGEST_GROUP);

    for (const id of group.memberIds) {
      expect(seen.has(id), `${id} is placed once`).toBe(false);
      seen.add(id);
    }

    expect(group.sharedTimes.length).toBeGreaterThan(0);
    for (const time of group.sharedTimes) {
      for (const id of group.memberIds) expect(people.get(id)!.freeTimes).toContain(time);
    }

    for (const [a, b] of given.blocks) {
      if (a === b) continue;
      expect(group.memberIds.includes(a) && group.memberIds.includes(b), `${a} and ${b} are apart`).toBe(false);
    }

    if (group.topicId === null) {
      expect(group.helperIds).toEqual([]);
      for (const id of group.memberIds) expect(given.firstDay).toContain(id);
    } else {
      const lost = given.lost.filter((t) => t.topicId === group.topicId).map((t) => t.personId);
      const helpers = given.helpers.filter((t) => t.topicId === group.topicId).map((t) => t.personId);
      const lostMembers = group.memberIds.filter((id) => lost.includes(id));
      expect(lostMembers.length).toBeGreaterThan(0);
      expect(group.helperIds).toEqual(group.memberIds.filter((id) => !lost.includes(id)));
      for (const id of group.helperIds) expect(helpers).toContain(id);
    }
  }
  for (const id of result.waiting) expect(seen.has(id)).toBe(false);
}

/** [lost students with a helper, lost students placed, first-day students placed] */
function goals(given: MatchInput, result: MatchResult): number[] {
  let withHelper = 0;
  let placed = 0;
  let firstDay = 0;
  for (const group of result.groups) {
    if (group.topicId === null) firstDay += group.memberIds.length;
    else {
      const lost = group.memberIds.length - group.helperIds.length;
      placed += lost;
      if (group.helperIds.length > 0) withHelper += lost;
    }
  }
  return [withHelper, placed, firstDay];
}

/** Tries every possible set of groups. Only for very small classes. */
function bestPossible(given: MatchInput): number[] {
  const people = given.people;
  const isBlocked = (a: string, b: string) =>
    given.blocks.some(([x, y]) => (x === a && y === b) || (x === b && y === a));
  const topics = [...new Set(given.lost.map((t) => t.topicId))];
  const has = (taps: MatchInput["lost"], id: string, topic: string) =>
    taps.some((t) => t.personId === id && t.topicId === topic);

  /** Every way this set of people could be one group, as goal scores. */
  const waysToBeAGroup = (members: MatchPerson[]): number[][] => {
    if (!FREE_TIMES.some((time) => members.every((m) => m.freeTimes.includes(time)))) return [];
    for (const a of members) for (const b of members) if (a !== b && isBlocked(a.id, b.id)) return [];
    const ways: number[][] = [];
    for (const topic of topics) {
      const lost = members.filter((m) => has(given.lost, m.id, topic));
      const others = members.filter((m) => !lost.includes(m));
      if (lost.length === 0 || !others.every((m) => has(given.helpers, m.id, topic))) continue;
      ways.push([others.length > 0 ? lost.length : 0, lost.length, 0]);
    }
    if (members.every((m) => given.firstDay.includes(m.id))) ways.push([0, 0, members.length]);
    return ways;
  };

  const better = (a: number[], b: number[]) => {
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i]! > b[i]!;
    return false;
  };
  const search = (left: readonly MatchPerson[]): number[] => {
    const [first, ...rest] = left;
    if (!first) return [0, 0, 0];
    let best = search(rest);
    const tryGroup = (others: MatchPerson[]) => {
      const ways = waysToBeAGroup([first, ...others]);
      if (ways.length === 0) return;
      const remaining = search(rest.filter((p) => !others.includes(p)));
      for (const way of ways) {
        const total = way.map((n, i) => n + remaining[i]!);
        if (better(total, best)) best = total;
      }
    };
    for (let i = 0; i < rest.length; i++) {
      for (let j = i + 1; j < rest.length; j++) {
        tryGroup([rest[i]!, rest[j]!]);
        for (let k = j + 1; k < rest.length; k++) tryGroup([rest[i]!, rest[j]!, rest[k]!]);
      }
    }
    return best;
  };
  return search(people);
}

function reorder(random: Random, given: MatchInput): MatchInput {
  return {
    ...given,
    people: shuffle(random, given.people),
    lost: shuffle(random, given.lost),
    helpers: shuffle(random, given.helpers),
    firstDay: shuffle(random, given.firstDay),
    blocks: shuffle(random, given.blocks).map(([a, b]): [string, string] => (random() < 0.5 ? [a, b] : [b, a])),
  };
}

describe("group size", () => {
  it("puts three lost students and one helper together", () => {
    const result = matchGroups(
      input({
        people: ["a", "b", "c", "h"].map((id) => person(id)),
        lost: on("osmosis", "a", "b", "c"),
        helpers: on("osmosis", "h"),
      }),
    );
    expect(result.groups).toEqual([
      { topicId: "osmosis", memberIds: ["a", "b", "c", "h"], helperIds: ["h"], sharedTimes: anyTime },
    ]);
    expect(result.waiting).toEqual([]);
  });

  it("never makes a pair", () => {
    const result = matchGroups(
      input({
        people: ["a", "h"].map((id) => person(id)),
        lost: on("osmosis", "a"),
        helpers: on("osmosis", "h"),
      }),
    );
    expect(result.groups).toEqual([]);
    expect(result.waiting).toEqual(["a"]);
  });

  it.each([
    [3, [3]],
    [4, [4]],
    [5, [4]],
    [6, [3, 3]],
    [7, [3, 4]],
    [8, [4, 4]],
    [9, [3, 3, 3]],
    [10, [3, 3, 4]],
    [11, [3, 4, 4]],
  ])("splits %i first-day students into %j", (count, sizes) => {
    const ids = Array.from({ length: count }, (_, i) => `p${i + 10}`);
    const result = matchGroups(input({ people: ids.map((id) => person(id)), firstDay: ids }));
    expect(result.groups.map((g) => g.memberIds.length).sort()).toEqual(sizes);
    expect(result.waiting.length).toBe(count - sizes.reduce((a, b) => a + b, 0));
  });
});

describe("shared time", () => {
  it("leaves people apart when they are never free together", () => {
    const result = matchGroups(
      input({
        people: [person("a", ["mon-day"]), person("b", ["tue-day"]), person("h", ["wed-day"])],
        lost: on("osmosis", "a", "b"),
        helpers: on("osmosis", "h"),
      }),
    );
    expect(result.groups).toEqual([]);
  });

  it("needs one time that suits all of them, not a time for each pair", () => {
    const result = matchGroups(
      input({
        people: [
          person("a", ["mon-day", "tue-day"]),
          person("b", ["tue-day", "wed-day"]),
          person("h", ["wed-day", "mon-day"]),
        ],
        lost: on("osmosis", "a", "b"),
        helpers: on("osmosis", "h"),
      }),
    );
    expect(result.groups).toEqual([]);
  });

  it("reports the times they share", () => {
    const result = matchGroups(
      input({
        people: [
          person("a", ["mon-day", "tue-eve", "fri-day"]),
          person("b", ["tue-eve", "fri-day"]),
          person("h", ["fri-day", "tue-eve", "wed-day"]),
        ],
        lost: on("osmosis", "a", "b"),
        helpers: on("osmosis", "h"),
      }),
    );
    expect(result.groups[0]?.sharedTimes).toEqual(["tue-eve", "fri-day"]);
  });

  it("never places someone who marked no free time", () => {
    const result = matchGroups(
      input({
        people: [person("a", []), person("b"), person("c"), person("h")],
        lost: on("osmosis", "a", "b", "c"),
        helpers: on("osmosis", "h"),
      }),
    );
    expect(result.groups[0]?.memberIds).toEqual(["b", "c", "h"]);
    expect(result.waiting).toEqual(["a"]);
  });
});

describe("helpers", () => {
  it("spreads helpers out so more lost students get one", () => {
    const result = matchGroups(
      input({
        people: ["a", "b", "c", "d", "e", "f", "h1", "h2"].map((id) => person(id)),
        lost: on("osmosis", "a", "b", "c", "d", "e", "f"),
        helpers: on("osmosis", "h1", "h2"),
      }),
    );
    expect(result.groups).toHaveLength(2);
    for (const group of result.groups) expect(group.helperIds).toHaveLength(1);
    expect(result.waiting).toEqual([]);
  });

  it("gives the scarce helper to the students who have no other option", () => {
    // h1 is the only one who can meet a and b. h2 can only meet c and d.
    const result = matchGroups(
      input({
        people: [
          person("a", ["mon-day"]),
          person("b", ["mon-day"]),
          person("c", ["mon-day", "tue-day"]),
          person("d", ["mon-day", "tue-day"]),
          person("h1", ["mon-day", "tue-day"]),
          person("h2", ["tue-day"]),
        ],
        lost: on("osmosis", "a", "b", "c", "d"),
        helpers: on("osmosis", "h1", "h2"),
      }),
    );
    expect(result.groups.map((g) => g.memberIds)).toEqual([
      ["a", "b", "h1"],
      ["c", "d", "h2"],
    ]);
  });

  it("puts one lost student with two helpers when that is all there is", () => {
    const result = matchGroups(
      input({
        people: ["a", "h1", "h2"].map((id) => person(id)),
        lost: on("osmosis", "a"),
        helpers: on("osmosis", "h1", "h2"),
      }),
    );
    expect(result.groups[0]?.helperIds).toEqual(["h1", "h2"]);
  });

  it("does not use a helper on a topic they did not pick", () => {
    const result = matchGroups(
      input({
        people: ["a", "b", "h"].map((id) => person(id)),
        lost: on("osmosis", "a", "b"),
        helpers: on("mitosis", "h"),
      }),
    );
    expect(result.groups).toEqual([]);
  });

  it("treats someone who is both lost and a helper on one topic as lost", () => {
    const result = matchGroups(
      input({
        people: ["a", "b", "c"].map((id) => person(id)),
        lost: on("osmosis", "a", "b", "c"),
        helpers: on("osmosis", "c"),
      }),
    );
    expect(result.groups[0]?.helperIds).toEqual([]);
  });

  it("makes no group out of helpers alone", () => {
    const result = matchGroups(
      input({ people: ["x", "y", "z"].map((id) => person(id)), helpers: on("osmosis", "x", "y", "z") }),
    );
    expect(result).toEqual({ groups: [], waiting: [] });
  });
});

describe("no helpers", () => {
  const lostOnly = input({
    people: ["a", "b", "c", "d"].map((id) => person(id)),
    lost: on("osmosis", "a", "b", "c", "d"),
  });

  it("still forms the group, and says that nobody in it gets the topic", () => {
    const [group] = matchGroups(lostOnly).groups;
    expect(group?.memberIds).toEqual(["a", "b", "c", "d"]);
    expect(group?.helperIds).toEqual([]);
  });

  it("holds out for a helper on topics that are asked to wait", () => {
    const result = matchGroups({ ...lostOnly, waitForHelper: ["osmosis"] });
    expect(result.groups).toEqual([]);
    expect(result.waiting).toEqual(["a", "b", "c", "d"]);
  });
});

describe("placing people once", () => {
  it("uses someone with several taps in one group only", () => {
    const given = input({
      people: ["a", "b", "c", "d", "e", "x"].map((id) => person(id)),
      lost: [...on("osmosis", "a", "b"), ...on("mitosis", "c", "d", "x")],
      helpers: [...on("osmosis", "x"), ...on("mitosis", "e")],
      firstDay: ["x", "a", "c"],
    });
    const result = matchGroups(given);
    expectRulesToHold(given, result);
    expect(goals(given, result)).toEqual(bestPossible(given));
  });

  it("ignores repeated rows", () => {
    const given = input({
      people: [person("a"), person("a"), person("b"), person("c")],
      lost: on("osmosis", "a", "a", "b", "c", "c"),
      firstDay: ["a", "a"],
    });
    expect(matchGroups(given).groups[0]?.memberIds).toEqual(["a", "b", "c"]);
  });

  it("ignores taps from people who are not in the class", () => {
    const given = input({ people: [person("a"), person("b")], lost: on("osmosis", "a", "b", "ghost") });
    expect(matchGroups(given)).toEqual({ groups: [], waiting: ["a", "b"] });
  });
});

describe("blocks", () => {
  it.each([[["a", "h"] as const], [["h", "a"] as const]])("keeps %j apart, whoever blocked whom", (pair) => {
    const given = input({
      people: ["a", "b", "c", "h"].map((id) => person(id)),
      lost: on("osmosis", "a", "b", "c"),
      helpers: on("osmosis", "h"),
      blocks: [pair],
    });
    const result = matchGroups(given);
    expectRulesToHold(given, result);
    expect(result.groups[0]?.memberIds).toEqual(["b", "c", "h"]);
    expect(result.waiting).toEqual(["a"]);
  });

  it("does not let a blocked person take the fourth seat", () => {
    const given = input({
      people: ["a", "b", "c", "d"].map((id) => person(id)),
      firstDay: ["a", "b", "c", "d"],
      blocks: [["a", "d"]],
    });
    const result = matchGroups(given);
    expectRulesToHold(given, result);
    expect(result.groups[0]?.memberIds).toHaveLength(3);
  });
});

describe("first-day groups", () => {
  it("match on free time first, then on shared tags", () => {
    const given = input({
      people: [
        person("a", ["mon-day"], ["commuter"]),
        person("b", ["mon-day"], ["transfer"]),
        person("c", ["mon-day"], ["commuter"]),
        person("d", ["mon-day"], ["transfer"]),
        person("e", ["mon-day"], ["commuter"]),
        person("f", ["mon-day"], ["transfer"]),
        person("g", ["tue-day"], ["transfer"]),
      ],
      firstDay: ["a", "b", "c", "d", "e", "f", "g"],
    });
    const result = matchGroups(given);
    expect(result.groups.map((g) => g.memberIds)).toEqual([
      ["a", "c", "e"],
      ["b", "d", "f"],
    ]);
    expect(result.waiting).toEqual(["g"]);
  });

  it("come after topic groups", () => {
    const result = matchGroups(
      input({
        people: ["a", "b", "h", "x"].map((id) => person(id)),
        lost: on("osmosis", "a", "b"),
        helpers: on("osmosis", "h"),
        firstDay: ["a", "b", "x"],
      }),
    );
    expect(result.groups.map((g) => g.topicId)).toEqual(["osmosis"]);
  });
});

describe("groups that were turned down", () => {
  it("are not suggested again to the same people", () => {
    const given = input({
      people: ["a", "b", "c", "h"].map((id) => person(id)),
      lost: on("osmosis", "a", "b", "c"),
      helpers: on("osmosis", "h"),
      turnedDown: [["h", "c", "b", "a"]],
    });
    const result = matchGroups(given);
    expectRulesToHold(given, result);
    expect(result.groups[0]?.memberIds).toHaveLength(3);
    expect(result.groups[0]?.helperIds).toEqual(["h"]);
  });
});

describe("small classes", () => {
  it("handles nobody at all", () => {
    expect(matchGroups(input({}))).toEqual({ groups: [], waiting: [] });
  });

  it("does as well as a search of every possibility", () => {
    for (let seed = 0; seed < 150; seed++) {
      const given = madeUpClass(`small ${seed}`, 5 + (seed % 5));
      const result = matchGroups(given);
      expectRulesToHold(given, result);
      expect(goals(given, result), `class ${seed}`).toEqual(bestPossible(given));
    }
  });
});

describe("any class", () => {
  it("keeps every rule in classes of 3 to 150", () => {
    for (const size of [3, 8, 15, 30, 60, 150]) {
      for (let seed = 0; seed < 6; seed++) {
        const given = madeUpClass(`${size} ${seed}`, size, { helperShare: 0.1 * (seed % 4) });
        expectRulesToHold(given, matchGroups(given));
      }
    }
  });

  it("gives the same answer for the same seed, whatever order the rows come in", () => {
    const random = createRandom("reorder");
    for (let seed = 0; seed < 8; seed++) {
      const given = madeUpClass(`same ${seed}`, 40);
      const result = matchGroups(given);
      expect(matchGroups(given)).toEqual(result);
      expect(matchGroups(reorder(random, given))).toEqual(result);
    }
  });

  it("does not change its input", () => {
    const given = madeUpClass("frozen", 30);
    const before = structuredClone(given);
    matchGroups(given);
    expect(given).toEqual(before);
  });

  it("is quick enough to run on every tap in a class of 150", () => {
    const given = madeUpClass("speed", 150);
    const start = performance.now();
    matchGroups(given);
    expect(performance.now() - start).toBeLessThan(1500);
  });
});
