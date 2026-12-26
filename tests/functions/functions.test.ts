import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { writeEmail, type DueEmail } from "../../supabase/functions/_shared/emails";
import findGroups from "../../supabase/functions/find-groups/index";
import sendEmails from "../../supabase/functions/send-emails/index";
import similarTopics from "../../supabase/functions/similar-topics/index";

const CLASS_ID = "6f1c0000-0000-4000-8000-000000000000";
const SIGNED_IN = { apikey: "sb_publishable_x", Authorization: "Bearer someone's sign-in" };

interface Call {
  name: string;
  headers: Record<string, string>;
  args: Record<string, unknown>;
}

/** Stands in for the database's own web address and for the email service, one answer per name. */
let calls: Call[];
let answers: Record<string, unknown>;
let settings: Record<string, string>;
/** What the wording model says about each text. It fails for anything else, as if it hadn't loaded. */
let meanings: Record<string, number[] | Promise<number[]>>;

const EMAIL_SERVICE = "https://api.resend.com/emails/batch";

beforeEach(() => {
  calls = [];
  answers = { am_student_in: true, take_emails: [], emails_sent: null, save_meanings: null };
  settings = {
    SUPABASE_URL: "http://db.test",
    SUPABASE_SECRET_KEYS: JSON.stringify({ default: "sb_secret_x" }),
    SB_REGION: "us-east-1",
    EMAIL_API_KEY: "re_x",
    EMAIL_FROM: "Rowmate <hello@rowmate.test>",
    APP_URL: "https://rowmate.test",
  };
  meanings = {};
  vi.stubGlobal("Deno", { env: { get: (name: string) => settings[name] } });
  class Session {
    async run(text: string) {
      if (!(text in meanings)) throw new Error("The model didn't load");
      return meanings[text]!;
    }
  }
  vi.stubGlobal("Supabase", { ai: { Session } });
  vi.stubGlobal("fetch", async (url: string, init: { headers: Record<string, string>; body: string }) => {
    const name = url.replace("http://db.test/rest/v1/rpc/", "");
    calls.push({ name, headers: init.headers, args: JSON.parse(init.body) });
    if (!(name in answers)) return new Response("no such thing: details", { status: 400 });
    return answers[name] === null ? new Response(null, { status: 204 }) : Response.json(answers[name]);
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const ask = (body: unknown, headers: Record<string, string> = SIGNED_IN) =>
  new Request("http://functions.test", { method: "POST", headers, body: JSON.stringify(body) });

const secretWasUsed = () => calls.some((call) => Object.values(call.headers).some((v) => v.includes("sb_secret")));

describe("who the functions answer", () => {
  it.each([
    ["nobody signed in", { classId: CLASS_ID }, { apikey: "sb_publishable_x" }],
    ["no key", { classId: CLASS_ID }, { Authorization: "Bearer x" }],
    ["no class", {}, SIGNED_IN],
    ["a class id that isn't text", { classId: { $ne: null } }, SIGNED_IN],
    ["a body that isn't an object", "hello", SIGNED_IN],
  ])("turns away %s before asking the database anything as the server", async (_, body, headers) => {
    for (const each of [findGroups, sendEmails, similarTopics]) {
      const response = await each.fetch(ask(body, headers));
      expect(response.status).toBe(404);
    }
    expect(calls).toEqual([]);
  });

  it("turns away teachers and people who aren't in the class, with the secret key still in its drawer", async () => {
    answers.am_student_in = false;
    for (const each of [findGroups, sendEmails, similarTopics]) {
      calls = [];
      const response = await each.fetch(ask({ classId: CLASS_ID, text: "osmo" }));
      expect(response.status).toBe(404);
      expect(calls.map((call) => call.name)).toEqual(["am_student_in"]);
      expect(calls[0]!.headers).toMatchObject(SIGNED_IN);
      expect(secretWasUsed()).toBe(false);
    }
  });

  it("treats a sign-in that the database refuses as a no", async () => {
    delete answers.am_student_in;
    expect((await similarTopics.fetch(ask({ classId: CLASS_ID, text: "osmo" }))).status).toBe(404);
    expect(secretWasUsed()).toBe(false);
  });

  it("keeps the details of a failure out of the answer", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const response = await findGroups.fetch(ask({ classId: CLASS_ID }));
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ message: "That didn't work. Try again in a moment." });
    expect(log).toHaveBeenCalledOnce();
  });

  it("lets a browser ask from any page, with the headers it says it will send", async () => {
    const response = await findGroups.fetch(
      new Request("http://functions.test", {
        method: "OPTIONS",
        headers: { "Access-Control-Request-Headers": "apikey,authorization,x-client-info" },
      }),
    );
    expect(response.status).toBe(204);
    expect(response.headers.get("Access-Control-Allow-Headers")).toBe("apikey,authorization,x-client-info");
    expect(response.headers.get("Access-Control-Allow-Credentials")).toBeNull();
  });
});

describe("finding groups", () => {
  it("saves the groups it finds, and looks again when the class moved on meanwhile", async () => {
    const person = (id: string) => ({ id, freeTimes: ["mon-day"] });
    answers.matching_input = {
      seed: "s", people: ["a", "b", "c"].map(person), lost: ["a", "b"].map((id) => ({ personId: id, topicId: "t" })),
      helpers: [{ personId: "c", topicId: "t" }], firstDay: [], blocks: [], turnedDown: [], waitForHelper: [],
      lookAgainInMs: 87_000,
    };
    answers.save_groups = { saved: 0, skipped: 1 };
    const response = await findGroups.fetch(ask({ classId: CLASS_ID }));
    expect(await response.json()).toEqual({ lookAgainInMs: 87_000 });
    // Three tries at most, so two busy classes can't keep a function running.
    expect(calls.filter((call) => call.name === "save_groups")).toHaveLength(3);
  });
});

describe("similar topics", () => {
  const TOPICS = [
    { id: "1", label: "osmosis", lost: 4, likeness: null },
    { id: "2", label: "why water moves", lost: null, likeness: null },
    { id: "3", label: "mitosis", lost: null, likeness: null },
  ];
  const similarTo = async (text: string) =>
    (await similarTopics.fetch(ask({ classId: CLASS_ID, text }))).json() as Promise<{ topics: object[] }>;
  const called = (name: string) => calls.filter((call) => call.name === name);

  it("go by words when the model is down, and never send the whole list", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    answers.current_topics = TOPICS;
    expect(await similarTo("osmosis??")).toEqual({ topics: [{ id: "1", label: "osmosis", lost: 4 }] });
    expect(calls.at(-1)).toMatchObject({ name: "current_topics", headers: { apikey: "sb_secret_x" } });
    expect(calls.at(-1)!.args).toEqual({ p_class_id: CLASS_ID });
    expect(log).toHaveBeenCalled();
  });

  it("go by words when the model takes too long", async () => {
    vi.useFakeTimers();
    try {
      answers.current_topics = TOPICS;
      meanings["osmosis??"] = new Promise(() => {});
      const answer = similarTo("osmosis??");
      await vi.advanceTimersByTimeAsync(899);
      expect(called("current_topics")).toEqual([]);
      await vi.advanceTimersByTimeAsync(1);
      expect(await answer).toEqual({ topics: [{ id: "1", label: "osmosis", lost: 4 }] });
    } finally {
      vi.useRealTimers();
    }
  });

  it("go by meaning too, which the database compares", async () => {
    meanings["tonicity"] = [1, 0];
    answers.current_topics = [
      { id: "1", label: "osmosis", lost: 4, likeness: 0.9 },
      { id: "2", label: "why water moves", lost: null, likeness: 0.88 },
      { id: "3", label: "mitosis", lost: null, likeness: 0.84 },
    ];
    // The third one is alike enough, but far behind the best.
    expect(await similarTo(" tonicity ")).toEqual({
      topics: [{ id: "1", label: "osmosis", lost: 4 }, { id: "2", label: "why water moves", lost: null }],
    });
    expect(called("current_topics")[0]!.args).toEqual({ p_class_id: CLASS_ID, p_meaning: "[1,0]" });
    expect(called("save_meanings")).toEqual([]);
  });

  it("work out what new topics mean, once, and keep it", async () => {
    Object.assign(meanings, { tonicity: [1, 0], osmosis: [0.9, 0.436], "why water moves": [0.5, 0.866], mitosis: [0, 1] });
    answers.current_topics = [{ ...TOPICS[0]!, likeness: 0.95 }, ...TOPICS.slice(1)];
    expect((await similarTo("tonicity")).topics).toMatchObject([{ id: "1" }]);
    expect(called("save_meanings").map(({ args }) => args.p_meanings)).toEqual([
      [{ id: "2", meaning: [0.5, 0.866] }, { id: "3", meaning: [0, 1] }],
    ]);
    // It is only for next time, so the answer doesn't depend on it.
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    delete answers.save_meanings;
    expect((await similarTo("tonicity")).topics).toMatchObject([{ id: "1" }]);
    expect(log).toHaveBeenCalled();
  });

  it("don't look anything up for empty text", async () => {
    expect(await similarTo("  ")).toEqual({ topics: [] });
    expect(calls.map((call) => call.name)).toEqual(["am_student_in"]);
  });
});

