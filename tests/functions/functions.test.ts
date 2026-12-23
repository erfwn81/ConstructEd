import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import findGroups from "../../supabase/functions/find-groups/index";
import similarTopics from "../../supabase/functions/similar-topics/index";

const CLASS_ID = "6f1c0000-0000-4000-8000-000000000000";
const SIGNED_IN = { apikey: "sb_publishable_x", Authorization: "Bearer someone's sign-in" };

interface Call {
  name: string;
  headers: Record<string, string>;
  args: Record<string, unknown>;
}

/** Stands in for the database's own web address, one answer per function. */
let calls: Call[];
let answers: Record<string, unknown>;

beforeEach(() => {
  calls = [];
  answers = { am_in_class: true };
  const settings: Record<string, string> = {
    SUPABASE_URL: "http://db.test",
    SUPABASE_SECRET_KEYS: JSON.stringify({ default: "sb_secret_x" }),
  };
  vi.stubGlobal("Deno", { env: { get: (name: string) => settings[name] } });
  vi.stubGlobal("fetch", async (url: string, init: { headers: Record<string, string>; body: string }) => {
    const name = url.replace("http://db.test/rest/v1/rpc/", "");
    calls.push({ name, headers: init.headers, args: JSON.parse(init.body) });
    return name in answers ? Response.json(answers[name]) : new Response("no such thing: details", { status: 400 });
  });
});

afterEach(() => vi.unstubAllGlobals());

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
    for (const each of [findGroups, similarTopics]) {
      const response = await each.fetch(ask(body, headers));
      expect(response.status).toBe(404);
    }
    expect(calls).toEqual([]);
  });

  it("turns away someone who isn't in the class, with the secret key still in its drawer", async () => {
    answers.am_in_class = false;
    const response = await findGroups.fetch(ask({ classId: CLASS_ID }));
    expect(response.status).toBe(404);
    expect(calls.map((call) => call.name)).toEqual(["am_in_class"]);
    expect(calls[0]!.headers).toMatchObject(SIGNED_IN);
    expect(secretWasUsed()).toBe(false);
  });

  it("treats a sign-in that the database refuses as a no", async () => {
    delete answers.am_in_class;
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

describe("what they answer", () => {
  it("finds similar topics and never sends the whole list", async () => {
    answers.current_topics = [
      { id: "1", label: "osmosis", lost: 4 },
      { id: "2", label: "why water moves", lost: null },
      { id: "3", label: "mitosis", lost: null },
    ];
    const response = await similarTopics.fetch(ask({ classId: CLASS_ID, text: "osmosis??" }));
    expect(await response.json()).toEqual({ topics: [{ id: "1", label: "osmosis", lost: 4 }] });
    expect(calls.at(-1)).toMatchObject({ name: "current_topics", headers: { apikey: "sb_secret_x" } });
  });

  it("doesn't look anything up for empty text", async () => {
    const response = await similarTopics.fetch(ask({ classId: CLASS_ID, text: "  " }));
    expect(await response.json()).toEqual({ topics: [] });
    expect(calls.map((call) => call.name)).toEqual(["am_in_class"]);
  });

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
