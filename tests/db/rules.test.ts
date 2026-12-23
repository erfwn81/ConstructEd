import { beforeAll, describe, expect, it } from "vitest";
import { FREE_TIMES, type FreeTime } from "../../src/core/free-times.ts";
import { suggestMeeting, wallClock } from "../../src/core/meeting.ts";
import { findNameProblem, findTextProblem, TEXT_PROBLEM_WORDS } from "../../src/core/message-rules.ts";
import { FIRST_WORDS, SECOND_WORDS } from "../../src/core/nicknames.ts";
import { createRandom, pickOne, randomInt, shuffle } from "../../src/core/random.ts";
import { TestDatabase } from "./database.ts";

/** The database and src/core each know a few rules. These tests keep them the same. */

let db: TestDatabase;
beforeAll(async () => {
  db = await TestDatabase.start();
});

const ask = async <T>(expression: string, ...values: unknown[]): Promise<T> =>
  (await db.rows<{ answer: T }>(`select ${expression} as answer`, values))[0]!.answer;
const problemWith = (expression: string, ...values: unknown[]) =>
  ask(expression, ...values).then(
    () => null,
    (error: Error) => error.message,
  );

const FINE = [
  "Is the quiz on Friday?",
  "ok.so what about the lab",
  "It is $100 for the book!!!",
  "I got 7 out of 10, class assignment 4 was harsh",
  "Scunthorpe, spicy, Dickens and the Niger river",
  "¿Alguien entiende la ósmosis?",
  "我不懂渗透",
  "🙂",
  "a b c d are the options",
  "that is so in/out",
  "we meet at 3.30pm by the library. bring notes",
];
const LINKS = ["see https://x.example", "www.notes.xyz is good", "try notes.com", "bit.ly/abc", "youtu.be/xyz", "a.co/1"];
const BLOCKED = [
  "this is shit", "what the FUCK", "sh!t", "f u c k this", "shiiiiit", "fúck", "go die", "just kill yourself ok",
  "you are an a$$hole", "b1tch", "f\u200buck",
];

describe("the text rules", () => {
  it.each([...FINE, ...LINKS, ...BLOCKED, "", "   ", "\u200b", "x".repeat(501)])("agree on %j", async (text) => {
    for (const linksAllowed of [true, false]) {
      const problem = findTextProblem(text, { longest: 500, linksAllowed });
      expect(await problemWith("rowmate.check_text($1, 500, $2)", text, linksAllowed)).toBe(
        problem && TEXT_PROBLEM_WORDS[problem],
      );
    }
  });

  it("block more on the server than the demo's short list", async () => {
    // rot13, as in the migration.
    for (const word of ["snttbg", "ergneqf", "avttre"]) {
      const plain = word.replace(/[a-z]/g, (c) => String.fromCharCode(((c.charCodeAt(0) - 84) % 26) + 97));
      expect(await ask("rowmate.has_blocked_word($1)", `you ${plain}`)).toBe(true);
    }
    expect(await ask("rowmate.has_blocked_word($1)", "nobody would miss you")).toBe(true);
  });
});

describe("the name rules", () => {
  it.each([
    "Ann Lee", "O'Brien", "José María", "Zoë-Mae", "D’Angelo Jr.", "Nguyễn Văn An", "अमित", "李小龙", "محمد",
    "", "Ann 2", "a@b", "Ann <3", "🙂", "www.x.com", "-Ann", "Ann_Lee", "x".repeat(41), "Shit Head",
  ])("agree on %j", async (name) => {
    const problem = findNameProblem(name);
    const answer = await problemWith("rowmate.check_real_name($1)", name);
    // The class asks for an empty name in its own words, and names have no links.
    if (problem === "empty") expect(answer).toBe("Type your name first.");
    else expect(answer === null).toBe(problem === null);
  });

  it("won't let a real name pass for a nickname or a role", async () => {
    for (const name of ["Quiet Heron", "quiet heron", "Teacher", "the professor", "Rowmate"]) {
      expect(await problemWith("rowmate.check_real_name($1)", name)).not.toBeNull();
    }
  });

  it("use the same nickname words", async () => {
    const words = (part: number) =>
      db.rows<{ word: string }>("select word from rowmate.nickname_words where part = $1", [part])
        .then((rows) => rows.map(({ word }) => word).sort());
    expect(await words(1)).toEqual([...FIRST_WORDS].sort());
    expect(await words(2)).toEqual([...SECOND_WORDS].sort());
    expect(await ask("rowmate.is_nickname('Quiet Heron 12')")).toBe(true);
    expect(await ask("rowmate.is_nickname('Professor Heron')")).toBe(false);
  });
});

