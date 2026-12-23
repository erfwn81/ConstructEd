/**
 * Turns taps into small groups. One pure function: no clock, no network, no
 * Math.random. The same input and seed always give the same groups, whatever
 * order the rows arrive in, so the demo, the real server, the tests and the
 * simulation all run exactly this code.
 *
 * Hard rules, never broken:
 *  - a group has three or four people
 *  - everyone in it shares at least one free time
 *  - nobody is placed twice
 *  - nobody is placed with someone either of them blocked
 *  - everyone in a topic group is lost on that topic or gets it
 *
 * Goals, in this order: place lost students with someone who gets the topic,
 * place lost students at all, place first-day students, put shared tags
 * together, and leave spare helpers free for the next group.
 *
 * How: build a full answer greedily, hardest-to-place people first. Then, many
 * times over, break up a few groups at random, rebuild, and keep the result if
 * it is at least as good. Choosing the best groups exactly takes exponential
 * time. This gets the same score on every small class that the tests compare
 * against a brute-force search.
 */
import { FREE_TIMES, type FreeTime } from "./free-times.ts";
import { createRandom, shuffle, type Random } from "./random.ts";

export const SMALLEST_GROUP = 3;
export const LARGEST_GROUP = 4;

export interface MatchPerson {
  id: string;
  freeTimes: readonly FreeTime[];
  tags?: readonly string[];
}

export interface TopicTap {
  personId: string;
  topicId: string;
}

export interface MatchInput {
  seed: string | number;
  people: readonly MatchPerson[];
  /** "I'm lost" taps. */
  lost: readonly TopicTap[];
  /** "I get this" taps. */
  helpers: readonly TopicTap[];
  /** "I don't know anyone here" taps. */
  firstDay: readonly string[];
  /** Pairs who may not meet. Order does not matter: a block works both ways. */
  blocks: readonly (readonly [string, string])[];
  /** Exact sets of people who already turned a group down. */
  turnedDown?: readonly (readonly string[])[];
  /** Topics that should hold out for a helper instead of starting without one. */
  waitForHelper?: readonly string[];
}

export interface MatchedGroup {
  /** null for a first-day group. */
  topicId: string | null;
  memberIds: string[];
  /** The members who get the topic. Empty when nobody could help. */
  helperIds: string[];
  /** Never empty. */
  sharedTimes: FreeTime[];
}

export interface MatchResult {
  groups: MatchedGroup[];
  /** People who asked for a group and have to wait for more classmates. */
  waiting: string[];
}

/** How many times to break up and rebuild. More finds little beyond this. */
const REBUILDS = 150;
const FIRST_DAY = -1;

interface Draft {
  /** Index into topics, or FIRST_DAY. */
  topic: number;
  members: number[];
  helpers: number;
  /** Free times everyone shares, one bit per cell of the grid. */
  times: number;
}

interface Answer {
  groups: Draft[];
  score: number[];
}

export function matchGroups(input: MatchInput): MatchResult {
  const pool = readPool(input);
  const random = createRandom(input.seed);

  let best = build(pool, [], random);
  for (let round = 0; round < REBUILDS && !isPerfect(pool, best); round++) {
    const kept = best.groups.filter(() => random() > 0.35);
    const next = build(pool, kept, random);
    if (compareScores(next.score, best.score) >= 0) best = next;
  }
  return describe(pool, best);
}

// ---------------------------------------------------------------------------
// Reading the input into small integers, sorted so that row order is irrelevant

interface Pool {
  ids: string[];
  topics: string[];
  times: number[];
  tags: ReadonlySet<string>[];
  /** For each topic, the people lost on it and the people who get it. */
  lostOn: number[][];
  helpOn: number[][];
  firstDay: number[];
  askedForGroup: number[];
  canMeet(a: number, b: number): boolean;
  wasTurnedDown(members: readonly number[]): boolean;
  mayStartWithoutHelper(topic: number): boolean;
}

