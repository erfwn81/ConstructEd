import { beforeAll, describe, expect, it } from "vitest";
import { Refusal, TestClass, TestDatabase, type Student } from "./database.ts";

/** Private messages between two students. */

let db: TestDatabase;
beforeAll(async () => {
  db = await TestDatabase.start();
});

async function write(course: TestClass, from: Student, to: Student | string, text = "Hi, want to compare notes?") {
  await db.passSeconds();
  const id = typeof to === "string" ? to : await course.nameOf(to);
  return db.call<string>(from, "write_privately", { p_class_id: course.id, p_identity_id: id, p_text: text });
}
const answer = (who: Student, chatId: string, accept: boolean) =>
  db.call(who, "answer_private_request", { p_chat_id: chatId, p_accept: accept });
const chatsOf = async (course: TestClass, who: Student) => (await course.see(who)).privateChats;
const act = (course: TestClass, who: Student, name: string, id: string) =>
  db.call(who, name, { p_class_id: course.id, p_identity_id: id });
const turn = (course: TestClass, who: Student, on: boolean) =>
  db.call(who, "set_private_messages", { p_class_id: course.id, p_on: on });

describe("a private message", () => {
  it("is a request first: one message, until the other person says yes", async () => {
    const course = await TestClass.make(db, 2);
    const [a, b] = course.students as [Student, Student];
    await db.takeEvents();
    const chatId = await write(course, a, b);
    expect(await db.takeEvents()).toEqual(
      expect.arrayContaining([a, b].map(({ userId }) => ({ topic: `person:${userId}`, event: "private", payload: { id: chatId } }))),
    );
    expect(await chatsOf(course, a)).toMatchObject([{ id: chatId, status: "waiting", isNew: false, person: { id: await course.nameOf(b) } }]);
    expect(await chatsOf(course, b)).toMatchObject([{ id: chatId, status: "request", isNew: true, person: { id: await course.nameOf(a) } }]);
    expect(await course.read(b, chatId)).toMatchObject([{ text: "Hi, want to compare notes?", mine: false }]);

    for (const again of [() => write(course, a, b, "Hello?"), () => course.say(a, "Hello?", chatId)]) {
      await expect(again()).rejects.toThrow(/You can write again once they say yes/);
    }
    await db.takeEvents();
    await answer(b, chatId, true);
    expect(await db.takeEvents()).toEqual([{ topic: `person:${a.userId}`, event: "private", payload: { id: chatId } }]);
    for (const who of [a, b]) expect(await chatsOf(course, who)).toMatchObject([{ status: "open" }]);
    await course.say(a, "Great", chatId);
    await course.say(b, "Tuesday?", chatId);
    await course.say(b, "Or Wednesday", chatId);
    expect((await course.read(a, chatId)).map(({ text, mine }) => [text, mine])).toEqual([
      ["Hi, want to compare notes?", true],
      ["Great", true],
      ["Tuesday?", false],
      ["Or Wednesday", false],
    ]);
  });

  it("is accepted by writing back, from either side", async () => {
    const course = await TestClass.make(db, 3);
    const [a, b, c] = course.students as [Student, Student, Student];
    const chatId = await write(course, a, b);
    await course.say(b, "Sure", chatId);
    expect(await chatsOf(course, a)).toMatchObject([{ status: "open", isNew: true }]);
    // Two people have one chat, whoever thinks of it first.
    const second = await write(course, a, c);
    expect(await write(course, c, a, "I was about to ask you")).toBe(second);
    expect((await chatsOf(course, a)).map(({ status }) => status)).toEqual(["open", "open"]);
    await expect(answer(a, second, true)).rejects.toThrow(/nothing to answer/);
  });

  it("is marked as new until it was looked at, and only for the reader", async () => {
    const course = await TestClass.make(db, 2);
    const [a, b] = course.students as [Student, Student];
    const chatId = await write(course, a, b);
    await db.takeEvents();
    await db.call(b, "saw_private_chat", { p_chat_id: chatId });
    expect(await chatsOf(course, b)).toMatchObject([{ isNew: false }]);
    // The writer isn't told that it was read.
    expect(await db.takeEvents()).toEqual([]);
    expect(await chatsOf(course, a)).toMatchObject([{ status: "waiting", isNew: false }]);
  });

  it("follows the rules of every other chat", async () => {
    const course = await TestClass.make(db, 2);
    const [a, b] = course.students as [Student, Student];
    await expect(write(course, a, b, "see notes.com")).rejects.toThrow(/can't post links/);
    await expect(write(course, a, b, "you are shit")).rejects.toThrow(/doesn't allow/);
    await expect(write(course, a, a)).rejects.toThrow(/That's you/);
    await expect(write(course, a, crypto.randomUUID())).rejects.toThrow(/isn't in this class/);
    // A refused message leaves nothing behind.
    expect([await chatsOf(course, a), await chatsOf(course, b)]).toEqual([[], []]);
    await write(course, a, b);
    const once = { p_class_id: course.id, p_identity_id: await course.nameOf(course.owner), p_text: "Hi" };
    await expect(db.call(a, "write_privately", once)).rejects.toThrow(/One message every few seconds/);

    await db.call(course.owner, "pause_chat", { p_class_id: course.id, p_minutes: 5 });
    await expect(write(course, b, a)).rejects.toThrow(/paused/);
    await db.call(course.owner, "pause_chat", { p_class_id: course.id, p_minutes: null });
    await act(course, course.owner, "mute_person", await course.nameOf(b));
    await expect(write(course, b, a)).rejects.toThrow(/muted/);
  });

  it("goes to ten new people a day at most", async () => {
    const course = await TestClass.make(db, 12);
    const [a, ...others] = course.students as [Student, ...Student[]];
    for (const who of others.slice(0, 10)) await write(course, a, who);
    await expect(write(course, a, others[10]!)).rejects.toThrow(/ten new people in one day/);
    // Being written to doesn't count.
    await write(course, others[10]!, a);
  });
});

describe("someone who doesn't want a private message", () => {
  /** Everything the writer can see and try, with ids left out. */
  async function whatTheWriterSees(course: TestClass, writer: Student, chatId: string, events: unknown[]) {
    const [chat, ...others] = await chatsOf(course, writer);
    const tries = await Promise.allSettled([course.say(writer, "Hello?", chatId)]);
    const refused = tries.map((one) => (one.status === "rejected" ? (one.reason as Refusal).everything : "went through"));
    return {
      status: chat!.status, isNew: chat!.isNew, others, refused, events: events.length,
      messages: (await course.read(writer, chatId)).map(({ text, state, mine }) => ({ text, state, mine })),
    };
  }

  it("never lets the writer know: ignored, blocked, turned off and not read all look alike", async () => {
    const ways: Record<string, (course: TestClass, a: Student, b: Student) => Promise<string>> = {
      "not read": (course, a, b) => write(course, a, b),
      ignored: async (course, a, b) => {
        const chatId = await write(course, a, b);
        await answer(b, chatId, false);
        expect(await chatsOf(course, b)).toEqual([]);
        return chatId;
      },
      "blocked after": async (course, a, b) => {
        const chatId = await write(course, a, b);
        await act(course, b, "block_person", await course.nameOf(a));
        expect(await chatsOf(course, b)).toEqual([]);
        return chatId;
      },
      "blocked before": async (course, a, b) => {
        await act(course, b, "block_person", await course.nameOf(a));
        const chatId = await write(course, a, b);
        await act(course, b, "unblock_person", await course.nameOf(a));
        // It was kept from them for good, and doesn't turn up later.
        expect(await chatsOf(course, b)).toEqual([]);
        expect(await course.read(b, chatId)).toEqual([]);
        return chatId;
      },
      "turned off": async (course, a, b) => {
        await turn(course, b, false);
        const chatId = await write(course, a, b);
        await turn(course, b, true);
        expect(await chatsOf(course, b)).toEqual([]);
        return chatId;
      },
    };
    const seen: Record<string, unknown> = {};
    for (const [name, way] of Object.entries(ways)) {
      const course = await TestClass.make(db, 2);
      const [a, b] = course.students as [Student, Student];
      await db.takeEvents();
      const chatId = await way(course, a, b);
      const toWriter = (await db.takeEvents()).filter(({ topic }) => topic === `person:${a.userId}`);
      seen[name] = await whatTheWriterSees(course, a, chatId, toWriter);
    }
    for (const [name, one] of Object.entries(seen)) expect(one, name).toEqual(seen["not read"]);
    expect(seen["not read"]).toMatchObject({ status: "waiting", events: 1 });
  });

  it("can turn them all off, which also puts away the chats they had", async () => {
    const course = await TestClass.make(db, 3);
    const [a, b, c] = course.students as [Student, Student, Student];
    const chatId = await write(course, a, b);
    await answer(b, chatId, true);
    await turn(course, b, false);
    expect(await course.see(b)).toMatchObject({ privateChats: [], me: { privateIsOn: false } });
    await expect(write(course, b, c)).rejects.toThrow(/Your private messages are off/);
    await expect(course.say(b, "hello", chatId)).rejects.toThrow(/Your private messages are off/);
    // The other one can go on writing and isn't told that nobody gets it.
    await db.takeEvents();
    await course.say(a, "Are you there?", chatId);
    expect((await db.takeEvents()).map(({ topic }) => topic)).toEqual([`person:${a.userId}`]);
    await turn(course, b, true);
    expect((await course.read(b, chatId)).map(({ text }) => text)).toEqual(["Hi, want to compare notes?"]);
  });

  it("blocks the person behind the name, and nobody learns about the other name", async () => {
    const course = await TestClass.make(db, 2);
    const [a, b] = course.students as [Student, Student];
    await act(course, b, "block_person", await course.nameOf(a));
    await course.switchName(a, "Ann Example");
    await db.takeEvents();
    const chatId = await write(course, a, b);
    // The writer sees a request that waits, and the other person sees nothing.
    expect(await chatsOf(course, a)).toMatchObject([{ id: chatId, status: "waiting" }]);
    expect(await chatsOf(course, b)).toEqual([]);
    expect((await db.takeEvents()).map(({ topic }) => topic)).toEqual([`person:${a.userId}`]);
    // Someone who blocked a name can't write to it, and can write to the other
    // name without being told that it won't arrive.
    const other = await course.join();
    await act(course, b, "unblock_person", (await course.see(b)).blocked[0]!.id);
    await write(course, b, other);
    expect(await chatsOf(course, other)).toMatchObject([{ status: "request" }]);
  });

  it("doesn't cut off a chat under another name, because the silence would say who it is", async () => {
    const course = await TestClass.make(db, 2);
    const [a, b] = course.students as [Student, Student];
    const nickname = await course.nameOf(a);
    await course.switchName(a, "Ann Example");
    const chatId = await write(course, a, b);
    await answer(b, chatId, true);
    await act(course, b, "block_person", nickname);
    await course.say(a, "Still on for Tuesday?", chatId);
    expect(await chatsOf(course, b)).toMatchObject([{ id: chatId, status: "open", isNew: true }]);
    expect((await course.read(b, chatId)).map(({ text }) => text)).toContain("Still on for Tuesday?");
    // Blocking the name in the chat does end it.
    await act(course, b, "block_person", await course.nameOf(a));
    await course.say(a, "Hello?", chatId);
    expect(await chatsOf(course, b)).toEqual([]);
    await expect(write(course, b, a)).rejects.toThrow(/You blocked this person/);
  });
});

describe("private chats and names", () => {
  it("stay with the name they began with", async () => {
    const course = await TestClass.make(db, 2);
    const [a, b] = course.students as [Student, Student];
    const nickname = await course.nameOf(a);
    const first = await write(course, a, b);
    await answer(b, first, true);
    await course.switchName(a, "Ann Example");
    await course.say(a, "Under my nickname", first);
    expect(new Set((await course.read(b, first)).map(({ author }) => author.id))).toEqual(new Set([nickname]));
    // Under the new name it is a new request, as from anyone else.
    const second = await write(course, a, b, "Hi, I'm Ann");
    expect(second).not.toBe(first);
    expect((await chatsOf(course, b)).map(({ status, person }) => [status, person.name])).toEqual([
      ["request", "Ann Example"],
      ["open", (await course.read(b, first))[0]!.author.name],
    ]);
    // Only the one person who knows sees under which name they are in each chat.
    expect((await chatsOf(course, a)).map(({ id, as }) => [id, as.id])).toEqual([
      [second, await course.nameOf(a)],
      [first, nickname],
    ]);
    expect((await chatsOf(course, b)).map(({ as }) => as.id)).toEqual([await course.nameOf(b), await course.nameOf(b)]);
  });
});

describe("nobody else", () => {
  it("can read a private chat, answer it, or find out about it", async () => {
    const course = await TestClass.make(db, 4);
    const [a, b, helper, other] = course.students as [Student, Student, Student, Student];
    await course.addHelper(helper);
    const teacher = await course.addTeacher();
    await db.takeEvents();
    const chatId = await write(course, a, b, "Between us");
    const { id: messageId } = (await course.read(a, chatId))[0]!;
    for (const event of await db.takeEvents()) expect(event.topic).toMatch(/^person:/);

    for (const who of [course.owner, helper, other, teacher]) {
      const attempts: [string, Record<string, unknown>][] = [
        ["get_messages", { p_class_id: course.id, p_chat_id: chatId }],
        ["get_message", { p_message_id: messageId }],
        ["send_message", { p_class_id: course.id, p_text: "hello", p_chat_id: chatId }],
        ["report_message", { p_message_id: messageId, p_reason: "mean" }],
        ["answer_private_request", { p_chat_id: chatId, p_accept: true }],
        ["saw_private_chat", { p_chat_id: chatId }],
      ];
      for (const [name, args] of attempts) {
        const refusal = await db.call(who, name, args).then(
          () => { throw new Error(`${name} went through`); }, (error: unknown) => error as Refusal,
        );
        expect(refusal.code, name).toBe("RM404");
        // The very same answer as for a chat that doesn't exist.
        const nothing = await db.call(who, name, { ...args, ...(args.p_chat_id ? { p_chat_id: crypto.randomUUID() } : { p_message_id: crypto.randomUUID() }) })
          .then(() => null, (error: unknown) => error as Refusal);
        expect(nothing!.code, name).toBe("RM404");
      }
      expect(JSON.stringify(await course.see(who))).not.toContain(chatId);
      if (who === course.owner || who === helper) {
        await expect(db.call(who, "delete_message", { p_message_id: messageId })).rejects.toThrow(/isn't here/);
        expect(JSON.stringify(await course.settings(who))).not.toContain("Between us");
      }
    }
  });

  it("sees a private message unless it is reported, and then only that one", async () => {
    const course = await TestClass.make(db, 2);
    const [a, b] = course.students as [Student, Student];
    const chatId = await write(course, a, b, "Something mean");
    await answer(b, chatId, true);
    await course.say(b, "Please stop", chatId);
    const { id } = (await course.read(b, chatId))[0]!;
    await db.call(b, "report_message", { p_message_id: id, p_reason: "mean" });
    expect((await course.read(b, chatId))[0]).toMatchObject({ state: "reported", text: "" });
    const settings = await course.settings();
    expect(settings.reports).toMatchObject([{ messageId: id, where: "private", text: "Something mean" }]);
    expect(JSON.stringify(settings)).not.toContain("Please stop");

    await db.takeEvents();
    await db.call(course.owner, "review_message", { p_message_id: id, p_keep: false });
    expect((await db.takeEvents()).filter(({ event }) => event === "message").map(({ topic }) => topic).sort()).toEqual(
      [a, b].map(({ userId }) => `person:${userId}`).sort(),
    );
    for (const who of [a, b]) expect((await course.read(who, chatId))[0]).toMatchObject({ state: "removed", text: "" });
  });
});
