import { beforeAll, describe, expect, it } from "vitest";
import { TestClass, TestDatabase, type Student } from "./database.ts";

/** Groups that a student can join without being asked. */

let db: TestDatabase;
beforeAll(async () => {
  db = await TestDatabase.start();
});

const joinGroup = (who: Student, groupId: string) => db.call<boolean>(who, "join_open_group", { p_group_id: groupId });
const listOf = async (course: TestClass, who: Student) => (await course.see(who)).openGroups;
const block = async (course: TestClass, who: Student, whom: Student, name = "block_person") =>
  db.call(who, name, { p_class_id: course.id, p_identity_id: await course.nameOf(whom) });

describe("the list of open groups", () => {
  it("says what a group is about and how many are in it, and never who", async () => {
    const course = await TestClass.make(db, 4);
    const [a, b, c, d] = course.students as [Student, Student, Student, Student];
    const groupId = await course.openGroup([a, b, c]);
    const [group, ...others] = await listOf(course, d);
    expect(others).toEqual([]);
    expect(group).toEqual({
      id: groupId, topic: expect.stringMatching(/^topic /), taken: 3, sharedTimes: ["tue-eve", "wed-day"],
      someoneGetsIt: false, meets: null,
    });
    expect(await listOf(course, course.owner)).toEqual([group]);
    // Members have it on the screen already.
    for (const who of [a, b, c]) expect(await listOf(course, who)).toEqual([]);
  });

  it("has no groups that are still gathering, full, or on first-name terms", async () => {
    const course = await TestClass.make(db, 8);
    const [a, b, c, held, d, e, f, reader] = course.students as [
      Student, Student, Student, Student, Student, Student, Student, Student,
    ];
    const groupId = await course.suggestGroup([a, b, c, held]);
    for (const who of [a, b]) await course.answer(who, groupId, true);
    expect(await listOf(course, reader)).toEqual([]);
    await course.answer(c, groupId, true);
    // Open with three, and the fourth seat is kept for whoever was asked.
    expect(await listOf(course, reader)).toEqual([]);
    expect(await joinGroup(reader, groupId)).toBe(false);
    await course.answer(held, groupId, false);
    expect(await listOf(course, reader)).toMatchObject([{ id: groupId, taken: 3 }]);

    const second = await course.openGroup([d, e, f]);
    expect(await listOf(course, reader)).toHaveLength(2);
    for (const who of [d, e, f]) await db.call(who, "agree_to_names", { p_group_id: second, p_real_name: "Some One" });
    expect((await listOf(course, reader)).map(({ id }) => id)).toEqual([groupId]);
    expect(await joinGroup(reader, second)).toBe(false);

    expect(await joinGroup(reader, groupId)).toBe(true);
    expect(await listOf(course, d)).toEqual([]);
    expect(await joinGroup(d, groupId)).toBe(false);
  });

  it("shows only groups that meet when the student is free, once they said when that is", async () => {
    const course = await TestClass.make(db, 5);
    const [a, b, c, d, e] = course.students as [Student, Student, Student, Student, Student];
    await course.openGroup([a, b, c]);
    await course.freeAt(d, "tue-eve", "fri-day");
    expect(await listOf(course, d)).toMatchObject([{ sharedTimes: ["tue-eve"] }]);
    expect(await listOf(course, e)).toMatchObject([{ sharedTimes: ["tue-eve", "wed-day"] }]);
    await course.freeAt(e, "mon-day");
    expect(await listOf(course, e)).toEqual([]);
  });

  it("tells the class when it changes, with nothing in the event", async () => {
    const course = await TestClass.make(db, 5);
    const [a, b, c, d, e] = course.students as [Student, Student, Student, Student, Student];
    const groupId = await course.suggestGroup([a, b, c]);
    for (const who of [a, b]) await course.answer(who, groupId, true);
    await db.takeEvents();
    const forClass = { topic: `class:${course.id}`, event: "class", payload: {} };
    await course.answer(c, groupId, true);
    expect(await db.takeEvents()).toContainEqual(forClass);
    await joinGroup(d, groupId);
    expect(await db.takeEvents()).toContainEqual(forClass);
    await joinGroup(e, groupId);
    expect(await db.takeEvents()).toEqual([]);
  });

  it("lets go of groups after two weeks, and of topics that were taken down", async () => {
    const course = await TestClass.make(db, 7);
    const [a, b, c, d, e, f, reader] = course.students as [Student, Student, Student, Student, Student, Student, Student];
    const old = await course.openGroup([a, b, c]);
    await db.rows("update rowmate.groups set opened_at = now() - interval '15 days' where id = $1", [old]);
    expect(await listOf(course, reader)).toEqual([]);
    const second = await course.openGroup([d, e, f]);
    expect(await listOf(course, reader)).toHaveLength(1);
    await db.rows(
      "update rowmate.topics set taken_down_at = now() where id = (select topic_id from rowmate.groups where id = $1)", [second],
    );
    expect(await listOf(course, reader)).toEqual([]);
  });
});