function readPool(input: MatchInput): Pool {
  const byId = new Map(input.people.map((person) => [person.id, person]));
  const ids = [...byId.keys()].sort();
  const indexOf = new Map(ids.map((id, index) => [id, index]));

  const times = ids.map((id) => toBits(byId.get(id)?.freeTimes ?? []));
  const tags = ids.map((id) => new Set(byId.get(id)?.tags ?? []));

  const topics = [...new Set([...input.lost, ...input.helpers].map((tap) => tap.topicId))].sort();
  const topicIndex = new Map(topics.map((id, index) => [id, index]));

  const collect = (taps: readonly TopicTap[]): Set<number>[] => {
    const people = topics.map(() => new Set<number>());
    for (const tap of taps) {
      const person = indexOf.get(tap.personId);
      const topic = topicIndex.get(tap.topicId);
      if (person !== undefined && topic !== undefined) people[topic]?.add(person);
    }
    return people;
  };
  const lost = collect(input.lost);
  // Someone who says both "I'm lost" and "I get this" about one topic needs help.
  const helpers = collect(input.helpers).map(
    (people, topic) => new Set([...people].filter((person) => !lost[topic]?.has(person))),
  );

  const firstDay = new Set<number>();
  for (const id of input.firstDay) {
    const person = indexOf.get(id);
    if (person !== undefined) firstDay.add(person);
  }

  const size = ids.length;
  const blocked = new Uint8Array(size * size);
  for (const [a, b] of input.blocks) {
    const i = indexOf.get(a);
    const j = indexOf.get(b);
    if (i === undefined || j === undefined) continue;
    blocked[i * size + j] = 1;
    blocked[j * size + i] = 1;
  }

  const turnedDown = new Set((input.turnedDown ?? []).map((set) => [...set].sort().join("\n")));
  const waitForHelper = new Set(input.waitForHelper ?? []);
  const ascending = (people: Set<number>) => [...people].sort((a, b) => a - b);

  return {
    ids,
    topics,
    times,
    tags,
    lostOn: lost.map(ascending),
    helpOn: helpers.map(ascending),
    firstDay: ascending(firstDay),
    askedForGroup: ascending(new Set([...lost.flatMap((people) => [...people]), ...firstDay])),
    canMeet: (a, b) =>
      a !== b && blocked[a * size + b] === 0 && ((times[a] ?? 0) & (times[b] ?? 0)) !== 0,
    wasTurnedDown: (members) =>
      turnedDown.size > 0 &&
      turnedDown.has(
        members
          .map((member) => ids[member])
          .sort()
          .join("\n"),
      ),
    mayStartWithoutHelper: (topic) => !waitForHelper.has(topics[topic] ?? ""),
  };
}

function toBits(times: readonly FreeTime[]): number {
  let bits = 0;
  for (const time of times) {
    const index = FREE_TIMES.indexOf(time);
    if (index >= 0) bits |= 1 << index;
  }
  return bits;
}

function countBits(bits: number): number {
  let count = 0;
  for (let rest = bits; rest !== 0; rest &= rest - 1) count++;
  return count;
}

// ---------------------------------------------------------------------------
// Building one answer

function build(pool: Pool, kept: readonly Draft[], random: Random): Answer {
  // "Hardest first" is a good rule but sometimes the wrong one, so half of the
  // rebuilds add enough noise to ignore it.
  const noise = random() < 0.5 ? 2 : 2 + pool.ids.length;
  const groups = kept.map((group) => ({ ...group, members: [...group.members] }));
  const placed = new Set(groups.flatMap((group) => group.members));
  const free = (people: readonly number[]) => people.filter((person) => !placed.has(person));

  const add = (topic: number, members: number[], helpers: number) => {
    const times = sharedBits(pool, members);
    groups.push({ topic, members, helpers, times });
    for (const member of members) placed.add(member);
  };

  // 1. One helper with two lost students. Taking the smallest group that works
  //    spreads the helpers as far as they go. Step 2 fills the fourth seats.
  const helperTaps = pool.helpOn.flatMap((people, topic) =>
    people.map((person) => ({ person, topic })),
  );
  const lostWithinReach = ({ person, topic }: { person: number; topic: number }) =>
    countWhere(free(pool.lostOn[topic] ?? []), (other) => pool.canMeet(person, other));
  for (const { person: helper, topic } of hardestFirst(helperTaps, random, noise, lostWithinReach)) {
    if (placed.has(helper)) continue;
    const helpers = free(pool.helpOn[topic] ?? []);
    const pair = findPair(pool, helper, free(pool.lostOn[topic] ?? []), random, noise, (lost) =>
      countWhere(helpers, (other) => pool.canMeet(lost, other)),
    );
    if (pair) add(topic, [helper, ...pair], 1);
  }
  fillFourthSeats(pool, groups, placed, random);

  // 2. Lost students still waiting where helpers are plentiful: two helpers each.
  forEachTopic(pool, random, (topic) => {
    for (const lost of shuffle(random, free(pool.lostOn[topic] ?? []))) {
      if (placed.has(lost)) continue;
      const pair = findPair(pool, lost, free(pool.helpOn[topic] ?? []), random, noise, () => 0);
      if (pair) add(topic, [lost, ...pair], 2);
    }
  });

  // 3. Nobody left who gets it: still form the group.
  forEachTopic(pool, random, (topic) => {
    if (!pool.mayStartWithoutHelper(topic)) return;
    const people = free(pool.lostOn[topic] ?? []);
    makeGroupsOfThree(pool, people, placed, random, noise, () => 0, (members) => add(topic, members, 0));
  });

  // 4. First-day groups, from whoever is not already in a topic group.
  makeGroupsOfThree(
    pool,
    free(pool.firstDay),
    placed,
    random,
    noise,
    (a, b) => sharedTagCount(pool, a, b),
    (members) => add(FIRST_DAY, members, 0),
  );
  fillFourthSeats(pool, groups, placed, random);

  return { groups, score: scoreOf(pool, groups) };
}

