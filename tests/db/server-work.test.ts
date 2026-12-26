import { beforeAll, describe, expect, it } from "vitest";
import { TestClass, TestDatabase, type Student } from "./database.ts";

/** What the Edge Functions read and write: who gets an email, and what topics mean. */

let db: TestDatabase;
beforeAll(async () => {
  db = await TestDatabase.start();
});

interface Email {
  id: string;
  to: string;
  classId: string;
  groupId: string;
  meeting: { date: string; time: string; place: string } | null;
  offCode: string;
}

const take = (course: TestClass) => db.callAsServer<Email[]>("take_emails", { p_class_id: course.id });
const sent = (course: TestClass, emails: Email[]) =>
  db.callAsServer("emails_sent", { p_class_id: course.id, p_ids: emails.map(({ id }) => id) });
const addresses = (emails: Email[]) => emails.map(({ to }) => to).sort();
const minuteLater = () => db.rows("update rowmate.emails set taken_at = taken_at - interval '61 seconds'");

describe("the two emails", () => {
  it("go to everyone in a new group once, with nothing about it", async () => {
    const course = await TestClass.make(db, 4);
    const [a, b, c] = course.students as [Student, Student, Student];
    expect(await take(course)).toEqual([]);
    const groupId = await course.suggestGroup([a, b, c]);
    const { topic } = (await course.see(a)).suggestion!;
    const emails = await take(course);
    expect(addresses(emails)).toEqual([a, b, c].map(({ email }) => email).sort());
    for (const email of emails) {
      expect(Object.keys(email).sort()).toEqual(["classId", "groupId", "id", "meeting", "offCode", "to"]);
      expect(email).toMatchObject({ classId: course.id, groupId, meeting: null, offCode: expect.stringMatching(/^[0-9a-f]{20}$/) });
    }
    // Not the words, the class, or anyone's name.
    const all = JSON.stringify(emails);
    expect(all).not.toContain(topic!);
    expect(all).not.toContain("Biology");
    for (const who of [a, b, c]) expect(all).not.toContain((await course.see(who)).me.name);

    await sent(course, emails);
    await minuteLater();
    expect(await take(course)).toEqual([]);
  });

  it("go out again when a meeting is set, with the time and the place", async () => {
    const course = await TestClass.make(db, 3);
    const groupId = await course.openGroup(course.students);
    // Everyone has answered, so nobody needs to hear about the group any more.
    expect(await take(course)).toEqual([]);
    const { id } = (await course.see(course.students[0]!)).groups[0]!.meeting!;
    for (const who of course.students) await db.call(who, "answer_meeting", { p_group_id: groupId, p_meeting_id: id, p_answer: "yes" });
    const emails = await take(course);
    expect(emails).toHaveLength(3);
    expect(emails[0]!.meeting).toEqual({
      date: expect.stringMatching(/^\d{4}-\d\d-\d\d$/), time: expect.stringMatching(/^\d\d:\d\d$/), place: "Library, first floor",
    });
  });

  it("are tried three times, a minute apart, and not after two hours", async () => {
    const course = await TestClass.make(db, 3);
    await course.suggestGroup(course.students);
    const [first, ...others] = await take(course);
    await sent(course, others);
    // Taken and not confirmed yet, so another request doesn't send it twice.
    expect(await take(course)).toEqual([]);
    for (let i = 0; i < 2; i++) {
      await minuteLater();
      expect((await take(course)).map(({ id }) => id)).toEqual([first!.id]);
    }
    await minuteLater();
    expect(await take(course)).toEqual([]);

    const later = await TestClass.make(db, 3);
    await later.suggestGroup(later.students);
    await db.rows("update rowmate.emails set made_at = made_at - interval '121 minutes'");
    expect(await take(later)).toEqual([]);
  });

  it("skip whoever answered in the meantime, and groups that are gone", async () => {
    const course = await TestClass.make(db, 4);
    const [a, b, c, d] = course.students as [Student, Student, Student, Student];
    const groupId = await course.suggestGroup([a, b, c, d]);
    await course.answer(a, groupId, true);
    expect(addresses(await take(course))).toEqual([b, c, d].map(({ email }) => email).sort());
    await minuteLater();
    for (const who of [b, c]) await course.answer(who, groupId, false);
    expect(await take(course)).toEqual([]);
  });

  it("stay under six a day for one person", async () => {
    const course = await TestClass.make(db, 3);
    const [a] = course.students as [Student];
    const groupId = await course.suggestGroup(course.students);
    const [me] = await db.rows<{ id: string }>("select id from rowmate.accounts_in_class where user_id = $1", [a.userId]);
    await db.rows("delete from rowmate.emails where account_id = $1", [me!.id]);
    await db.rows(
      `with others as (
         insert into rowmate.groups (class_id, shared_times) select $1, '{tue-eve}' from generate_series(1, 6) returning id
       )
       insert into rowmate.emails (account_id, group_id, sent_at) select $2, id, now() from others`,
      [course.id, me!.id],
    );
    await db.rows("insert into rowmate.emails (account_id, group_id) values ($1, $2)", [me!.id, groupId]);
    expect(addresses(await take(course))).not.toContain(a.email);
  });

  it("stop with the link in them, and with the switch in the settings", async () => {
    const course = await TestClass.make(db, 3);
    const [a, b, c] = course.students as [Student, Student, Student];
    await course.suggestGroup([a, b, c]);
    const emails = await take(course);
    const code = emails.find(({ to }) => to === a.email)!.offCode;
    // Without signing in. A wrong code gets the same words, whatever is wrong with it.
    await db.call(null, "turn_emails_off", { p_code: code });
    await db.call(null, "turn_emails_off", { p_code: code });
    for (const wrong of ["", "0123456789abcdef0123", null]) {
      await expect(db.call(null, "turn_emails_off", { p_code: wrong })).rejects.toThrow(/This link doesn't work/);
    }
    await db.call(b, "set_emails", { p_on: false });
    expect((await course.see(a)).me.emailsOn).toBe(false);
    expect((await course.see(b)).me.emailsOn).toBe(false);
    expect((await course.see(c)).me.emailsOn).toBe(true);
    await minuteLater();
    expect(addresses(await take(course))).toEqual([c.email]);

    // It counts for every class of that person, and can be turned on again.
    const other = await TestClass.make(db, 0);
    const { link } = await other.see(other.owner);
    await db.call(b, "join_class", { p_link: link, p_kind: "real", p_shown_name: "Bo Example" });
    expect((await other.see(b)).me.emailsOn).toBe(false);
    await db.call(b, "set_emails", { p_on: true });
    expect((await course.see(b)).me.emailsOn).toBe(true);
  });
});

describe("the meaning of topics", () => {
  /** A made-up direction in the model's 384 dimensions. */
  const towards = (...parts: number[]) => JSON.stringify([...parts, ...Array.from({ length: 384 - parts.length }, () => 0)]);
  const current = (course: TestClass, meaning?: string) =>
    db.callAsServer<{ id: string; label: string; lost: number | null; likeness: number | null }[]>("current_topics", {
      p_class_id: course.id, ...(meaning ? { p_meaning: meaning } : {}),
    });
  const save = (course: TestClass, id: string, meaning: string) =>
    db.callAsServer("save_meanings", { p_class_id: course.id, p_meanings: JSON.stringify([{ id, meaning: JSON.parse(meaning) as number[] }]) });

  it("is kept once and compared with what someone types", async () => {
    const course = await TestClass.make(db, 2);
    const [a, b] = course.students as [Student, Student];
    const near = await course.getLost(a, "osmosis");
    const far = await course.getLost(b, "photosynthesis");
    expect((await current(course, towards(1))).map(({ likeness }) => likeness)).toEqual([null, null]);
    await save(course, near, towards(0.8, 0.6));
    await save(course, far, towards(0, 1));
    const found = Object.fromEntries((await current(course, towards(1))).map(({ id, likeness }) => [id, likeness]));
    expect(found[near]).toBeCloseTo(0.8, 5);
    expect(found[far]).toBeCloseTo(0, 5);
    // The first answer stays, so a late one can't change it.
    await save(course, near, towards(0, 1));
    expect((await current(course, towards(1))).find(({ id }) => id === near)!.likeness).toBeCloseTo(0.8, 5);
    expect((await current(course)).map(({ likeness }) => likeness)).toEqual([null, null]);
  });

  it("belongs to one class, and has to come from the right model", async () => {
    const course = await TestClass.make(db, 1);
    const other = await TestClass.make(db, 0);
    const id = await course.getLost(course.students[0]!, "osmosis");
    await save(other, id, towards(1));
    expect((await current(course, towards(1)))[0]!.likeness).toBeNull();
    await expect(save(course, id, "[1, 2, 3]")).rejects.toThrow(/384 dimensions/);
  });

  it("never reaches a browser, and neither does a count under three", async () => {
    const course = await TestClass.make(db, 2);
    const id = await course.getLost(course.students[0]!, "osmosis");
    await save(course, id, towards(1));
    expect(await current(course, towards(1))).toEqual([{ id, label: "osmosis", lost: null, likeness: 1 }]);
    for (const who of [course.owner, course.students[1]!]) {
      expect(JSON.stringify(await course.see(who))).not.toMatch(/likeness|meaning|osmosis/);
    }
  });
});