describe("the emails", () => {
  const GROUP: DueEmail = {
    id: "e1", to: "sam@unc.test", classId: CLASS_ID, groupId: "g1", meeting: null, offCode: "0123abcd",
  };
  const MEETING: DueEmail = {
    ...GROUP, id: "e2", to: "kim@unc.test",
    meeting: { date: "2026-12-29", time: "18:00", place: "Library <b>first</b> floor" },
  };
  const names = () => calls.map((call) => call.name);
  const send = () => sendEmails.fetch(ask({ classId: CLASS_ID }));

  it("go out one per person, and the answer says nothing about them", async () => {
    answers.take_emails = [GROUP, MEETING];
    answers[EMAIL_SERVICE] = { data: [{ id: "x" }, { id: "y" }] };
    const response = await send();
    expect(await response.json()).toEqual({});
    const { headers, args } = calls.find((call) => call.name === EMAIL_SERVICE)!;
    expect(headers).toMatchObject({ Authorization: "Bearer re_x", "Idempotency-Key": expect.stringMatching(/^[0-9a-f]{64}$/) });
    expect(args).toMatchObject([
      { from: "Rowmate <hello@rowmate.test>", to: ["sam@unc.test"], subject: "A small group is ready for you" },
      { to: ["kim@unc.test"], subject: "Your group has a time to meet" },
    ]);
    expect(calls.at(-1)).toMatchObject({ name: "emails_sent", args: { p_ids: ["e1", "e2"] } });
  });

  it("have the links, and a place that can't break out of the page", () => {
    const group = writeEmail(GROUP, "https://rowmate.test");
    expect(group.text).toContain(`https://rowmate.test/class?id=${CLASS_ID}\n`);
    expect(group.headers["List-Unsubscribe"]).toBe("<https://rowmate.test/emails-off?key=0123abcd>");
    const meeting = writeEmail(MEETING, "https://rowmate.test/");
    expect(meeting.text).toContain("Tuesday, December 29 at 6:00 pm.\nPlace: Library <b>first</b> floor\n");
    expect(meeting.text).toContain(`https://rowmate.test/class/group?id=${CLASS_ID}&group=g1\n`);
    expect(meeting.html).toContain("Library &#60;b&#62;first&#60;/b&#62; floor");
    for (const { text, html } of [group, meeting]) {
      for (const part of [text, html]) expect(part).toContain("https://rowmate.test/emails-off?key=0123abcd");
    }
  });

  it("aren't marked as sent when the service refuses, and its words stay out of the log", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    answers.take_emails = [GROUP];
    expect((await send()).status).toBe(500);
    expect(names()).not.toContain("emails_sent");
    expect(String(log.mock.calls)).toContain("The email service answered 400");
    expect(String(log.mock.calls)).not.toContain("no such thing");
  });

  it("don't get in the way of a group", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    answers.matching_input = {
      seed: "s", people: [], lost: [], helpers: [], firstDay: [], blocks: [], turnedDown: [], waitForHelper: [],
      lookAgainInMs: null,
    };
    answers.take_emails = [GROUP];
    const response = await findGroups.fetch(ask({ classId: CLASS_ID }));
    expect(response.status).toBe(200);
    expect(names()).toEqual(["am_student_in", "matching_input", "take_emails", EMAIL_SERVICE]);
  });

  it("stay in the database while no email service is set up", async () => {
    const log = vi.spyOn(console, "log");
    const warning = vi.spyOn(console, "warn").mockImplementation(() => {});
    answers.take_emails = [GROUP];
    delete settings.EMAIL_API_KEY;
    for (let i = 0; i < 2; i++) expect((await send()).status).toBe(200);
    expect(names()).toEqual(["am_student_in", "am_student_in"]);
    expect(warning).toHaveBeenCalledOnce();
    expect(log).not.toHaveBeenCalled();
  });

  it("are printed on someone's own computer instead", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    answers.take_emails = [GROUP];
    for (const name of ["SB_REGION", "EMAIL_API_KEY", "EMAIL_FROM", "APP_URL"]) delete settings[name];
    expect((await send()).status).toBe(200);
    expect(String(log.mock.calls)).toContain("Email to sam@unc.test");
    expect(String(log.mock.calls)).toContain(`http://localhost:3000/class?id=${CLASS_ID}`);
    expect(names()).toEqual(["am_student_in", "take_emails", "emails_sent"]);
  });
});
