import { beforeAll, describe, expect, it } from "vitest";
import { TestClass, TestDatabase, type Student } from "./database.ts";

let db: TestDatabase;
beforeAll(async () => {
  db = await TestDatabase.start();
});

describe("the three buttons", () => {
  it("last until they are cleared, or a day", async () => {
    const course = await TestClass.make(db, 4);
    const [a, b, c, reader] = course.students as [Student, Student, Student, Student];
    const topicId = await course.getLost(a, "osmosis");
    await course.tap(b, "lost", topicId);
    await course.tap(c, "lost", topicId);
    expect((await course.see(reader)).topics).toMatchObject([{ lost: 3 }]);
    await course.passMinutes(24 * 60 - 1);
    expect((await course.see(reader)).topics).toMatchObject([{ lost: 3 }]);
    await course.passMinutes(2);
    expect((await course.see(reader)).topics).toEqual([]);
    expect((await course.see(a)).taps.lost).toBeNull();
  });

  it("never merge two topics, but ask about the very same words", async () => {
    const course = await TestClass.make(db, 3);
    const [a, b, c] = course.students as [Student, Student, Student];
    await course.getLost(a, "osmosis");
    await course.getLost(b, "osmosis and diffusion");
    await expect(course.getLost(c, "Osmosis")).rejects.toThrow(/wrote exactly that/);
    expect(await db.callAsServer("current_topics", { p_class_id: course.id })).toHaveLength(2);
  });

  it("move a person from one topic to another, and from lost to helping", async () => {
    const course = await TestClass.make(db, 1);
    const [a] = course.students as [Student];
    const first = await course.getLost(a, "osmosis");
    const second = await course.getLost(a, "mitosis");
    expect((await course.see(a)).taps.lost).toEqual({ topicId: second, label: "mitosis" });
    await course.tap(a, "gets", first);
    await course.tap(a, "gets", second);
    expect((await course.see(a)).taps).toMatchObject({ lost: null, gets: { topicId: second } });
  });

  it("check new words like a message, and limit how many one person adds", async () => {
    const course = await TestClass.make(db, 1);
    const [a] = course.students as [Student];
    await expect(course.getLost(a, "")).rejects.toThrow(/Say what lost you/);
    await expect(course.getLost(a, "this shit")).rejects.toThrow(/doesn't allow/);
    await expect(course.getLost(a, "see notes.com")).rejects.toThrow(/links/);
    for (let i = 0; i < 10; i++) await course.getLost(a, `topic ${i}`);
    await expect(course.getLost(a, "one more")).rejects.toThrow(/lot of new topics/);
  });
});

describe("a topic that breaks the rules", () => {
  const report = (who: Student, topicId: string) => db.call(who, "report_topic", { p_topic_id: topicId });

  it("comes down after three reports, and can't be posted again", async () => {
    const course = await TestClass.make(db, 6);
    const [a, b, c, ...readers] = course.students as [Student, Student, Student, ...Student[]];
    const topicId = await course.getLost(a, "why Sam smells");
    for (const who of [b, c]) await course.tap(who, "lost", topicId);
    await report(readers[0]!, topicId);
    await report(readers[0]!, topicId);
    await report(readers[1]!, topicId);
    expect((await course.see(a)).topics).toHaveLength(1);
    // Whoever reported it doesn't have to look at it any longer.
    expect((await course.see(readers[1]!)).topics).toEqual([]);
    await db.takeEvents();
    await report(readers[2]!, topicId);
    expect(await course.see(a)).toMatchObject({ topics: [], taps: { lost: null } });
    expect(await db.takeEvents()).toEqual([{ topic: `class:${course.id}`, event: "class", payload: {} }]);
    expect(await db.callAsServer("current_topics", { p_class_id: course.id })).toEqual([]);
    await expect(course.tap(a, "lost", topicId)).rejects.toThrow(/That one is gone/);
    await expect(course.getLost(a, "Why Sam smells")).rejects.toThrow(/taken down/);
  });

  it("comes down at once for the person who looks after the class, and is logged", async () => {
    const course = await TestClass.make(db, 1);
    const topicId = await course.getLost(course.students[0]!, "why Sam smells");
    await report(course.owner, topicId);
    expect(await db.callAsServer("current_topics", { p_class_id: course.id })).toEqual([]);
    const { log } = await db.call<{ log: object[] }>(course.owner, "get_class_settings", { p_class_id: course.id });
    expect(log).toMatchObject([{ by: "you", action: "take-down-topic", about: null, detail: null }]);
  });
});

describe("matching", () => {
  it("puts someone who gets it with people who are lost", async () => {
    const course = await TestClass.make(db, 4);
    const groupId = await course.suggestGroup(course.students, { helper: true });
    const { suggestion, topics } = await course.see(course.students[0]!);
    expect(suggestion).toMatchObject({ id: groupId, sharedTimes: ["tue-eve", "wed-day"] });
    expect(suggestion!.seats.filter((seat) => seat.getsIt)).toHaveLength(1);
    expect(suggestion!.seats.filter((seat) => seat.isMe)).toHaveLength(1);
    // Still lost until the group opens.
    expect(topics).toMatchObject([{ lost: 3 }]);
  });

  it("holds out two minutes for a helper, then forms the group anyway", async () => {
    const course = await TestClass.make(db, 3);
    const topicId = await course.getLost(course.students[0]!, "osmosis");
    for (const who of course.students) {
      await course.tap(who, "lost", topicId);
      await course.freeAt(who, "mon-day");
    }
    const early = await course.match();
    expect(early.saved).toBe(0);
    expect(early.input.lookAgainInMs).toBeGreaterThan(110_000);
    await course.passMinutes(2);
    const late = await course.match();
    expect(late).toMatchObject({ saved: 1, skipped: 0, input: { lookAgainInMs: null } });
    expect((await course.see(course.students[0]!)).suggestion!.seats.some((seat) => seat.getsIt)).toBe(false);
  });

  it("makes first-day groups, and never puts one person in two suggestions", async () => {
    const course = await TestClass.make(db, 7);
    for (const who of course.students) {
      await course.tap(who, "first-day");
      await course.freeAt(who, "fri-day");
    }
    expect((await course.see(course.owner)).firstDay).toBe(7);
    expect((await course.match()).saved).toBe(2);
    expect((await course.match()).saved).toBe(0);
    const seats = await db.rows("select account_id from rowmate.group_members m join rowmate.groups g on g.id = m.group_id where g.class_id = $1", [course.id]);
    expect(new Set(seats.map((seat) => seat.account_id)).size).toBe(7);
  });

  it("never seats two people together when either blocked the other", async () => {
    const course = await TestClass.make(db, 3);
    const [a, b, c] = course.students as [Student, Student, Student];
    await db.call(b, "block_person", { p_class_id: course.id, p_identity_id: (await course.see(a)).me.id });
    for (const who of [a, b, c]) {
      await course.tap(who, "first-day");
      await course.freeAt(who, "fri-day");
    }
    expect((await course.match()).saved).toBe(0);
    // Even a server with a bug in its matching can't save that group.
    const [ids] = await db.rows<{ ids: string[] }>(
      "select array_agg(id) as ids from rowmate.accounts_in_class where class_id = $1 and role = 'student'", [course.id],
    );
    const forced = JSON.stringify([{ topicId: null, memberIds: ids!.ids }]);
    expect(await db.callAsServer("save_groups", { p_class_id: course.id, p_groups: forced })).toEqual({ saved: 0, skipped: 1 });
    await db.call(b, "unblock_person", { p_class_id: course.id, p_identity_id: (await course.see(a)).me.id });
    expect((await course.match()).saved).toBe(1);
  });

  it("checks every group again before saving it", async () => {
    const course = await TestClass.make(db, 5);
    const other = await TestClass.make(db, 1);
    const accountOf = async (who: Student) =>
      (await db.rows<{ id: string }>("select id from rowmate.accounts_in_class where user_id = $1", [who.userId]))[0]!.id;
    const [a, b, c, noTap, noTime] = course.students as [Student, Student, Student, Student, Student];
    for (const who of [a, b, c, noTime]) await course.tap(who, "first-day");
    for (const who of [a, b, c, noTap]) await course.freeAt(who, "fri-day");
    await other.tap(other.students[0]!, "first-day");
    await other.freeAt(other.students[0]!, "fri-day");

    const save = async (members: Student[], topicId: string | null = null) =>
      db.callAsServer("save_groups", {
        p_class_id: course.id,
        p_groups: JSON.stringify([{ topicId, memberIds: await Promise.all(members.map(accountOf)) }]),
      });
    const refused = { saved: 0, skipped: 1 };
    expect(await save([a, b])).toEqual(refused);
    expect(await save([a, b, b])).toEqual(refused);
    expect(await save([a, b, noTap])).toEqual(refused);
    expect(await save([a, b, noTime])).toEqual(refused);
    expect(await save([a, b, other.students[0]!])).toEqual(refused);
    expect(await save([a, b, c], crypto.randomUUID())).toEqual(refused);
    expect(await save([a, b, c])).toEqual({ saved: 1, skipped: 0 });
    expect(await save([a, b, c])).toEqual(refused);
  });
});

describe("a suggested group", () => {
  it("opens once three are in, takes their taps, and lets the fourth join later", async () => {
    const course = await TestClass.make(db, 4);
    const [a, b, c, late] = course.students as [Student, Student, Student, Student];
    const groupId = await course.suggestGroup([a, b, c, late]);
    await course.answer(a, groupId, true);
    expect((await course.see(a)).groups).toMatchObject([{ id: groupId, status: "gathering", meeting: null }]);
    await course.answer(b, groupId, true);
    await course.answer(c, groupId, true);
    const opened = await course.see(a);
    expect(opened.groups).toMatchObject([{ status: "open", meeting: { isSet: false, iSaidYes: false } }]);
    expect(opened.groups[0]!.seats).toHaveLength(3);
    expect(opened.taps.lost).toBeNull();
    expect(opened.topics).toEqual([]);

    expect((await course.see(late)).suggestion!.seats).toHaveLength(4);
    await course.answer(late, groupId, true);
    expect((await course.see(a)).groups[0]!.seats).toHaveLength(4);
    expect((await course.see(late)).taps.lost).toBeNull();
  });

  it("doesn't let the fourth in after names are shown", async () => {
    const course = await TestClass.make(db, 4);
    const [a, b, c, late] = course.students as [Student, Student, Student, Student];
    const groupId = await course.suggestGroup([a, b, c, late]);
    for (const who of [a, b, c]) await course.answer(who, groupId, true);
    for (const who of [a, b, c]) await db.call(who, "agree_to_names", { p_group_id: groupId, p_real_name: "Some One" });
    expect((await course.see(a)).groups[0]!.names.shown).toBe(true);
    expect((await course.see(late)).suggestion).toBeNull();
    await expect(course.answer(late, groupId, true)).rejects.toThrow(/no longer waiting/);
  });

  it("closes when three can't be reached, and isn't offered again", async () => {
    const course = await TestClass.make(db, 3);
    const [a, b, c] = course.students as [Student, Student, Student];
    const groupId = await course.suggestGroup([a, b, c]);
    await course.answer(a, groupId, true);
    await course.answer(b, groupId, false);
    for (const who of [a, b, c]) {
      const seen = await course.see(who);
      expect([seen.suggestion, seen.groups]).toEqual([null, []]);
      // Everyone stays on the list.
      expect(seen.taps.lost).not.toBeNull();
    }
    expect((await course.match()).saved).toBe(0);
    const topicId = (await course.see(a)).taps.lost!.topicId;
    const fourth = await course.join();
    await course.tap(fourth, "lost", topicId);
    await course.freeAt(fourth, "tue-eve");
    expect((await course.match()).saved).toBe(1);
  });

  it("runs out after twelve hours and stops looking for whoever never answered", async () => {
    const course = await TestClass.make(db, 3);
    const [a, b, c] = course.students as [Student, Student, Student];
    const groupId = await course.suggestGroup([a, b, c]);
    await course.answer(a, groupId, true);
    await db.rows("update rowmate.groups set answer_by = now() - interval '1 minute' where id = $1", [groupId]);
    expect((await course.see(b)).suggestion).toBeNull();
    expect((await course.see(a)).groups).toEqual([]);
    await expect(course.answer(b, groupId, true)).rejects.toThrow(/no longer waiting/);
    await course.match();
    expect((await course.see(a)).taps.lost).not.toBeNull();
    expect((await course.see(b)).taps.lost).toBeNull();
    expect((await course.see(c)).taps.lost).toBeNull();
  });
});

describe("an open group", () => {
  const meetingOf = async (course: TestClass, who: Student) => (await course.see(who)).groups[0]!.meeting!;

  it("sets a meeting when everyone says yes, and offers another when one asks", async () => {
    const course = await TestClass.make(db, 3);
    const [a, b, c] = course.students as [Student, Student, Student];
    const groupId = await course.openGroup([a, b, c]);
    const answer = (who: Student, id: string, p_answer: string) =>
      db.call(who, "answer_meeting", { p_group_id: groupId, p_meeting_id: id, p_answer });
    const first = await meetingOf(course, a);
    expect(first.option.place).toBe("Library, first floor");
    expect(first.option.time).toMatch(/^\d\d:\d\d$/);
    await answer(a, first.id, "yes");
    await answer(b, first.id, "another");

    const second = await meetingOf(course, a);
    expect(second.id).not.toBe(first.id);
    expect(second.iSaidYes).toBe(false);
    await expect(answer(c, first.id, "yes")).rejects.toThrow(/changed while you were answering/);
    for (const who of [a, b]) await answer(who, second.id, "yes");
    expect((await meetingOf(course, a)).isSet).toBe(false);
    await answer(c, second.id, "yes");
    expect(await meetingOf(course, a)).toMatchObject({ isSet: true, isOver: false });
    await expect(answer(a, second.id, "another")).rejects.toThrow(/changed while you were answering/);

    // After it has happened, the group can plan the next one.
    await db.rows("update rowmate.meetings set meets_on = current_date - 3 where id = $1", [second.id]);
    expect((await meetingOf(course, a)).isOver).toBe(true);
    await answer(a, second.id, "another");
    expect(await meetingOf(course, a)).toMatchObject({ isSet: false, isOver: false });
  });

  it("asks for real names and nothing else", async () => {
    const course = await TestClass.make(db, 3);
    const groupId = await course.openGroup(course.students);
    const agree = (name: string) => db.call(course.students[0]!, "agree_to_names", { p_group_id: groupId, p_real_name: name });
    await expect(agree("  ")).rejects.toThrow(/Type your name/);
    await expect(agree("Quiet Heron")).rejects.toThrow(/is a nickname/);
    await agree("  Ann   Lee ");
    expect((await course.see(course.students[0]!)).me.realName).toBe("Ann Lee");
  });

  it("can be left, and goes on while two are in it", async () => {
    const course = await TestClass.make(db, 3);
    const [a, b, c] = course.students as [Student, Student, Student];
    const groupId = await course.openGroup([a, b, c]);
    await db.call(a, "leave_group", { p_group_id: groupId });
    expect((await course.see(a)).groups).toEqual([]);
    expect((await course.see(b)).groups[0]!.seats).toHaveLength(2);
    await course.say(b, "still here", groupId);
    await expect(course.say(a, "me too", groupId)).rejects.toThrow(/isn't here/);
    await db.call(b, "leave_group", { p_group_id: groupId });
    expect((await course.see(c)).groups).toEqual([]);
    // They can look for a new one.
    await course.getLost(a, "osmosis");
  });
});