function makeGroupsOfThree(
  pool: Pool,
  people: readonly number[],
  placed: ReadonlySet<number>,
  random: Random,
  noise: number,
  liking: (a: number, b: number) => number,
  add: (members: number[]) => void,
): void {
  const reach = (person: number) => countWhere(people, (other) => pool.canMeet(person, other));
  for (const person of hardestFirst(people, random, noise, reach)) {
    if (placed.has(person)) continue;
    const others = people.filter((other) => other !== person && !placed.has(other));
    const pair = findPair(pool, person, others, random, noise, reach, liking);
    if (pair) add([person, ...pair]);
  }
}

/** The best two people to join `anchor`, all three sharing a free time. */
function findPair(
  pool: Pool,
  anchor: number,
  people: readonly number[],
  random: Random,
  noise: number,
  reach: (person: number) => number,
  liking: (a: number, b: number) => number = () => 0,
): [number, number] | null {
  const near = people
    .filter((person) => pool.canMeet(anchor, person))
    .map((person) => ({ person, reach: reach(person) }));

  let best: [number, number] | null = null;
  let bestCost = Infinity;
  for (let i = 0; i < near.length; i++) {
    for (let j = i + 1; j < near.length; j++) {
      const a = near[i]!;
      const b = near[j]!;
      if (!pool.canMeet(a.person, b.person)) continue;
      const times = sharedBits(pool, [anchor, a.person, b.person]);
      if (times === 0) continue;
      const tags = liking(anchor, a.person) + liking(anchor, b.person) + liking(a.person, b.person);
      // People with few options first, then shared tags, then room to spare in
      // the calendar. The random part lets later rebuilds try other pairs.
      const cost = a.reach + b.reach - 1.5 * tags - 0.25 * countBits(times) + noise * random();
      if (cost >= bestCost || pool.wasTurnedDown([anchor, a.person, b.person])) continue;
      best = [a.person, b.person];
      bestCost = cost;
    }
  }
  return best;
}

/**
 * Gives as many waiting people as possible the fourth seat in a group of three.
 * This is bipartite matching, so each person may bump another one along to a
 * different group (Kuhn's algorithm). It is exact for the groups as they stand.
 */
function fillFourthSeats(pool: Pool, groups: Draft[], placed: Set<number>, random: Random): void {
  const open = groups.filter((group) => group.members.length === SMALLEST_GROUP);
  if (open.length === 0) return;

  const canSit = (person: number, group: Draft) =>
    ((pool.times[person] ?? 0) & group.times) !== 0 &&
    group.members.every((member) => pool.canMeet(person, member)) &&
    !pool.wasTurnedDown([...group.members, person]);

  const waiting = new Set(pool.askedForGroup.filter((person) => !placed.has(person)));
  const options = new Map<number, Draft[]>();
  for (const person of waiting) {
    const seats = open.filter((group) => {
      const belongs =
        group.topic === FIRST_DAY
          ? pool.firstDay.includes(person)
          : (pool.lostOn[group.topic] ?? []).includes(person);
      return belongs && canSit(person, group);
    });
    const liking = (group: Draft) =>
      group.topic === FIRST_DAY
        ? group.members.reduce((sum, member) => sum + sharedTagCount(pool, person, member), 0)
        : group.helpers;
    options.set(
      person,
      shuffle(random, seats).sort((a, b) => liking(b) - liking(a)),
    );
  }

  const seated = new Map<Draft, number>();
  const seat = (person: number, tried: Set<Draft>): boolean => {
    for (const group of options.get(person) ?? []) {
      if (tried.has(group)) continue;
      tried.add(group);
      const current = seated.get(group);
      if (current === undefined || seat(current, tried)) {
        seated.set(group, person);
        return true;
      }
    }
    return false;
  };
  for (const person of shuffle(random, [...waiting])) seat(person, new Set());

  for (const [group, person] of seated) {
    group.members.push(person);
    group.times &= pool.times[person] ?? 0;
    placed.add(person);
  }
}