describe("the meeting rules", () => {
  it("suggest the same time and place, whatever the day and hour", async () => {
    const random = createRandom("meetings");
    const zones = ["America/New_York", "America/Los_Angeles", "Asia/Kolkata", "Pacific/Auckland", "UTC"];
    const places = ["Library, first floor", "Student union, main tables", "Café"];
    for (let i = 0; i < 300; i++) {
      const sharedTimes = shuffle(random, FREE_TIMES).slice(0, randomInt(random, 1, 5)) as FreeTime[];
      const now = Date.UTC(2026, 11, 20) + Math.floor(random() * 120 * 86_400_000);
      const timeZone = pickOne(random, zones);
      const askedAgain = randomInt(random, 0, 14);
      const some = places.slice(0, randomInt(random, 1, 3));
      const [option] = await db.rows<Record<string, string>>(
        `select slot as "freeTime", meets_on::text as date, to_char(meets_at, 'HH24:MI') as time, place
         from rowmate.meeting_option($1, $2, $3, $4, $5)`,
        [sharedTimes, some, timeZone, askedAgain, new Date(now)],
      );
      expect(option).toEqual(suggestMeeting({ sharedTimes, places: some, now: wallClock(now, timeZone), askedAgain }));
    }
  });
});

describe("email endings", () => {
  it.each([
    ["unc.edu", "unc.edu", true],
    ["live.unc.edu", "unc.edu", true],
    ["notunc.edu", "unc.edu", false],
    ["unc.edu.evil.com", "unc.edu", false],
    ["xunc.edu", "unc.edu", false],
    ["unc.edu", "live.unc.edu", false],
    ["uncXedu", "unc.edu", false],
  ])("%s within %s: %s", async (host, ending, expected) => {
    expect(await ask("rowmate.is_within($1, $2)", host, ending)).toBe(expected);
  });

  it.each([
    ["live.unc.edu", "unc.edu"],
    ["unc.edu", "unc.edu"],
    ["student.gla.ac.uk", "gla.ac.uk"],
    ["ku.dk", "ku.dk"],
    ["stud.ku.dk", "ku.dk"],
    ["mail.utoronto.ca", "utoronto.ca"],
    ["uni.sydney.edu.au", "sydney.edu.au"],
  ])("%s belongs to %s", async (host, school) => {
    expect(await ask("rowmate.school_ending($1)", host)).toBe(school);
  });

  it("are tidied up before they are checked", async () => {
    for (const typed of ["unc.edu", " UNC.edu ", "@unc.edu", ".unc.edu", "sam@unc.edu", "www.unc.edu", "unc.edu."]) {
      expect(await ask("rowmate.check_ending($1)", typed)).toBe("unc.edu");
    }
  });

  it.each([
    "gmail.com", "outlook.com", "yahoo.com", "icloud.com", "mail.yahoo.com", "@gmail.com",
    "edu", "com", "ac.uk", "edu.au", "co.uk", "k12.ca.us", "ca.us", "%", "unc", "un c.edu", "unc..edu", "-unc.edu", "unc.edu/x", "*.edu", "",
  ])("%j is refused", async (ending) => {
    expect(await problemWith("rowmate.check_ending($1)", ending)).toMatch(/ending|part/);
  });
});
