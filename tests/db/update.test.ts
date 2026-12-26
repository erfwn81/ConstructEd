import { expect, it } from "vitest";
import { TestDatabase, type Page, type Settings, type Snapshot } from "./database.ts";

/** A class from before helpers, teachers and private messages goes through the later migrations. */

it("keeps everything a class already has when the database is updated", async () => {
  const db = await TestDatabase.start({ before: "20261226" });
  const owner = await db.signUp();
  const classId = await db.call<string>(owner, "make_class", {
    p_name: "Biology 101", p_room: null, p_meets: null, p_time_zone: "America/New_York", p_endings: ["unc.edu"],
    p_kind: "nickname", p_shown_name: "Quiet Heron",
  });
  const { link } = await db.call<Snapshot>(owner, "get_class", { p_class_id: classId });
  const students = await Promise.all([db.signUp(), db.signUp(), db.signUp()]);
  for (const [i, who] of students.entries()) {
    await db.call(who, "join_class", { p_link: link, p_kind: "real", p_shown_name: `Student ${"ABC"[i]}` });
    await db.call(who, "tap", { p_class_id: classId, p_kind: "first-day" });
    await db.call(who, "save_free_times", { p_class_id: classId, p_times: ["tue-eve"] });
  }
  const accounts = await db.rows<{ id: string }>("select id from rowmate.accounts_in_class where role = 'student'");
  await db.callAsServer("save_groups", {
    p_class_id: classId, p_groups: JSON.stringify([{ topicId: null, memberIds: accounts.map(({ id }) => id) }]),
  });
  const { suggestion } = await db.call<Snapshot>(students[0]!, "get_class", { p_class_id: classId });
  for (const who of students) await db.call(who, "answer_suggestion", { p_group_id: suggestion!.id, p_accept: true });
  await db.call(students[0]!, "send_message", { p_class_id: classId, p_text: "Hello class" });
  await db.call(students[1]!, "send_message", { p_class_id: classId, p_text: "Hello group", p_group_id: suggestion!.id });
  await db.call(owner, "pause_chat", { p_class_id: classId, p_minutes: null });

  await db.migrate("20261226");

  const read = (chatId: string | null) =>
    db.call<Page>(students[2]!, "get_messages", { p_class_id: classId, p_chat_id: chatId });
  expect((await read(null)).messages).toMatchObject([{ state: "shown", text: "Hello class" }]);
  expect((await read(suggestion!.id)).messages).toMatchObject([{ state: "shown", text: "Hello group" }]);
  expect(await db.call(students[2]!, "get_class", { p_class_id: classId })).toMatchObject({
    course: { people: 4 }, groups: [{ id: suggestion!.id, status: "open" }],
    me: { tags: [], emailsOn: true, privateIsOn: true }, openGroups: [], privateChats: [],
  });
  // The owner, who isn't in the group, now finds it on the list.
  expect(await db.call(owner, "get_class", { p_class_id: classId })).toMatchObject({
    role: "owner", link, openGroups: [{ id: suggestion!.id, taken: 3 }],
  });
  const { log } = await db.call<Settings>(owner, "get_class_settings", { p_class_id: classId });
  expect(log).toMatchObject([{ by: "you", helper: null, action: "resume-chat" }]);
  // Nobody gets an email about something from before.
  expect(await db.callAsServer("take_emails", { p_class_id: classId })).toEqual([]);
});
