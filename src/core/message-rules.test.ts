import { describe, expect, it } from "vitest";
import {
  findNameProblem,
  findTextProblem,
  hasLink,
  LONGEST_MESSAGE,
  MESSAGE_GAP_MS,
  tidyTopic,
  waitBeforeSending,
} from "./message-rules.ts";

const nickname = { longest: LONGEST_MESSAGE, linksAllowed: false };

describe("messages", () => {
  it("lets ordinary messages through", () => {
    for (const text of ["hey", "?", "pH < 7 is acidic, right?", "is it due Monday 10/12?", "class was a mess. anyway", "ok, assess the scunthorpe data"]) {
      expect(findTextProblem(text, nickname), text).toBeNull();
    }
  });

  it("stops empty and very long messages", () => {
    expect(findTextProblem("   \n ", nickname)).toBe("empty");
    expect(findTextProblem("a".repeat(LONGEST_MESSAGE + 1), nickname)).toBe("too-long");
  });

  it("stops links from nicknames", () => {
    for (const text of ["https://x.y", "see www.notes.com", "notes.com/bio", "discord.gg/abc", "bit.ly/3x", "join t.me/bio"]) {
      expect(hasLink(text), text).toBe(true);
      expect(findTextProblem(text, nickname), text).toBe("link");
    }
    expect(findTextProblem("https://x.y", { ...nickname, linksAllowed: true })).toBeNull();
  });

  it("does not mistake a missing space for a link", () => {
    for (const text of ["I passed.so happy", "it was fine.me too", "chapter 3.2", "e.g. this"]) {
      expect(hasLink(text), text).toBe(false);
    }
  });

  it("stops blocked words, also when disguised", () => {
    for (const text of ["this is shit", "SH!T", "shiiiiit", "f u c k this", "go kill yourself", "Bitches"]) {
      expect(findTextProblem(text, nickname), text).toBe("blocked-word");
    }
  });

  it("asks for a pause between messages", () => {
    expect(waitBeforeSending(null, 5000)).toBe(0);
    expect(waitBeforeSending(5000, 5000)).toBe(MESSAGE_GAP_MS);
    expect(waitBeforeSending(5000, 5000 + MESSAGE_GAP_MS)).toBe(0);
  });
});

describe("topics", () => {
  it.each([
    ["I don't get how osmosis works?", "how osmosis works"],
    ["I’m so lost on Krebs cycle", "Krebs cycle"],
    ["im confused about the pump...", "the pump"],
    ["Why does water move", "why does water move"],
    ["  ATP   synthase ", "ATP synthase"],
    ["osmosis", "osmosis"],
    ["I'm lost", "I'm lost"],
  ])("tidies %j into %j", (typed, topic) => {
    expect(tidyTopic(typed)).toBe(topic);
  });
});

describe("real names", () => {
  it("accepts the names people have", () => {
    for (const name of ["Maya Thompson", "Zoë", "José María O’Neill-Díaz", "李小龙", "J. R. Smith"]) {
      expect(findNameProblem(name), name).toBeNull();
    }
  });

  it("refuses what is not a name", () => {
    expect(findNameProblem("")).toBe("empty");
    expect(findNameProblem("007")).toBe("not-a-name");
    expect(findNameProblem("me@school.edu")).toBe("link");
    expect(findNameProblem("a".repeat(60))).toBe("too-long");
  });
});