// ---------------------------------------------------------------------------
// Comparing answers

function scoreOf(pool: Pool, groups: readonly Draft[]): number[] {
  let lostWithHelper = 0;
  let lostPlaced = 0;
  let firstDayPlaced = 0;
  let tags = 0;
  let helpersUsed = 0;
  let spareTimes = 0;
  for (const group of groups) {
    spareTimes += countBits(group.times);
    if (group.topic === FIRST_DAY) {
      firstDayPlaced += group.members.length;
      group.members.forEach((a, i) => {
        for (const b of group.members.slice(i + 1)) tags += sharedTagCount(pool, a, b);
      });
      continue;
    }
    const lost = group.members.length - group.helpers;
    lostPlaced += lost;
    if (group.helpers > 0) lostWithHelper += lost;
    helpersUsed += group.helpers;
  }
  return [lostWithHelper, lostPlaced, firstDayPlaced, tags, -helpersUsed, spareTimes];
}

function compareScores(a: readonly number[], b: readonly number[]): number {
  for (let i = 0; i < a.length; i++) {
    const difference = (a[i] ?? 0) - (b[i] ?? 0);
    if (difference !== 0) return difference;
  }
  return 0;
}

/** Everyone who asked is placed, and nobody lost is without a helper. */
function isPerfect(pool: Pool, answer: Answer): boolean {
  const [lostWithHelper = 0, lostPlaced = 0, firstDayPlaced = 0] = answer.score;
  return (
    firstDayPlaced === 0 &&
    lostWithHelper === lostPlaced &&
    lostPlaced === pool.askedForGroup.length
  );
}

// ---------------------------------------------------------------------------
// Small helpers

function describe(pool: Pool, answer: Answer): MatchResult {
  const placed = new Set(answer.groups.flatMap((group) => group.members));
  const groups = answer.groups.map((group): MatchedGroup => {
    const members = [...group.members].sort((a, b) => a - b);
    const lost = pool.lostOn[group.topic] ?? [];
    return {
      topicId: group.topic === FIRST_DAY ? null : (pool.topics[group.topic] ?? null),
      memberIds: members.map((member) => pool.ids[member]!),
      helperIds:
        group.topic === FIRST_DAY
          ? []
          : members.filter((member) => !lost.includes(member)).map((member) => pool.ids[member]!),
      sharedTimes: FREE_TIMES.filter((_, index) => group.times & (1 << index)),
    };
  });
  // Plain comparison, not localeCompare, so every runtime agrees on the order.
  groups.sort((a, b) => (sortKey(a) < sortKey(b) ? -1 : 1));
  return {
    groups,
    waiting: pool.askedForGroup.filter((person) => !placed.has(person)).map((person) => pool.ids[person]!),
  };
}

/** Topic groups by topic, then first-day groups. */
function sortKey(group: MatchedGroup): string {
  return `${group.topicId === null ? "1" : `0${group.topicId}`}\n${group.memberIds.join("\n")}`;
}

function sharedBits(pool: Pool, members: readonly number[]): number {
  return members.reduce((bits, member) => bits & (pool.times[member] ?? 0), ~0);
}

function sharedTagCount(pool: Pool, a: number, b: number): number {
  let count = 0;
  for (const tag of pool.tags[a] ?? []) if (pool.tags[b]?.has(tag)) count++;
  return count;
}

function countWhere<T>(items: readonly T[], test: (item: T) => boolean): number {
  let count = 0;
  for (const item of items) if (test(item)) count++;
  return count;
}

/** Fewest options first, with enough chance in it that rebuilds differ. */
function hardestFirst<T>(
  items: readonly T[],
  random: Random,
  noise: number,
  options: (item: T) => number,
): T[] {
  return items
    .map((item) => ({ item, order: options(item) + noise * random() }))
    .sort((a, b) => a.order - b.order)
    .map(({ item }) => item);
}

function forEachTopic(pool: Pool, random: Random, visit: (topic: number) => void): void {
  for (const topic of shuffle(random, [...pool.topics.keys()])) visit(topic);
}
