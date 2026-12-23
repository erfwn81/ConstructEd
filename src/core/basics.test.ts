import { describe, expect, it } from "vitest";
import { shownCount, tapIsActive, TAP_LASTS_MS } from "./counts.ts";
import { FREE_TIMES, listFreeTimes, sharedFreeTimes } from "./free-times.ts";
import { pickNickname } from "./nicknames.ts";
import { createRandom, shuffle } from "./random.ts";

describe("counts", () => {
  it("are hidden below three", () => {
    expect([0, 1, 2, 3, 6].map(shownCount)).toEqual([null, null, null, 3, 6]);
  });

  it("drop a tap after 24 hours", () => {
    expect(tapIsActive(0, TAP_LASTS_MS - 1)).toBe(true);
    expect(tapIsActive(0, TAP_LASTS_MS)).toBe(false);
  });
});

describe("free times", () => {
  it("cover Monday to Friday, daytime and evening", () => {
    expect(FREE_TIMES).toHaveLength(10);
    expect(FREE_TIMES[0]).toBe("mon-day");
    expect(FREE_TIMES[9]).toBe("fri-eve");
  });

  it("find what everyone shares, in grid order", () => {
    expect(sharedFreeTimes([["fri-day", "mon-eve", "tue-day"], ["mon-eve", "fri-day"]])).toEqual(["mon-eve", "fri-day"]);
    expect(sharedFreeTimes([])).toEqual([]);
  });

  it("read as plain words", () => {
    expect(listFreeTimes(["tue-eve"])).toBe("Tuesday evening");
    expect(listFreeTimes(["mon-day", "tue-eve", "fri-day"])).toBe("Monday daytime, Tuesday evening and Friday daytime");
  });
});

describe("nicknames", () => {
  it("are unique in a class, even a huge one", () => {
    const random = createRandom("names");
    const taken: string[] = [];
    for (let i = 0; i < 1700; i++) taken.push(pickNickname(random, taken));
    expect(new Set(taken.map((name) => name.toLowerCase())).size).toBe(1700);
    expect(taken[0]).toMatch(/^[A-Z][a-z]+ [A-Z][a-z]+$/);
  });

  it("ignore capitals and spaces when checking", () => {
    const free = pickNickname(createRandom(1), []);
    expect(pickNickname(createRandom(1), [` ${free.toUpperCase()} `])).not.toBe(free);
  });
});

describe("seeded random", () => {
  it("repeats for the same seed and differs for another", () => {
    const list = Array.from({ length: 20 }, (_, i) => i);
    expect(shuffle(createRandom("a"), list)).toEqual(shuffle(createRandom("a"), list));
    expect(shuffle(createRandom("a"), list)).not.toEqual(shuffle(createRandom("b"), list));
    expect(shuffle(createRandom("a"), list).sort((x, y) => x - y)).toEqual(list);
  });
});