describe("joining an open group", () => {
  it("puts the student in, says so in its chat, and shows nothing written before", async () => {
    const course = await TestClass.make(db, 5);
    const [a, b, c, d, e] = course.students as [Student, Student, Student, Student, Student];
    const groupId = await course.openGroup([a, b, c]);
    const before = await course.say(a, "Just the three of us", groupId);
    await course.tap(d, "gets", (await db.rows<{ topic_id: string }>("select topic_id from rowmate.groups where id = $1", [groupId]))[0]!.topic_id);
    expect(await joinGroup(d, groupId)).toBe(true);
    const after = await course.say(a, "Welcome", groupId);

    const seen = await course.see(d);
    expect(seen.groups).toMatchObject([{ id: groupId, status: "open" }]);
    expect(seen.groups[0]!.seats).toHaveLength(4);
    expect(seen.groups[0]!.seats.find(({ isMe }) => isMe)!.getsIt).toBe(true);
    // Found a group, so they are off the list for this topic.
    expect(seen.taps.gets).toBeNull();

    const { id: newName } = seen.me;
    expect((await course.read(a, groupId)).map(({ state, author }) => [state, author.id === newName])).toEqual([
      ["shown", false],
      ["joined", true],
      ["shown", false],
    ]);
    expect((await course.read(d, groupId)).map(({ state }) => state)).toEqual(["joined", "shown"]);
    const get = (args: object) => db.call(d, "get_messages", { p_class_id: course.id, p_chat_id: groupId, ...args });
    expect(await get({ p_before: before })).toEqual({ hasMore: false, messages: [] });
    expect(JSON.stringify(await get({ p_before: after }))).not.toContain("Just the three");
    await expect(db.call(d, "get_message", { p_message_id: before })).rejects.toThrow(/isn't here/);
    await expect(db.call(d, "report_message", { p_message_id: before, p_reason: "mean" })).rejects.toThrow(/isn't here/);
    await course.say(d, "Hi everyone", groupId);
    await expect(course.read(e, groupId)).rejects.toThrow(/isn't here/);
  });

  it("is a yes to the meeting that the list showed", async () => {
    const course = await TestClass.make(db, 4);
    const [a, b, c, d] = course.students as [Student, Student, Student, Student];
    const groupId = await course.openGroup([a, b, c]);
    const { id, option } = (await course.see(a)).groups[0]!.meeting!;
    for (const who of [a, b, c]) await db.call(who, "answer_meeting", { p_group_id: groupId, p_meeting_id: id, p_answer: "yes" });

    const [listed] = await listOf(course, d);
    expect(listed!.meets).toEqual({ date: expect.stringMatching(/^\d{4}-\d\d-\d\d$/), time: option.time });
    // The place is for the people who go there.
    expect(JSON.stringify(listed)).not.toContain("Library");

    // Whoever can't make that time doesn't get to see the group.
    const slot = (await db.rows<{ slot: string }>("select slot from rowmate.meetings where id = $1", [id]))[0]!.slot;
    await course.freeAt(d, slot === "tue-eve" ? "wed-day" : "tue-eve");
    expect(await listOf(course, d)).toEqual([]);
    await course.freeAt(d, "tue-eve", "wed-day");

    expect(await joinGroup(d, groupId)).toBe(true);
    for (const who of [a, d]) {
      expect((await course.see(who)).groups[0]!.meeting).toMatchObject({ id, isSet: true, option: { place: "Library, first floor" } });
    }
  });

  it("moves an open question about the time to one that suits everyone", async () => {
    const course = await TestClass.make(db, 4);
    const [a, b, c, d] = course.students as [Student, Student, Student, Student];
    const groupId = await course.openGroup([a, b, c]);
    const [now] = await db.rows<{ slot: "tue-eve" | "wed-day" }>("select slot from rowmate.meetings where group_id = $1", [groupId]);
    const other = now!.slot === "tue-eve" ? "wed-day" : "tue-eve";
    await course.freeAt(d, other);
    expect(await joinGroup(d, groupId)).toBe(true);
    const rounds = await db.rows("select slot, round from rowmate.meetings where group_id = $1 order by round", [groupId]);
    expect(rounds).toEqual([{ slot: now!.slot, round: 0 }, { slot: other, round: 1 }]);
    expect((await db.rows("select shared_times from rowmate.groups where id = $1", [groupId]))[0]).toEqual({ shared_times: [other] });
  });

  it("asks the others about names again, without saying how far they were", async () => {
    const course = await TestClass.make(db, 4);
    const [a, b, c, d] = course.students as [Student, Student, Student, Student];
    const groupId = await course.openGroup([a, b, c]);
    const agree = (who: Student) => db.call(who, "agree_to_names", { p_group_id: groupId, p_real_name: "Some One" });
    await agree(a);
    await agree(b);
    await joinGroup(d, groupId);
    expect((await course.see(a)).groups[0]!.names).toEqual({ shown: false, iAgreed: false });
    // Neither the last of the old members nor the new one can open the others' names alone.
    await agree(c);
    await agree(d);
    for (const who of [a, d]) {
      const [group] = (await course.see(who)).groups;
      expect(group!.names.shown).toBe(false);
      expect(group!.seats.every(({ realName }) => realName === null)).toBe(true);
    }
  });

  it("works after saying no, and not after leaving", async () => {
    const course = await TestClass.make(db, 4);
    const [a, b, c, d] = course.students as [Student, Student, Student, Student];
    const groupId = await course.suggestGroup([a, b, c, d]);
    for (const who of [a, b, c]) await course.answer(who, groupId, true);
    await course.answer(d, groupId, false);
    expect(await joinGroup(d, groupId)).toBe(true);
    // One seat each, however they came in.
    expect(await db.rows("select answer from rowmate.group_members where group_id = $1", [groupId])).toHaveLength(4);
    expect(await joinGroup(d, groupId)).toBe(false);
    await db.call(d, "leave_group", { p_group_id: groupId });
    expect(await listOf(course, d)).toEqual([]);
    expect(await joinGroup(d, groupId)).toBe(false);
  });

  it("is for one group per topic", async () => {
    const course = await TestClass.make(db, 7);
    const [a, b, c, d, e, f, g] = course.students as [Student, Student, Student, Student, Student, Student, Student];
    for (const who of [a, b, c, d, e, f]) {
      await course.tap(who, "first-day");
      await course.freeAt(who, "fri-day");
    }
    await course.match();
    for (const who of [a, b, c, d, e, f]) await course.answer(who, (await course.see(who)).suggestion!.id, true);
    expect(await listOf(course, a)).toEqual([]);
    const list = await listOf(course, g);
    expect(list.map(({ topic, taken }) => [topic, taken])).toEqual([[null, 3], [null, 3]]);
    expect(await joinGroup(g, list[0]!.id)).toBe(true);
    expect(await listOf(course, g)).toEqual([]);
    expect(await joinGroup(g, list[1]!.id)).toBe(false);
  });

  it("isn't for someone who is muted", async () => {
    const course = await TestClass.make(db, 4);
    const [a, b, c, d] = course.students as [Student, Student, Student, Student];
    const groupId = await course.openGroup([a, b, c]);
    await db.call(course.owner, "mute_person", { p_class_id: course.id, p_identity_id: await course.nameOf(d) });
    expect(await listOf(course, d)).toEqual([]);
    await expect(joinGroup(d, groupId)).rejects.toThrow(/muted/);
  });
});

describe("a block and open groups", () => {
  it("never puts the two people together, and answers like a full group", async () => {
    const course = await TestClass.make(db, 5);
    const [a, b, c, blocker, blocked] = course.students as [Student, Student, Student, Student, Student];
    const groupId = await course.openGroup([a, b, c]);
    await block(course, blocker, a);
    await block(course, b, blocked);
    for (const who of [blocker, blocked]) {
      // The list looks as it did, so it can't be used to find out who is in there.
      expect(await listOf(course, who)).toMatchObject([{ id: groupId, taken: 3 }]);
      expect(await joinGroup(who, groupId)).toBe(false);
      expect((await course.see(who)).groups).toEqual([]);
      expect(await listOf(course, who)).toEqual([]);
    }
    expect((await course.see(a)).groups[0]!.seats).toHaveLength(3);
  });

  it("can't be used to find out that two names are the same person", async () => {
    const course = await TestClass.make(db, 5);
    const [target, b, c, curious] = course.students as [Student, Student, Student, Student];
    const nickname = await course.nameOf(target);
    const groupId = await course.openGroup([target, b, c]);
    await course.switchName(target, "Tara Example");
    const realName = await course.nameOf(target);
    const list = await listOf(course, curious);
    const act = (name: string, id: string) => db.call(curious, name, { p_class_id: course.id, p_identity_id: id });

    for (const id of [nickname, realName]) {
      await act("block_person", id);
      expect(await listOf(course, curious)).toEqual(list);
      await act("unblock_person", id);
      expect(await listOf(course, curious)).toEqual(list);
    }
    // Trying the door works once. After that it stays shut, whoever is blocked.
    await act("block_person", nickname);
    expect(await joinGroup(curious, groupId)).toBe(false);
    await act("unblock_person", nickname);
    expect(await joinGroup(curious, groupId)).toBe(false);
    await act("block_person", realName);
    expect(await joinGroup(curious, groupId)).toBe(false);
  });
});
