import { beforeAll, describe, expect, it } from "vitest";
import { TestClass, TestDatabase, type Page, type Student } from "./database.ts";

let db: TestDatabase;
beforeAll(async () => {
  db = await TestDatabase.start();
});

interface Settings {
  endings: string[];
  places: string[];
  reports: { messageId: string; author: { name: string }; text: string; inGroup: boolean; isHidden: boolean; reasons: Record<string, number> }[];
  muted: { id: string; name: string }[];
  log: { by: string; action: string; about: string | null; detail: string | null }[];
}
const settingsOf = (course: TestClass) =>
  db.call<Settings>(course.owner, "get_class_settings", { p_class_id: course.id });

describe("joining a class", () => {
  const join = async (course: TestClass, who: Student, name = "Quiet Heron", kind = "nickname") =>
    db.call(who, "join_class", { p_link: (await course.see(course.owner)).link, p_kind: kind, p_shown_name: name });

  it("takes an address at the school or a true subdomain, and no other", async () => {
    const course = await TestClass.make(db, 0);
    await join(course, await db.signUp("a@unc.edu"), "Quiet Fox");
    await join(course, await db.signUp("b@live.unc.edu"), "Quiet Owl");
    for (const email of ["c@notunc.edu", "d@unc.edu.example.com", "e@duke.edu"]) {
      await expect(join(course, await db.signUp(email))).rejects.toThrow(/This class is for unc\.edu addresses/);
    }
    for (const email of ["f@gmail.com", "g@outlook.com", "h@yahoo.com", "i@icloud.com"]) {
      await expect(join(course, await db.signUp(email))).rejects.toThrow(/Use your school email/);
    }
    expect((await course.see(course.owner)).course.people).toBe(3);
  });

  it("says what is wrong with an address before any code is sent to it", async () => {
    const course = await TestClass.make(db, 0);
    const { link } = await course.see(course.owner);
    const check = (email: string, link?: string) =>
      db.call<string | null>(null, "check_address", { p_email: email, p_link: link ?? null });
    for (const email of ["sam@unc.edu", " Sam@Live.UNC.edu "]) expect(await check(email, link)).toBeNull();
    expect(await check("sam@notunc.edu", link)).toBe("This class is for unc.edu addresses, and yours is at notunc.edu.");
    expect(await check("sam@duke.edu")).toBeNull();
    // An old link says nothing about any class.
    expect(await check("sam@duke.edu", "0123456789abcdef0123")).toBeNull();
    for (const email of ["sam@gmail.com", "sam@mail.yahoo.com"]) expect(await check(email)).toMatch(/^Use your school email/);
    for (const email of ["", "sam", "sam@", "sam@unc", "sam lee@unc.edu"]) expect(await check(email)).toMatch(/typo/);
  });

  it("needs an address that a code or link has confirmed", async () => {
    const course = await TestClass.make(db, 0);
    for (const how of [{ confirmed: false }, { method: "password" }]) {
      await expect(join(course, await db.signUp(undefined, how))).rejects.toThrow(/Sign in with your school email/);
    }
  });

  it("gives one seat to one mailbox, and the same seat when asked twice", async () => {
    const course = await TestClass.make(db, 0);
    const sam = await db.signUp("sam@unc.edu");
    expect(await join(course, sam, "Brave Fox")).toBe(course.id);
    expect(await join(course, sam, "Calm Owl")).toBe(course.id);
    expect((await course.see(sam)).me.name).toBe("Brave Fox");
    await expect(join(course, await db.signUp("sam+2@unc.edu"))).rejects.toThrow(/already in this class/);
  });

  it("keeps nicknames unique in a class, and takes only our nicknames", async () => {
    const course = await TestClass.make(db, 0);
    const { name } = (await course.see(course.owner)).me;
    await expect(join(course, await db.signUp(), name)).rejects.toThrow(/just took that nickname/);
    await expect(join(course, await db.signUp(), name.toLowerCase())).rejects.toThrow(/just took that nickname/);
    await expect(join(course, await db.signUp(), "Professor Smith")).rejects.toThrow(/Pick one of the nicknames/);
    await expect(join(course, await db.signUp(), name, "real")).rejects.toThrow(/is a nickname/);
    // Two people can share a real name.
    await join(course, await db.signUp(), "Sam Lee", "real");
    await join(course, await db.signUp(), "Sam Lee", "real");
  });

  it("still has nicknames for a class that used them all", async () => {
    const course = await TestClass.make(db, 0);
    await db.rows(
      `insert into rowmate.identities (class_id, account_id, kind, name, is_current)
       select $1, a.id, 'nickname', one.word || ' ' || two.word, false
       from rowmate.accounts_in_class a, rowmate.nickname_words one, rowmate.nickname_words two
       where a.class_id = $1 and one.part = 1 and two.part = 2 on conflict do nothing`,
      [course.id],
    );
    const student = await course.join();
    expect((await course.see(student)).me.name).toMatch(/^\w+ \w+ 2$/);
  });

  it("stops working when the owner replaces the link", async () => {
    const course = await TestClass.make(db, 1);
    const { link } = await course.see(course.owner);
    expect(link).toMatch(/^[0-9a-f]{20}$/);
    await expect(db.call(course.students[0]!, "replace_link", { p_class_id: course.id })).rejects.toThrow(/Only the person who made/);
    const fresh = await db.call<string>(course.owner, "replace_link", { p_class_id: course.id });
    expect(fresh).not.toBe(link);
    expect(await db.call(null, "look_up_class", { p_link: link })).toBeNull();
    expect(await db.call(null, "look_up_class", { p_link: fresh })).toEqual({
      name: "Biology 101", room: "Genome Sciences 100", meets: "Tue and Thu, 9:30 am", endings: ["unc.edu"], joinedId: null,
    });
    await expect(
      db.call(await db.signUp(), "join_class", { p_link: link, p_kind: "nickname", p_shown_name: "Quiet Heron" }),
    ).rejects.toThrow(/doesn't work any more/);
  });
});

describe("making a class", () => {
  const make = (who: Student, change: Record<string, unknown> = {}) =>
    db.call(who, "make_class", {
      p_name: "Chem 102", p_room: "", p_meets: null, p_time_zone: "America/Chicago", p_endings: ["unc.edu"],
      p_kind: "real", p_shown_name: "Sam Lee", ...change,
    });

  it("starts with the maker's own school", async () => {
    expect(await db.call(await db.signUp("a@live.unc.edu"), "my_school_ending")).toBe("unc.edu");
    await expect(db.call(await db.signUp("a@gmail.com"), "my_school_ending")).rejects.toThrow(/Use your school email/);
  });

  it("refuses public providers, blank names and odd time zones", async () => {
    const who = await db.signUp();
    await expect(make(who, { p_endings: ["unc.edu", "gmail.com"] })).rejects.toThrow(/Anyone can get an address/);
    await expect(make(who, { p_endings: [""] })).rejects.toThrow(/at least one email ending/);
    await expect(make(who, { p_name: "  " })).rejects.toThrow(/Give the class a name/);
    await expect(make(who, { p_time_zone: "Mars/Base" })).rejects.toThrow(/time zone/);
    expect(await db.call(who, "my_classes")).toEqual([]);
  });

  it("is limited to five a day", async () => {
    const who = await db.signUp();
    for (let i = 0; i < 5; i++) await make(who);
    await expect(make(who)).rejects.toThrow(/five classes today/);
    expect(await db.call(who, "my_classes")).toHaveLength(5);
  });
});

describe("class chat", () => {
  it("pages back through older messages and forward to new ones", async () => {
    const course = await TestClass.make(db, 1);
    const [student] = course.students as [Student];
    const ids: string[] = [];
    for (let i = 0; i < 12; i++) ids.push(await course.say(i % 2 ? student : course.owner, `Message ${i}`));
    const get = (args: object) => db.call<Page>(student, "get_messages", { p_class_id: course.id, p_limit: 5, ...args });

    const newest = await get({});
    expect(newest.messages.map(({ id }) => id)).toEqual(ids.slice(7));
    expect(newest.hasMore).toBe(true);
    const older = await get({ p_before: ids[7] });
    expect(older.messages.map(({ id }) => id)).toEqual(ids.slice(2, 7));
    const oldest = await get({ p_before: ids[2] });
    expect(oldest).toMatchObject({ hasMore: false, messages: [{ id: ids[0], mine: false }, { id: ids[1], mine: true }] });
    const newer = await get({ p_after: ids[9] });
    expect(newer.messages.map(({ id }) => id)).toEqual(ids.slice(10));
    expect(newer.hasMore).toBe(false);
  });

  it("says to start over when the message to go on from went away with its author's account", async () => {
    const course = await TestClass.make(db, 2);
    const [reader, leaving] = course.students as [Student, Student];
    await course.say(course.owner, "Still here");
    const gone = await course.say(leaving, "Not for long");
    await db.rows("delete from auth.users where id = $1", [leaving.userId]);
    const get = (args: object) => db.call<Page>(reader, "get_messages", { p_class_id: course.id, ...args });
    expect(await get({ p_after: gone })).toEqual({ hasMore: true, messages: [] });
    expect(await get({ p_before: gone })).toEqual({ hasMore: true, messages: [] });
    expect(await get({})).toMatchObject({ hasMore: false, messages: [{ text: "Still here" }] });
  });

  it("fills a page even when most of it came from someone the reader blocked", async () => {
    const course = await TestClass.make(db, 2);
    const [reader, spammer] = course.students as [Student, Student];
    const wanted: string[] = [];
    for (let i = 0; i < 12; i++) {
      if (i % 3 === 0) wanted.push(await course.say(course.owner, `Worth reading ${i}`));
      else await course.say(spammer, `Noise ${i}`);
    }
    await db.call(reader, "block_person", { p_class_id: course.id, p_identity_id: (await course.see(spammer)).me.id });
    const get = (args: object) => db.call<Page>(reader, "get_messages", { p_class_id: course.id, p_limit: 3, ...args });
    const newest = await get({});
    expect(newest).toMatchObject({ hasMore: true, messages: wanted.slice(1).map((id) => ({ id })) });
    expect(await get({ p_before: wanted[1] })).toMatchObject({ hasMore: false, messages: [{ id: wanted[0] }] });
    // Paging can also start from a message that has disappeared since.
    const [, noise] = await course.read(course.owner);
    expect(await get({ p_after: noise!.id })).toMatchObject({ hasMore: false, messages: wanted.slice(1).map((id) => ({ id })) });
  });

  it("reads only the messages it shows, however long a class has been talking", async () => {
    const course = await TestClass.make(db, 1);
    const [a] = course.students as [Student];
    const { id: name } = (await course.see(a)).me;
    await db.rows(
      `insert into rowmate.messages (class_id, identity_id, body)
       select $1, $2, 'message ' || i from generate_series(1, 3000) as i returning null`,
      [course.id, name],
    );
    await db.sql.exec("analyze rowmate.messages");
    const [middle] = await db.rows<{ id: string }>("select id from rowmate.messages where body = 'message 1500'");
    const [last] = await db.rows<{ id: string }>("select id from rowmate.messages where body = 'message 2999'");

    // Statistics of this very transaction, so they are exact.
    const read = `(seq_tup_read + idx_tup_fetch)::int from pg_stat_xact_user_tables
                  where schemaname = 'rowmate' and relname = 'messages'`;
    const pages = [
      { before: null, after: null, shown: 30 },
      { before: middle!.id, after: null, shown: 30 },
      { before: null, after: last!.id, shown: 1 },
    ];
    for (const { before, after, shown } of pages) {
      const [page] = await db.queryAs<{ shown: number; read: number }>(
        a,
        `with start as materialized (select ${read}),
         answer as materialized (select int4 as already, public.get_messages($1, null, $2, $3) as page from start)
         select jsonb_array_length(page -> 'messages') as shown, (select ${read} and page is not null) - already as read
         from answer`,
        [course.id, before, after],
      );
      expect(page!.shown).toBe(shown);
      expect(page!.read).toBeGreaterThanOrEqual(shown);
      // One more tells whether there are others, and one is the message it starts from.
      expect(page!.read).toBeLessThanOrEqual(shown + 2);
    }
  });

  it("lets one message through every few seconds, class and groups together", async () => {
    const course = await TestClass.make(db, 3);
    const groupId = await course.openGroup(course.students);
    const [student] = course.students as [Student];
    const send = (text: string, groupId: string | null = null) =>
      db.call(student, "send_message", { p_class_id: course.id, p_text: text, p_group_id: groupId });
    await send("one");
    await expect(send("two")).rejects.toThrow(/One message every few seconds/);
    await expect(send("two", groupId)).rejects.toThrow(/One message every few seconds/);
    // A refused message doesn't cost anything.
    await db.rows("update rowmate.accounts_in_class set last_message_at = now() - interval '4 seconds'");
    await expect(send("this is shit")).rejects.toThrow(/doesn't allow/);
    await send("two");
    expect((await course.read(student)).map(({ text }) => text)).toEqual(["one", "two"]);
  });

  it("stops links from nicknames, in the class and in groups", async () => {
    const course = await TestClass.make(db, 2);
    const groupId = await course.openGroup([...course.students, course.owner]);
    const [student] = course.students as [Student];
    for (const place of [null, groupId]) {
      await expect(course.say(student, "look at notes.com", place)).rejects.toThrow(/can't post links/);
    }
    const named = await course.join(undefined, "Sam Lee");
    await course.say(named, "look at https://notes.example.com");
    await expect(course.say(named, "x".repeat(501))).rejects.toThrow(/too long/);
  });

  it("can be turned off by the owner while buttons and groups keep working", async () => {
    const course = await TestClass.make(db, 3);
    const [a] = course.students as [Student];
    await expect(db.call(a, "set_class_chat", { p_class_id: course.id, p_on: false })).rejects.toThrow(/Only the person who made/);
    await course.say(a, "before");
    await db.call(course.owner, "set_class_chat", { p_class_id: course.id, p_on: false });
    expect((await course.see(a)).chatOn).toBe(false);
    await expect(course.say(a, "hello")).rejects.toThrow(/Class chat is off/);
    expect(await course.read(a)).toEqual([]);
    const groupId = await course.openGroup(course.students);
    await course.say(a, "hello group", groupId);
    expect(await course.read(a, groupId)).toMatchObject([{ text: "hello group" }]);
    await db.call(course.owner, "set_class_chat", { p_class_id: course.id, p_on: true });
    expect(await course.read(a)).toMatchObject([{ text: "before" }]);
  });

  it("can be paused for an exam, groups and new topics included", async () => {
    const course = await TestClass.make(db, 3);
    const [a] = course.students as [Student];
    const groupId = await course.openGroup(course.students);
    const pause = (minutes: number | null, who = course.owner) =>
      db.call(who, "pause_chat", { p_class_id: course.id, p_minutes: minutes });
    await expect(pause(60, a)).rejects.toThrow(/Only the person who looks after/);
    await expect(pause(0)).rejects.toThrow(/up to 8 hours/);
    await pause(60);
    expect((await course.see(a)).pausedUntil).toBeGreaterThan(Date.now() + 59 * 60_000);
    for (const place of [null, groupId]) await expect(course.say(a, "psst", place)).rejects.toThrow(/paused/);
    await expect(course.say(course.owner, "psst")).rejects.toThrow(/paused/);
    await expect(course.getLost(a, "the answer is B")).rejects.toThrow(/paused/);
    // It ends by itself.
    await db.rows("update rowmate.classes set paused_until = now() - interval '1 second' where id = $1", [course.id]);
    await course.say(a, "done");
    await pause(5);
    await pause(null);
    await course.say(a, "done again");
  });
});

describe("reports", () => {
  const report = (who: Student, messageId: string, reason = "mean") =>
    db.call(who, "report_message", { p_message_id: messageId, p_reason: reason });
  const review = (course: TestClass, messageId: string, keep: boolean, who = course.owner) =>
    db.call(who, "review_message", { p_message_id: messageId, p_keep: keep });

  it("hide a message after three different people, with nobody watching", async () => {
    const course = await TestClass.make(db, 5);
    const [author, a, b, c, reader] = course.students as [Student, Student, Student, Student, Student];
    const id = await course.say(author, "Something unkind");
    await report(a, id);
    await report(a, id, "spam");
    await report(b, id);
    // Gone at once for whoever reported it, still there for the rest.
    expect((await course.read(a))[0]).toMatchObject({ state: "reported", text: "" });
    expect((await course.read(reader))[0]).toMatchObject({ state: "shown", text: "Something unkind" });

    await db.takeEvents();
    await report(c, id, "identity");
    for (const who of [author, a, reader, course.owner]) {
      expect((await course.read(who))[0]!.text).toBe("");
    }
    expect((await course.read(reader))[0]!.state).toBe("hidden");
    expect(await db.takeEvents()).toContainEqual({ topic: `class:${course.id}`, event: "message", payload: { id } });

    const { reports } = await settingsOf(course);
    expect(reports).toMatchObject([
      { messageId: id, text: "Something unkind", isHidden: true, inGroup: false, reasons: { mean: 2, identity: 1 } },
    ]);
    expect((await course.see(course.owner)).reportsToReview).toBe(1);
    expect((await course.see(a)).reportsToReview).toBeNull();
  });

  it("are settled by keeping a message or removing it for good", async () => {
    const course = await TestClass.make(db, 4);
    const [author, ...others] = course.students as [Student, ...Student[]];
    const kept = await course.say(author, "Not that bad");
    const removed = await course.say(author, "Really bad");
    for (const id of [kept, removed]) for (const who of others) await report(who, id);

    await expect(review(course, kept, true, others[0])).rejects.toThrow(/Only the person who looks after/);
    await review(course, kept, true);
    await review(course, removed, false);
    await expect(review(course, kept, true)).rejects.toThrow(/already reviewed/);
    for (const who of [author, others[0]!]) {
      expect(await course.read(who)).toMatchObject([
        { state: "shown", text: "Not that bad" },
        { state: "removed", text: "" },
      ]);
    }
    expect(await db.rows("select body from rowmate.messages where id = $1", [removed])).toEqual([{ body: "" }]);
    const { reports, log } = await settingsOf(course);
    expect(reports).toEqual([]);
    expect(log.map(({ by, action }) => [by, action])).toEqual([["you", "delete-message"], ["you", "keep-message"]]);
    expect(JSON.stringify(log)).not.toContain("bad");
  });

  it("can't be judged, or even seen, by the person they are about", async () => {
    const course = await TestClass.make(db, 3);
    const id = await course.say(course.owner, "The owner is unkind");
    for (const who of course.students) await report(who, id);
    expect((await settingsOf(course)).reports).toEqual([]);
    expect((await course.see(course.owner)).reportsToReview).toBe(0);
    for (const keep of [true, false]) {
      await expect(review(course, id, keep)).rejects.toThrow(/Nobody can act on a report about their own/);
    }
    await expect(db.call(course.owner, "delete_message", { p_message_id: id })).rejects.toThrow(/their own messages/);
    expect((await course.read(course.students[0]!))[0]!.state).toBe("hidden");
  });

  it("work in a small group too, where fewer people can report", async () => {
    const course = await TestClass.make(db, 3);
    const [a, b, c] = course.students as [Student, Student, Student];
    const groupId = await course.openGroup([a, b, c]);
    const id = await course.say(a, "Unkind in private", groupId);
    await report(b, id);
    expect((await course.read(c, groupId))[0]!.state).toBe("shown");
    await db.takeEvents();
    await report(c, id);
    expect((await db.takeEvents()).filter(({ event }) => event === "message")).toHaveLength(3);
    for (const who of [a, b, c]) {
      expect((await course.read(who, groupId))[0]).toMatchObject({ state: "hidden", text: "" });
    }
    // Whoever looks after the class sees that one message, not the chat.
    expect((await settingsOf(course)).reports).toMatchObject([{ messageId: id, inGroup: true }]);
    await review(course, id, false);
    expect((await course.read(c, groupId))[0]!.state).toBe("removed");
  });

  it("need a reason, and someone else's message", async () => {
    const course = await TestClass.make(db, 1);
    const id = await course.say(course.owner, "Hello");
    await expect(report(course.owner, id)).rejects.toThrow(/your own message/);
    await expect(report(course.students[0]!, id, "because")).rejects.toThrow(/Pick what is wrong/);
  });
});

describe("looking after a class", () => {
  it("mutes a person everywhere until it is lifted, and logs it", async () => {
    const course = await TestClass.make(db, 3);
    const [a] = course.students as [Student];
    const groupId = await course.openGroup(course.students);
    const { id, name } = (await course.see(a)).me;
    const act = (fn: string, who = course.owner) => db.call(who, fn, { p_class_id: course.id, p_identity_id: id });
    await expect(act("mute_person", course.students[1])).rejects.toThrow(/Only the person who looks after/);
    await act("mute_person");
    await act("mute_person");
    expect((await course.see(a)).iAmMuted).toBe(true);
    for (const place of [null, groupId]) await expect(course.say(a, "hi", place)).rejects.toThrow(/muted/);
    await expect(course.getLost(a, "being muted")).rejects.toThrow(/muted/);
    expect((await settingsOf(course)).muted).toMatchObject([{ id, name }]);
    await act("unmute_person");
    await course.say(a, "hi");
    expect((await settingsOf(course)).log.map(({ action, about }) => [action, about])).toEqual([
      ["unmute", name],
      ["mute", name],
    ]);
  });

  it("deletes a message for everyone, and the words with it", async () => {
    const course = await TestClass.make(db, 2);
    const [a, b] = course.students as [Student, Student];
    const id = await course.say(a, "Delete me");
    await expect(db.call(b, "delete_message", { p_message_id: id })).rejects.toThrow(/Only the person who looks after/);
    await db.call(course.owner, "delete_message", { p_message_id: id });
    expect(await course.read(b)).toMatchObject([{ id, state: "removed", text: "" }]);
    expect(await db.call(b, "get_message", { p_message_id: id })).toMatchObject({ state: "removed", text: "" });
  });

  it("changes the details, the endings and the places to meet", async () => {
    const course = await TestClass.make(db, 1);
    const save = (who: Student, change: Record<string, unknown> = {}) =>
      db.call(who, "save_class_details", {
        p_class_id: course.id, p_name: "Biology 102", p_room: "", p_meets: "Mondays",
        p_endings: ["unc.edu", "duke.edu"], p_places: ["Davis Library, first floor", " "], ...change,
      });
    await expect(save(course.students[0]!)).rejects.toThrow(/Only the person who made/);
    await expect(save(course.owner, { p_places: [] })).rejects.toThrow(/at least one public place/);
    await expect(save(course.owner, { p_endings: ["yahoo.com"] })).rejects.toThrow(/Anyone can get an address/);
    await save(course.owner);
    expect((await course.see(course.owner)).course).toMatchObject({ name: "Biology 102", room: null, when: "Mondays" });
    expect(await settingsOf(course)).toMatchObject({
      endings: ["duke.edu", "unc.edu"], places: ["Davis Library, first floor"], log: [{ action: "save-details" }],
    });
    await course.join("someone@duke.edu");
  });
});
