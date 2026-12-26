import { beforeAll, describe, expect, it } from "vitest";
import { MAJOR_LENGTH, OTHER_TAGS, YEARS } from "../../src/core/tags.ts";
import { TestClass, TestDatabase, type Page, type Student } from "./database.ts";

/** Helpers, teachers, tags, and switching to a real name. */

let db: TestDatabase;
beforeAll(async () => {
  db = await TestDatabase.start();
});

describe("a helper", () => {
  it("is asked by the owner, and helps only after saying yes", async () => {
    const course = await TestClass.make(db, 3);
    const [a, b] = course.students as [Student, Student];
    const about = { p_class_id: course.id, p_identity_id: await course.nameOf(a) };
    const message = await course.say(b, "Rude words");
    await expect(db.call(b, "ask_to_help", about)).rejects.toThrow(/Only the person who made/);

    const both = [course.owner, a].map(({ userId }) => `person:${userId}`).sort();
    const told = async () => (await db.takeEvents()).map(({ topic }) => topic).sort();
    await told();
    await db.call(course.owner, "ask_to_help", about);
    expect(await told()).toEqual(both);
    expect(await course.see(a)).toMatchObject({ helping: [{ id: about.p_identity_id, accepted: false }], reportsToReview: null });
    await expect(db.call(a, "delete_message", { p_message_id: message })).rejects.toThrow(/Only the person who looks after/);
    await expect(course.settings(a)).rejects.toThrow(/Only the person who looks after/);
    // Nobody can answer for someone else.
    await expect(db.call(b, "answer_help_request", { ...about, p_accept: true })).rejects.toThrow(/Nobody is asking you/);

    await db.call(a, "answer_help_request", { ...about, p_accept: true });
    expect(await told()).toEqual(both);
    expect(await course.see(a)).toMatchObject({ helping: [{ accepted: true }], reportsToReview: 0 });
    await db.call(a, "delete_message", { p_message_id: message });
    await db.call(a, "pause_chat", { p_class_id: course.id, p_minutes: 5 });
    await db.call(a, "pause_chat", { p_class_id: course.id, p_minutes: null });
    await db.call(a, "mute_person", { p_class_id: course.id, p_identity_id: await course.nameOf(b) });
    expect((await course.read(b))[0]!.state).toBe("removed");
  });

  it("is told about reports, and settles them unless they are about their own words", async () => {
    const course = await TestClass.make(db, 5);
    const [helper, author, ...readers] = course.students as [Student, Student, ...Student[]];
    await course.addHelper(helper);
    const theirs = await course.say(author, "Something unkind");
    const own = await course.say(helper, "The helper is unkind");
    const both = [course.owner, helper].map(({ userId }) => ({ topic: `person:${userId}`, event: "class", payload: {} }));
    await db.takeEvents();
    await db.call(readers[0]!, "report_message", { p_message_id: theirs, p_reason: "mean" });
    const events = await db.takeEvents();
    expect(events).toHaveLength(2);
    expect(events).toEqual(expect.arrayContaining(both));
    await db.call(readers[0]!, "report_message", { p_message_id: own, p_reason: "mean" });
    expect((await course.settings(helper)).reports).toMatchObject([{ messageId: theirs }]);
    expect((await course.settings()).reports).toHaveLength(2);
    await expect(db.call(helper, "review_message", { p_message_id: own, p_keep: true })).rejects.toThrow(/Nobody can act/);
    await expect(db.call(helper, "delete_message", { p_message_id: own })).rejects.toThrow(/their own messages/);
    await db.takeEvents();
    await db.call(helper, "review_message", { p_message_id: theirs, p_keep: false });
    expect((await course.read(readers[1]!))[0]!.state).toBe("removed");
    // The owner sees right away that it is settled.
    expect(await db.takeEvents()).toEqual(expect.arrayContaining(both));
  });

  it("can't do what only the owner can, or see the owner's part of the settings", async () => {
    const course = await TestClass.make(db, 2);
    const [helper, other] = course.students as [Student, Student];
    await course.addHelper(helper);
    await course.invite("lee@unc.edu");
    const one = { p_class_id: course.id, p_identity_id: await course.nameOf(other) };
    const attempts: [string, Record<string, unknown>][] = [
      ["replace_link", { p_class_id: course.id }],
      ["set_class_chat", { p_class_id: course.id, p_on: false }],
      ["ask_to_help", one],
      ["remove_helper", one],
      ["invite_teacher", { p_class_id: course.id, p_email: "eve@unc.edu" }],
      ["cancel_invitation", { p_class_id: course.id, p_invitation_id: one.p_identity_id }],
      ["remove_teacher", one],
      ["save_class_details", { p_class_id: course.id, p_name: "Mine now", p_room: null, p_meets: null, p_endings: ["unc.edu"], p_places: ["Here"] }],
    ];
    for (const [name, args] of attempts) {
      await expect(db.call(helper, name, args), name).rejects.toThrow(/Only the person who made this class/);
    }
    const settings = await course.settings(helper);
    expect(settings.forOwner).toBeNull();
    expect(JSON.stringify(settings)).not.toMatch(/@|lee/);
  });

  it("never learns which nickname is the owner's", async () => {
    const course = await TestClass.make(db, 2);
    const [helper] = course.students as [Student];
    await course.addHelper(helper);
    const owner = await course.nameOf(course.owner);
    const { name } = (await course.see(course.owner)).me;
    const about = { p_class_id: course.id, p_identity_id: owner };

    // Muting the owner works like muting anyone else, and the owner can lift it.
    await db.call(helper, "mute_person", about);
    expect((await course.see(course.owner)).iAmMuted).toBe(true);
    await db.call(course.owner, "unmute_person", about);
    expect((await course.see(course.owner)).iAmMuted).toBe(false);
    await db.call(course.owner, "pause_chat", { p_class_id: course.id, p_minutes: null });

    const { log } = await course.settings(helper);
    expect(log.map(({ by, helper: as, action }) => [by, as, action])).toEqual([
      ["owner", null, "resume-chat"],
      ["owner", null, "unmute"],
      ["you", (await course.see(helper)).me.name, "mute"],
      ["owner", null, "ask-to-help"],
    ]);
    // The name is there because it was muted, and nothing says whose it is.
    expect(log.filter(({ about }) => about === name)).toHaveLength(2);
    expect(await db.call(helper, "get_person", about)).toMatchObject({ id: about.p_identity_id, tags: [], helping: null });
  });

  it("can't lift their own mute, under any of their names", async () => {
    const course = await TestClass.make(db, 1);
    const [helper] = course.students as [Student];
    const nickname = await course.addHelper(helper);
    await course.switchName(helper, "Hal Example");
    for (const id of [nickname, await course.nameOf(helper)]) {
      const about = { p_class_id: course.id, p_identity_id: id };
      await db.call(course.owner, "mute_person", about);
      await expect(db.call(helper, "unmute_person", about)).rejects.toThrow(/someone else has to lift it/);
    }
    expect((await course.see(helper)).iAmMuted).toBe(true);
  });

  it("is one of three at most, and can stop or be removed", async () => {
    const course = await TestClass.make(db, 4);
    const [a, b, c, d] = course.students as [Student, Student, Student, Student];
    const ask = async (who: Student) =>
      db.call(course.owner, "ask_to_help", { p_class_id: course.id, p_identity_id: await course.nameOf(who) });
    await course.addHelper(a);
    await ask(b);
    await ask(c);
    // Asking twice is fine, and a fourth is too many.
    await ask(c);
    await expect(ask(d)).rejects.toThrow(/Three helpers is the most/);
    await expect(ask(course.owner)).rejects.toThrow(/That's you/);

    await db.call(b, "answer_help_request", { p_class_id: course.id, p_identity_id: await course.nameOf(b), p_accept: false });
    await ask(d);
    await db.call(course.owner, "remove_helper", { p_class_id: course.id, p_identity_id: await course.nameOf(a) });
    await expect(course.settings(a)).rejects.toThrow(/Only the person who looks after/);
    const { helpers } = (await course.settings()).forOwner!;
    expect(helpers.map(({ id, accepted }) => [id, accepted])).toEqual([
      [await course.nameOf(c), false],
      [await course.nameOf(d), false],
    ]);
  });

  it("doesn't give away a second name: asking it works like the first time", async () => {
    const course = await TestClass.make(db, 1);
    const [helper] = course.students as [Student];
    const nickname = await course.addHelper(helper);
    await course.switchName(helper, "Hal Example");
    const realName = await course.nameOf(helper);
    const person = (id: string) =>
      db.call(course.owner, "get_person", { p_class_id: course.id, p_identity_id: id });
    expect(await person(nickname)).toMatchObject({ helping: "yes" });
    expect(await person(realName)).toMatchObject({ helping: null });

    await db.call(course.owner, "ask_to_help", { p_class_id: course.id, p_identity_id: realName });
    expect(await person(realName)).toMatchObject({ helping: "asked" });
    // Saying no to one says nothing about the other.
    await db.call(helper, "answer_help_request", { p_class_id: course.id, p_identity_id: realName, p_accept: false });
    expect(await person(nickname)).toMatchObject({ helping: "yes" });
    // The log keeps to the name that the owner knows.
    await db.call(helper, "pause_chat", { p_class_id: course.id, p_minutes: null });
    const settings = await course.settings();
    expect(settings.log[0]).toMatchObject({ by: "helper", action: "resume-chat" });
    expect(settings.log[0]!.helper).not.toBe("Hal Example");
  });
});

describe("a teacher", () => {
  it("joins with an invitation that only their own mailbox can use, once", async () => {
    const course = await TestClass.make(db, 1);
    const [student] = course.students as [Student];
    const link = await course.invite("lee@unc.edu");
    const join = (who: Student) => db.call(who, "join_class", { p_link: link, p_kind: "teacher", p_shown_name: "Dana Lee" });
    expect(await db.call(null, "look_up_class", { p_link: link })).toMatchObject({ name: "Biology 101", asTeacher: true });
    expect(await db.call(null, "check_address", { p_email: "someone.else@unc.edu", p_link: link })).toBeNull();
    expect(await db.call(null, "check_address", { p_email: "lee@duke.edu", p_link: link })).toMatch(/unc\.edu addresses/);

    // A student who gets hold of the link stays a student, and an outsider stays out.
    expect(await join(student)).toBe(course.id);
    expect((await course.see(student)).role).toBe("student");
    await expect(join(await db.signUp("eve@unc.edu"))).rejects.toThrow(/for another address/);

    const teacher = await db.signUp("Lee+rowmate@unc.edu");
    expect(await join(teacher)).toBe(course.id);
    expect(await course.see(teacher)).toMatchObject({ role: "teacher", me: { name: "Dana Lee", kind: "teacher" } });
    expect(await db.call(null, "look_up_class", { p_link: link })).toBeNull();
    // Nothing that is left ties the address to the name.
    expect((await course.settings()).forOwner).toMatchObject({ invitations: [], teachers: [{ name: "Dana Lee" }] });
    expect(await db.rows("select * from rowmate.teacher_invitations where class_id = $1", [course.id])).toEqual([]);
  });

  it("has to have a real name and a school address", async () => {
    const course = await TestClass.make(db, 0);
    const invite = (email: string) => db.call(course.owner, "invite_teacher", { p_class_id: course.id, p_email: email });
    await expect(invite("lee")).rejects.toThrow(/typo/);
    await expect(invite("lee@gmail.com")).rejects.toThrow(/Use their school email/);
    for (const email of ["lee@duke.edu", "lee@notunc.edu"]) {
      await expect(invite(email)).rejects.toThrow(/Teachers need a school address/);
    }
    const link = await course.invite("kim@unc.edu");
    const kim = await db.signUp("kim@unc.edu");
    const join = (name: string) => db.call(kim, "join_class", { p_link: link, p_kind: "teacher", p_shown_name: name });
    for (const [name, words] of [["Quiet Heron", /is a nickname/], ["Professor", /looks like a role/], ["", /Type your name/]] as const) {
      await expect(join(name)).rejects.toThrow(words);
    }
    await join("Kim Example");
  });

  it("is announced in the chat, and reads only from there on", async () => {
    const course = await TestClass.make(db, 2);
    const [a] = course.students as [Student];
    const before = await course.say(a, "Before the teacher came");
    const teacher = await course.addTeacher();
    const after = await course.say(a, "After the teacher came");

    for (const who of [a, course.owner, teacher]) {
      const lines = (await course.read(who)).map(({ state, text, author }) => [state, text || author.name]);
      const all = [["shown", "Before the teacher came"], ["joined", "Dana Ruiz"], ["shown", "After the teacher came"]];
      expect(lines).toEqual(who === teacher ? all.slice(1) : all);
    }
    // Asking for older pages, or for the message itself, gets nothing either.
    const get = (args: object) => db.call<Page>(teacher, "get_messages", { p_class_id: course.id, ...args });
    expect(await get({ p_before: after })).toMatchObject({ hasMore: false, messages: [{ state: "joined" }] });
    expect(await get({ p_before: before })).toEqual({ hasMore: false, messages: [] });
    expect(JSON.stringify(await get({ p_after: before }))).not.toContain("Before");
    await expect(db.call(teacher, "get_message", { p_message_id: before })).rejects.toThrow(/isn't here/);
    await expect(db.call(teacher, "report_message", { p_message_id: before, p_reason: "mean" })).rejects.toThrow(/isn't here/);
    // The line itself is there to stay.
    const [, joined] = await course.read(a);
    await expect(db.call(a, "report_message", { p_message_id: joined!.id, p_reason: "spam" })).rejects.toThrow(/only says who came in/);
    await expect(db.call(course.owner, "delete_message", { p_message_id: joined!.id })).rejects.toThrow(/That line stays/);

    await course.say(teacher, "Slides are at https://bio.example.com");
    expect((await course.read(a)).at(-1)).toMatchObject({ author: { name: "Dana Ruiz", kind: "teacher" } });
  });

  it("sees nothing of topics, counts, groups, tags or private messages", async () => {
    const course = await TestClass.make(db, 6);
    const [a, b, c, d, e, f] = course.students as [Student, Student, Student, Student, Student, Student];
    const teacher = await course.addTeacher();
    const groupId = await course.openGroup([a, b, c]);
    const topicId = await course.getLost(d, "photosynthesis");
    for (const who of [e, f]) await course.tap(who, "lost", topicId);
    for (const who of [d, e, f]) await db.call(who, "save_tags", { p_class_id: course.id, p_tags: ["Commuter"], p_major: null });
    await db.passSeconds();
    const privateId = await db.call<string>(a, "write_privately", {
      p_class_id: course.id, p_identity_id: await course.nameOf(d), p_text: "Between students",
    });

    const seen = await course.see(teacher);
    expect(seen).toMatchObject({
      link: null, topics: [], firstDay: null, suggestion: null, groups: [], openGroups: [], privateChats: [], helping: [],
      taps: { lost: null, gets: null, firstDay: false }, reportsToReview: null,
    });
    // Teachers have no seat in the hall.
    expect(seen.course.people).toBe(7);
    expect((await course.see(a)).course.people).toBe(7);
    expect(JSON.stringify(seen)).not.toMatch(/photosynthesis|topic /);
    expect(await db.call(d, "get_person", { p_class_id: course.id, p_identity_id: await course.nameOf(e) })).toMatchObject({ tags: ["Commuter"] });
    expect(await db.call(teacher, "get_person", { p_class_id: course.id, p_identity_id: await course.nameOf(e) })).toMatchObject({ tags: [], helping: null });
    // The Edge Functions ask this first, so a teacher can't use them to read topics.
    expect(await db.call(teacher, "am_student_in", { p_class_id: course.id })).toBe(false);

    const seat = await course.nameOf(d);
    const attempts: [string, Record<string, unknown>][] = [
      ["tap", { p_class_id: course.id, p_kind: "lost", p_new_topic: "what they are lost on" }],
      ["tap", { p_class_id: course.id, p_kind: "gets", p_topic_id: topicId }],
      ["tap", { p_class_id: course.id, p_kind: "first-day" }],
      ["report_topic", { p_topic_id: topicId }],
      ["save_free_times", { p_class_id: course.id, p_times: ["tue-eve"] }],
      ["save_tags", { p_class_id: course.id, p_tags: [], p_major: "Biology" }],
      ["switch_to_real_name", { p_class_id: course.id, p_name: "Someone Else" }],
      ["join_open_group", { p_group_id: groupId }],
      ["write_privately", { p_class_id: course.id, p_identity_id: seat, p_text: "Come see me" }],
      ["set_private_messages", { p_class_id: course.id, p_on: true }],
    ];
    for (const [name, args] of attempts) {
      await expect(db.call(teacher, name, args), name).rejects.toThrow(/Teachers have the class chat, and nothing else/);
    }
    for (const chat of [groupId, privateId]) {
      await expect(course.read(teacher, chat)).rejects.toThrow(/isn't here/);
      await expect(course.say(teacher, "hello", chat)).rejects.toThrow(/isn't here/);
    }
    await expect(course.settings(teacher)).rejects.toThrow(/Only the person who looks after/);
    await expect(
      db.call(a, "write_privately", { p_class_id: course.id, p_identity_id: await course.nameOf(teacher), p_text: "Hi" }),
    ).rejects.toThrow(/Teachers don't get private messages/);
    await expect(
      db.call(course.owner, "ask_to_help", { p_class_id: course.id, p_identity_id: await course.nameOf(teacher) }),
    ).rejects.toThrow(/Teachers have the class chat/);
  });

  it("can't be put in a group, even by a server with a bug in its matching", async () => {
    const course = await TestClass.make(db, 2);
    const teacher = await course.addTeacher();
    const [ids] = await db.rows<{ ids: string[] }>(
      "select array_agg(id) as ids from rowmate.accounts_in_class where class_id = $1 and role <> 'owner'", [course.id],
    );
    const [group] = await db.rows<{ id: string }>(
      "insert into rowmate.groups (class_id, shared_times) values ($1, '{tue-eve}') returning id", [course.id],
    );
    await expect(
      db.rows(
        `insert into rowmate.group_members (group_id, account_id, identity_id)
         select $1, account_id, id from rowmate.identities where account_id = any ($2)`, [group!.id, ids!.ids],
      ),
    ).rejects.toThrow(/Teachers have the class chat/);
    // Nor saved without the place where they start reading.
    await expect(
      db.rows("update rowmate.accounts_in_class set reads_from = null where user_id = $1", [teacher.userId]),
    ).rejects.toThrow(/teachers_read_from/);
  });

  it("invitation says nothing about who is already in the class", async () => {
    const course = await TestClass.make(db, 0);
    await course.join("sam@unc.edu", "Sam Lee");
    const invite = (email: string) => db.call(course.owner, "invite_teacher", { p_class_id: course.id, p_email: email });
    expect(await invite("sam@unc.edu")).toEqual(await invite("nobody@unc.edu"));
    const { invitations } = (await course.settings()).forOwner!;
    expect(invitations.map(({ email }) => email)).toEqual(["sam@unc.edu", "nobody@unc.edu"]);
    // Helpers can read the log, so the address isn't in it.
    expect(JSON.stringify((await course.settings()).log)).not.toContain("@");
    await db.call(course.owner, "cancel_invitation", { p_class_id: course.id, p_invitation_id: invitations[0]!.id });
    expect((await course.settings()).forOwner!.invitations).toHaveLength(1);
  });

  it("can be removed, and takes their messages along", async () => {
    const course = await TestClass.make(db, 1);
    const teacher = await course.addTeacher();
    await course.say(teacher, "Welcome");
    const about = { p_class_id: course.id, p_identity_id: await course.nameOf(teacher) };
    await expect(
      db.call(course.owner, "remove_teacher", { p_class_id: course.id, p_identity_id: await course.nameOf(course.students[0]!) }),
    ).rejects.toThrow(/isn't in this class any more/);
    await db.call(course.owner, "remove_teacher", about);
    expect(await course.read(course.students[0]!)).toEqual([]);
    await expect(course.see(teacher)).rejects.toThrow(/not in it/);
    expect((await course.settings()).log[0]).toMatchObject({ action: "remove-teacher", detail: "Dana Ruiz" });
  });

  it("is one of five at most", async () => {
    const course = await TestClass.make(db, 0);
    await course.addTeacher();
    for (let i = 0; i < 4; i++) await course.invite(`teacher.${i}@unc.edu`);
    await expect(course.invite("teacher.5@unc.edu")).rejects.toThrow(/Five teachers is the most/);
  });
});

describe("switching to a real name", () => {
  it("leaves nothing that ties the two names together", async () => {
    const course = await TestClass.make(db, 6);
    const [me, b, c, d, watcher, helper] = course.students as [Student, Student, Student, Student, Student, Student];
    await course.addHelper(helper);
    await course.say(me, "Written as a nickname");
    const groupId = await course.openGroup([me, b, c]);
    await course.say(me, "Hello group", groupId);
    for (const who of [me, d, watcher]) await db.call(who, "save_tags", { p_class_id: course.id, p_tags: ["Transfer"], p_major: null });
    const { id: nickname, name } = (await course.see(me)).me;

    const look = async () => ({
      watcher: await course.see(watcher),
      member: await course.see(b),
      owner: [await course.see(course.owner), await course.settings()],
      helper: [await course.see(helper), await course.settings(helper)],
      chat: await course.read(watcher),
      group: await course.read(b, groupId),
      person: await db.call(watcher, "get_person", { p_class_id: course.id, p_identity_id: nickname }),
    });
    const before = await look();
    await db.takeEvents();
    await course.switchName(me, "Mia Example");
    // Not one thing looks different to anyone else, and no live event says that something happened.
    expect(await look()).toEqual(before);
    expect(await db.takeEvents()).toEqual([]);
    expect(before.person).toEqual({ id: nickname, name, kind: "nickname", tags: ["Transfer"], helping: null });

    await course.say(me, "Written as Mia");
    expect((await course.read(watcher)).map(({ author, text }) => [author.id === nickname, text])).toEqual([
      [true, "Written as a nickname"],
      [false, "Written as Mia"],
    ]);
    // The group keeps knowing the nickname.
    await course.say(me, "Still me here", groupId);
    expect(new Set((await course.read(b, groupId)).map(({ author }) => author.id))).toEqual(new Set([nickname]));
    // Both are "mine" to the one person who knows.
    expect((await course.read(me)).every(({ mine }) => mine)).toBe(true);
    expect((await course.see(me)).me).toMatchObject({ name: "Mia Example", kind: "real", tags: [] });
  });

  it("goes one way, once, and only to a real name", async () => {
    const course = await TestClass.make(db, 1);
    const [me] = course.students as [Student];
    await expect(course.switchName(me, "Quiet Heron")).rejects.toThrow(/is a nickname/);
    await expect(course.switchName(me, " ")).rejects.toThrow(/Type your name/);
    // A refusal changes nothing.
    expect((await course.see(me)).me.kind).toBe("nickname");
    await course.switchName(me, "Mia Example");
    await expect(course.switchName(me, "Mia Again")).rejects.toThrow(/already use your real name/);
    // Nobody can take the old nickname and pass for its owner.
    const { name } = await db.rows<{ name: string }>(
      "select name from rowmate.identities where class_id = $1 and not is_current", [course.id],
    ).then(([row]) => row!);
    const { link } = await course.see(course.owner);
    await expect(
      db.call(await db.signUp(), "join_class", { p_link: link, p_kind: "nickname", p_shown_name: name }),
    ).rejects.toThrow(/just took that nickname/);
  });
});

describe("tags", () => {
  const save = (course: TestClass, who: Student, tags: string[], major: string | null = null) =>
    db.call(who, "save_tags", { p_class_id: course.id, p_tags: tags, p_major: major });
  const tagsOf = async (course: TestClass, id: string, who = course.owner) =>
    (await db.call<{ tags: string[] }>(who, "get_person", { p_class_id: course.id, p_identity_id: id })).tags;

  it("are the same list here and in the app", async () => {
    const rows = await db.rows<{ tag: string; is_year: boolean }>("select tag, is_year from rowmate.tag_choices order by position");
    expect(rows.filter((row) => row.is_year).map(({ tag }) => tag)).toEqual(YEARS);
    expect(rows.filter((row) => !row.is_year).map(({ tag }) => tag)).toEqual(OTHER_TAGS);
  });

  it("show on a real name at once, and on a nickname only when three people share them", async () => {
    const course = await TestClass.make(db, 3);
    const [a, b, c] = course.students as [Student, Student, Student];
    const named = await course.join(undefined, "Sam Lee");
    await save(course, named, ["Commuter", "Second year"], "Biology");
    expect(await tagsOf(course, await course.nameOf(named))).toEqual(["Biology", "Second year", "Commuter"]);

    await save(course, a, ["Commuter", "Night owl"], "biology");
    await save(course, b, ["Commuter"], "BIOLOGY");
    const names = await Promise.all([a, b, c].map((who) => course.nameOf(who)));
    // Three commuters by now, counting the real name. Two people with the same
    // major would be three as well, and nobody else is a night owl.
    expect(await tagsOf(course, names[0]!)).toEqual(["BIOLOGY", "Commuter"]);
    await save(course, b, []);
    expect(await tagsOf(course, names[0]!)).toEqual([]);
    expect((await course.see(a)).me.tags).toEqual(["biology", "Commuter", "Night owl"]);
    // Nobody can tell that a nickname has tags they can't see.
    const about = async (id: string) => ({
      ...(await db.call<object>(b, "get_person", { p_class_id: course.id, p_identity_id: id })), id: null, name: null,
    });
    expect(await about(names[0]!)).toEqual(await about(names[2]!));
  });

  it("don't give anyone away by how they spell their major", async () => {
    const course = await TestClass.make(db, 4);
    for (const [i, who] of course.students.entries()) await save(course, who, [], i === 0 ? "comp SCI" : "Comp sci");
    for (const who of course.students) expect(await tagsOf(course, await course.nameOf(who))).toEqual(["Comp sci"]);
  });

  it("count people and not names, so two names of one person don't make three", async () => {
    const course = await TestClass.make(db, 2);
    const [a, b] = course.students as [Student, Student];
    for (const who of [a, b]) await save(course, who, ["Transfer"]);
    const nickname = await course.nameOf(a);
    await course.switchName(a, "Ann Example");
    await save(course, a, ["Transfer"]);
    expect(await tagsOf(course, nickname)).toEqual([]);
    expect(await tagsOf(course, await course.nameOf(b))).toEqual([]);
    expect(await tagsOf(course, await course.nameOf(a))).toEqual(["Transfer"]);
  });

  it("come from the list, with one year and a major that follows the rules", async () => {
    const course = await TestClass.make(db, 1);
    const [a] = course.students as [Student];
    await expect(save(course, a, ["Millionaire"])).rejects.toThrow(/Pick from the tags/);
    await expect(save(course, a, ["First year", "Second year"])).rejects.toThrow(/Pick one year/);
    await expect(save(course, a, [], "see notes.com")).rejects.toThrow(/links/);
    await expect(save(course, a, [], "shit")).rejects.toThrow(/doesn't allow/);
    await expect(save(course, a, [], "x".repeat(MAJOR_LENGTH + 1))).rejects.toThrow(/too long/);
    await save(course, a, ["First year"], "  Marine   biology ");
    expect((await course.see(a)).me.tags).toEqual(["Marine biology", "First year"]);
  });

  it("bring first-day groups together", async () => {
    const course = await TestClass.make(db, 6);
    for (const [i, who] of course.students.entries()) {
      await save(course, who, i % 2 ? ["Commuter"] : ["Transfer"]);
      await course.tap(who, "first-day");
      await course.freeAt(who, "fri-day");
    }
    const { input } = await course.match();
    expect(input.people.map(({ tags }) => tags)).toContainEqual(["commuter"]);
    for (const who of course.students) {
      const { seats } = (await course.see(who)).suggestion!;
      expect(new Set(seats.map(({ tags }) => tags.join()))).toHaveLength(1);
      expect(seats[0]!.tags).toHaveLength(1);
    }
  });
});
