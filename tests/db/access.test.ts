import { beforeAll, describe, expect, it } from "vitest";
import { Refusal, TestClass, TestDatabase, type Student } from "./database.ts";

/** Tests that try to break the privacy rules, one attack at a time. */

let db: TestDatabase;
beforeAll(async () => {
  db = await TestDatabase.start();
});

const refusalOf = async (attempt: Promise<unknown>): Promise<Refusal> => {
  const outcome = await attempt.then(
    (value) => `It worked and gave ${JSON.stringify(value)}`,
    (error: unknown) => error,
  );
  expect(outcome).toBeInstanceOf(Refusal);
  return outcome as Refusal;
};

/** Every account id and user id in the database: none may ever leave it. */
const secretIds = async (except: Student[] = []): Promise<string[]> => {
  const rows = await db.rows<{ id: string; user_id: string }>("select id, user_id from rowmate.accounts_in_class");
  const known = new Set(except.map((student) => student.userId));
  return rows.flatMap(({ id, user_id }) => [id, user_id]).filter((id) => !known.has(id));
};

const expectNoSecrets = async (value: unknown, seenBy: Student[] = []) => {
  const text = typeof value === "string" ? value : JSON.stringify(value);
  for (const id of await secretIds(seenBy)) expect(text).not.toContain(id);
  expect(text).not.toMatch(/@unc\.edu/);
};

describe("the tables", () => {
  it("are out of reach for everyone, whatever the project's default grants are", async () => {
    const course = await TestClass.make(db, 1);
    const tables = await db.rows<{ name: string }>(
      "select relname as name from pg_class join pg_namespace n on n.oid = relnamespace where nspname = 'rowmate' and relkind in ('r', 'v')",
    );
    expect(tables.length).toBeGreaterThan(20);
    for (const { name } of tables) {
      for (const who of [null, course.owner, course.students[0]!]) {
        const refusal = await refusalOf(db.queryAs(who, `select * from rowmate.${name}`));
        expect(refusal.message).toMatch(/permission denied/);
      }
    }
  });

  it("have row security on and no policy that opens them", async () => {
    const open = await db.rows(
      "select relname from pg_class join pg_namespace n on n.oid = relnamespace where nspname = 'rowmate' and relkind = 'r' and not relrowsecurity",
    );
    expect(open).toEqual([]);
    expect(await db.rows("select * from pg_policies where schemaname in ('rowmate', 'public')")).toEqual([]);
  });

  it("leave nothing readable in the schema that the Data API serves", async () => {
    expect(
      await db.rows("select relname from pg_class join pg_namespace n on n.oid = relnamespace where nspname = 'public'"),
    ).toEqual([]);
  });
});

const callableBy = async (role: string) =>
  (
    await db.rows<{ name: string }>(
      `select nspname || '.' || proname as name from pg_proc join pg_namespace n on n.oid = pronamespace
       where nspname in ('public', 'rowmate') and has_function_privilege($1, pg_proc.oid, 'execute') order by 1`,
      [role],
    )
  ).map(({ name }) => name);

describe("the functions", () => {
  it("let a visitor who hasn't signed in check an address and a link, turn emails off, and nothing else", async () => {
    expect(await callableBy("anon")).toEqual([
      "public.check_address", "public.look_up_class", "public.turn_emails_off",
    ]);
  });

  it("are open to students only by name", async () => {
    expect(await callableBy("authenticated")).toEqual(
      [
        "agree_to_names", "am_student_in", "answer_help_request", "answer_meeting", "answer_private_request",
        "answer_suggestion", "ask_to_help", "block_person", "can_listen", "cancel_invitation", "check_address",
        "clear_tap", "delete_message", "get_class", "get_class_settings", "get_message", "get_messages",
        "get_person", "invite_teacher", "join_class", "join_open_group", "leave_group", "look_up_class",
        "make_class", "mute_person", "my_classes", "my_school_ending", "pause_chat", "remove_helper",
        "remove_teacher", "replace_link", "report_message", "report_topic", "review_message", "save_class_details",
        "save_free_times", "save_tags", "saw_private_chat", "send_message", "set_class_chat", "set_emails",
        "set_private_messages", "suggest_nickname", "switch_to_real_name", "tap", "turn_emails_off",
        "unblock_person", "unmute_person", "write_privately",
      ].map((name) => `public.${name}`),
    );
  });

  it("keep matching, raw topics and email addresses for the server alone", async () => {
    expect(await callableBy("service_role")).toEqual(
      ["current_topics", "emails_sent", "matching_input", "save_groups", "save_meanings", "take_emails"].map(
        (name) => `public.${name}`,
      ),
    );
    const course = await TestClass.make(db, 1);
    for (const who of [null, course.owner, course.students[0]!, await course.addTeacher()]) {
      for (const name of ["matching_input", "current_topics", "take_emails"]) {
        const refusal = await refusalOf(db.call(who, name, { p_class_id: course.id }));
        expect(refusal.message).toMatch(/permission denied/);
      }
    }
  });
});

/** The functions that don't need a class, or that say themselves whether someone is in it. */
const FOR_ANYONE = [
  "am_student_in", "can_listen", "check_address", "join_class", "look_up_class", "make_class", "my_classes",
  "my_school_ending", "set_emails", "suggest_nickname", "turn_emails_off",
];

describe("an outsider", () => {
  it("can't read, write or change anything in a class, and neither can a stolen password", async () => {
    const course = await TestClass.make(db, 4);
    const [a, b, c] = course.students as [Student, Student, Student];
    const messageId = await course.say(a, "Is the quiz on Friday?");
    const groupId = await course.openGroup([a, b, c]);
    await db.passSeconds();
    const privateId = await db.call<string>(a, "write_privately", {
      p_class_id: course.id, p_identity_id: await course.nameOf(b), p_text: "Just between us",
    });
    const seat = (await course.see(a)).me.id;
    const topicId = await course.getLost(course.students[3]!, "osmosis");
    const meetingId = (await course.see(a)).groups[0]!.meeting!.id;

    const other = await TestClass.make(db, 0);
    // The last two have the account of someone in the class, but never opened its mailbox.
    const outsiders = [
      await db.signUp(),
      other.owner,
      { ...a, signedInWith: "password" },
      { ...course.owner, signedInWith: "password" },
    ];
    const attempts: [string, Record<string, unknown>][] = [
      ["get_class", { p_class_id: course.id }],
      ["get_class_settings", { p_class_id: course.id }],
      ["get_messages", { p_class_id: course.id }],
      ["get_messages", { p_class_id: course.id, p_chat_id: groupId }],
      ["get_messages", { p_class_id: course.id, p_chat_id: privateId }],
      ["get_message", { p_message_id: messageId }],
      ["send_message", { p_class_id: course.id, p_text: "hello" }],
      ["send_message", { p_class_id: course.id, p_text: "hello", p_chat_id: groupId }],
      ["send_message", { p_class_id: course.id, p_text: "hello", p_chat_id: privateId }],
      ["write_privately", { p_class_id: course.id, p_identity_id: seat, p_text: "hello" }],
      ["answer_private_request", { p_chat_id: privateId, p_accept: true }],
      ["saw_private_chat", { p_chat_id: privateId }],
      ["set_private_messages", { p_class_id: course.id, p_on: false }],
      ["get_person", { p_class_id: course.id, p_identity_id: seat }],
      ["save_tags", { p_class_id: course.id, p_tags: ["Commuter"], p_major: null }],
      ["switch_to_real_name", { p_class_id: course.id, p_name: "Eve Lee" }],
      ["report_message", { p_message_id: messageId, p_reason: "spam" }],
      ["block_person", { p_class_id: course.id, p_identity_id: seat }],
      ["unblock_person", { p_class_id: course.id, p_identity_id: seat }],
      ["tap", { p_class_id: course.id, p_kind: "lost", p_topic_id: topicId }],
      ["clear_tap", { p_class_id: course.id, p_kind: "lost" }],
      ["report_topic", { p_topic_id: topicId }],
      ["save_free_times", { p_class_id: course.id, p_times: ["tue-eve"] }],
      ["answer_suggestion", { p_group_id: groupId, p_accept: true }],
      ["join_open_group", { p_group_id: groupId }],
      ["leave_group", { p_group_id: groupId }],
      ["answer_meeting", { p_group_id: groupId, p_meeting_id: meetingId, p_answer: "yes" }],
      ["agree_to_names", { p_group_id: groupId, p_real_name: "Eve Lee" }],
      ["delete_message", { p_message_id: messageId }],
      ["review_message", { p_message_id: messageId, p_keep: false }],
      ["mute_person", { p_class_id: course.id, p_identity_id: seat }],
      ["unmute_person", { p_class_id: course.id, p_identity_id: seat }],
      ["pause_chat", { p_class_id: course.id, p_minutes: 60 }],
      ["set_class_chat", { p_class_id: course.id, p_on: false }],
      ["replace_link", { p_class_id: course.id }],
      ["ask_to_help", { p_class_id: course.id, p_identity_id: seat }],
      ["answer_help_request", { p_class_id: course.id, p_identity_id: seat, p_accept: true }],
      ["remove_helper", { p_class_id: course.id, p_identity_id: seat }],
      ["invite_teacher", { p_class_id: course.id, p_email: "eve@unc.edu" }],
      ["cancel_invitation", { p_class_id: course.id, p_invitation_id: seat }],
      ["remove_teacher", { p_class_id: course.id, p_identity_id: seat }],
      ["save_class_details", { p_class_id: course.id, p_name: "Mine now", p_room: null, p_meets: null, p_endings: ["duke.edu"], p_places: ["Here"] }],
    ];
    // A new function has to be added to one of the two lists.
    const covered = new Set([...attempts.map(([name]) => name), ...FOR_ANYONE]);
    expect([...covered].map((name) => `public.${name}`).sort()).toEqual(await callableBy("authenticated"));
    for (const who of outsiders) {
      for (const [name, args] of attempts) {
        const refusal = await refusalOf(db.call(who, name, args));
        expect([name, refusal.code]).toEqual([name, "RM404"]);
        await expectNoSecrets(refusal.everything, outsiders);
      }
      expect(await db.call(who, "am_student_in", { p_class_id: course.id })).toBe(false);
      expect(JSON.stringify(await db.call(who, "my_classes"))).not.toContain(course.id);
      const { link } = await course.see(course.owner);
      expect((await db.call<{ joinedId: string | null }>(who, "look_up_class", { p_link: link })).joinedId).toBeNull();
    }
    // Someone else's class sounds exactly like one that doesn't exist.
    const missing = await refusalOf(db.call(outsiders[0]!, "get_class", { p_class_id: crypto.randomUUID() }));
    const real = await refusalOf(db.call(outsiders[0]!, "get_class", { p_class_id: course.id }));
    expect(real.everything).toBe(missing.everything);
  });

  it("can't mix ids from their own class with another one", async () => {
    const course = await TestClass.make(db, 1);
    const messageId = await course.say(course.students[0]!, "Only for this class");
    const target = (await course.see(course.students[0]!)).me.id;
    const theirTopic = await course.getLost(course.students[0]!, "enzymes");

    const other = await TestClass.make(db, 0);
    const mine = { p_class_id: other.id };
    const page = await db.call(other.owner, "get_messages", { ...mine, p_before: messageId, p_after: messageId });
    expect(JSON.stringify(page)).not.toContain("Only for this class");
    await refusalOf(db.call(other.owner, "mute_person", { ...mine, p_identity_id: target }));
    await refusalOf(db.call(other.owner, "block_person", { ...mine, p_identity_id: target }));
    await refusalOf(db.call(other.owner, "tap", { ...mine, p_kind: "gets", p_topic_id: theirTopic }));
  });
});

describe("a classmate", () => {
  it("never receives anything that links a nickname to an account", async () => {
    const course = await TestClass.make(db, 5);
    const [a, b, c, d] = course.students as [Student, Student, Student, Student];
    const messageId = await course.say(a, "Which chapter is this?");
    const groupId = await course.openGroup([a, b, c]);
    await course.say(b, "Hi, this is our group", groupId);
    await db.call(a, "agree_to_names", { p_group_id: groupId, p_real_name: "Ann Example" });
    await course.getLost(d, "photosynthesis");
    await db.call(d, "report_message", { p_message_id: messageId, p_reason: "spam" });
    await db.call(course.owner, "mute_person", { p_class_id: course.id, p_identity_id: (await course.see(a)).me.id });

    for (const who of [course.owner, a, b, c, d]) {
      await expectNoSecrets(await course.see(who));
      await expectNoSecrets(await course.read(who));
      await expectNoSecrets(await db.call(who, "my_classes"));
      await expectNoSecrets(await db.call(who, "look_up_class", { p_link: (await course.see(who)).link }));
    }
    await expectNoSecrets(await course.read(b, groupId));
    await expectNoSecrets(await db.call(course.owner, "get_class_settings", { p_class_id: course.id }));
    await expectNoSecrets((await db.takeEvents()).map(({ event, payload }) => ({ event, payload })));
  });

  it("can't read another group's chat, or a group's chat before joining it", async () => {
    const course = await TestClass.make(db, 5);
    const [a, b, c, d] = course.students as [Student, Student, Student, Student];
    const groupId = await course.suggestGroup([a, b, c]);
    expect((await refusalOf(course.read(a, groupId))).code).toBe("RM404");
    for (const member of [a, b, c]) await course.answer(member, groupId, true);
    const messageId = await course.say(a, "Just for the three of us", groupId);

    for (const who of [d, course.owner]) {
      expect((await refusalOf(course.read(who, groupId))).code).toBe("RM404");
      expect((await refusalOf(db.call(who, "get_message", { p_message_id: messageId }))).code).toBe("RM404");
      expect((await refusalOf(course.say(who, "Let me in", groupId))).code).toBe("RM404");
      // It is on the list of open groups, which says nothing about who is in it.
      const seen = await course.see(who);
      expect(seen.groups).toEqual([]);
      expect(seen.openGroups).toMatchObject([{ id: groupId, taken: 3 }]);
      for (const member of [a, b, c]) {
        const { id, name } = (await course.see(member)).me;
        expect(JSON.stringify(seen)).not.toContain(id);
        expect(JSON.stringify(seen)).not.toContain(name);
      }
      expect(JSON.stringify(await course.read(who))).not.toContain("three of us");
    }
    // Not even whoever looks after the class can remove it, unless it is reported.
    const refusal = await refusalOf(db.call(course.owner, "delete_message", { p_message_id: messageId }));
    expect(refusal.message).toBe("That message isn't here.");
  });

  it("can't tell that someone tapped until three people have", async () => {
    const course = await TestClass.make(db, 4);
    const [a, b, c, d] = course.students as [Student, Student, Student, Student];
    await db.takeEvents();
    const before = await course.see(d);

    const topicId = await course.getLost(a, "osmosis");
    await course.tap(b, "lost", topicId);
    await course.tap(a, "first-day");
    await course.tap(b, "first-day");
    // Nothing to see, and no live event that says "someone tapped" either.
    expect(await course.see(d)).toEqual(before);
    expect(await db.takeEvents()).toEqual([]);
    expect(JSON.stringify(await db.callAsServer("current_topics", { p_class_id: course.id }))).toBe(
      JSON.stringify([{ id: topicId, lost: null, label: "osmosis", likeness: null }]),
    );

    await course.tap(c, "lost", topicId);
    expect((await course.see(d)).topics).toEqual([{ id: topicId, label: "osmosis", lost: 3 }]);
    expect(await db.takeEvents()).toEqual([{ topic: `class:${course.id}`, event: "class", payload: {} }]);

    await db.call(a, "clear_tap", { p_class_id: course.id, p_kind: "lost" });
    expect((await course.see(d)).topics).toEqual([]);
  });

  it("learns nothing about votes on names until the last yes", async () => {
    const course = await TestClass.make(db, 3);
    const [a, b, c] = course.students as [Student, Student, Student];
    const groupId = await course.openGroup([a, b, c]);
    const before = await course.see(c);
    await db.takeEvents();

    const agree = (who: Student, name: string | null) =>
      db.call(who, "agree_to_names", { p_group_id: groupId, p_real_name: name });
    const answers = [await agree(a, "Ann Example"), await agree(b, "Ben Example")];
    expect(await course.see(c)).toEqual(before);
    expect(await db.takeEvents()).toEqual([]);

    // Taking a yes back is just as quiet.
    answers.push(await agree(b, null));
    expect(await course.see(c)).toEqual(before);
    expect(await db.takeEvents()).toEqual([]);
    expect((await course.see(a)).groups[0]!.names).toEqual({ shown: false, iAgreed: true });

    // The answer is the same whether or not others have voted.
    answers.push(await agree(b, "Ben Example"));
    expect(new Set(answers).size).toBe(1);
    expect((await course.see(b)).groups[0]!.seats.every((seat) => seat.realName === null)).toBe(true);

    await agree(c, "Cat Example");
    for (const who of [a, b, c]) {
      const { names, seats } = (await course.see(who)).groups[0]!;
      expect(names.shown).toBe(true);
      expect(seats.map((seat) => seat.realName).sort()).toEqual(["Ann Example", "Ben Example", "Cat Example"]);
    }
    // Only inside that group.
    expect(JSON.stringify([await course.see(course.owner), await course.read(course.owner)])).not.toContain("Example");
  });

  it("can't use leaving a group to find out who had not agreed to names", async () => {
    const course = await TestClass.make(db, 4);
    const members = course.students;
    const groupId = await course.openGroup(members);
    for (const member of members.slice(0, 3)) {
      await db.call(member, "agree_to_names", { p_group_id: groupId, p_real_name: "Some Name" });
    }
    await db.call(members[3]!, "leave_group", { p_group_id: groupId });
    const after = (await course.see(members[0]!)).groups[0]!;
    expect(after.names).toEqual({ shown: false, iAgreed: false });
    expect(after.seats).toHaveLength(3);
    expect((await refusalOf(course.read(members[3]!, groupId))).code).toBe("RM404");
  });

  it("isn't told who has answered a suggestion or a meeting", async () => {
    const course = await TestClass.make(db, 3);
    const [a, b, c] = course.students as [Student, Student, Student];
    const groupId = await course.suggestGroup([a, b, c]);
    const before = await course.see(c);
    await db.takeEvents();
    await course.answer(a, groupId, true);
    expect(await course.see(c)).toEqual(before);
    expect(await db.takeEvents()).toEqual([]);

    await course.answer(b, groupId, true);
    await course.answer(c, groupId, true);
    const open = await course.see(c);
    await db.takeEvents();
    const meetingId = open.groups[0]!.meeting!.id;
    await db.call(a, "answer_meeting", { p_group_id: groupId, p_meeting_id: meetingId, p_answer: "yes" });
    expect(await course.see(c)).toEqual(open);
    expect(await db.takeEvents()).toEqual([]);
  });

  it("can't find out that two names belong to one person by blocking or muting", async () => {
    const course = await TestClass.make(db, 2);
    const [a, b] = course.students as [Student, Student];
    const nickname = await course.nameOf(b);
    await course.switchName(b, "Bea Example");
    const realName = await course.nameOf(b);
    await course.say(b, "Posting under my real name");

    await db.call(a, "block_person", { p_class_id: course.id, p_identity_id: nickname });
    // The block shows only the name it was put on, and hides only that name.
    expect((await course.see(a)).blocked.map(({ id }) => id)).toEqual([nickname]);
    expect((await course.read(a)).map(({ author }) => author.name)).toEqual(["Bea Example"]);

    const mute = (id: string) => db.call(course.owner, "mute_person", { p_class_id: course.id, p_identity_id: id });
    // Muting the second name works and is logged just like the first.
    expect(await mute(nickname)).toEqual(await mute(realName));
    const settings = await course.settings();
    expect(settings.muted.map(({ id }) => id)).toEqual([nickname, realName]);
    expect(settings.log.map(({ action }) => action)).toEqual(["mute", "mute"]);
    await expectNoSecrets(settings);
    await db.passSeconds();
    await expect(db.call(b, "send_message", { p_class_id: course.id, p_text: "hi" })).rejects.toThrow(/muted/);
  });
});

describe("a deleted account", () => {
  it("takes every trace of the person with it, and leaves the others alone", async () => {
    const course = await TestClass.make(db, 5);
    const [a, b, c, d] = course.students as [Student, Student, Student, Student];
    const groupId = await course.openGroup([a, b, c]);
    const message = await course.say(a, "Words to forget");
    await course.say(a, "Group words to forget", groupId);
    await course.say(b, "Words to keep", groupId);
    await db.call(a, "agree_to_names", { p_group_id: groupId, p_real_name: "Zoe Forgotten" });
    const meetingId = (await course.see(a)).groups[0]!.meeting!.id;
    await db.call(a, "answer_meeting", { p_group_id: groupId, p_meeting_id: meetingId, p_answer: "yes" });
    await db.call(d, "report_message", { p_message_id: message, p_reason: "mean" });
    const { id: name } = (await course.see(a)).me;
    await db.call(d, "block_person", { p_class_id: course.id, p_identity_id: name });
    await course.getLost(a, "photosynthesis");
    await db.call(course.owner, "mute_person", { p_class_id: course.id, p_identity_id: name });
    const [account] = await db.rows<{ id: string }>("select id from rowmate.accounts_in_class where user_id = $1", [a.userId]);

    /** Every place that still holds one of these, such as "messages: Words to forget". */
    const tablesWith = async (traces: string[]) => {
      const tables = await db.rows<{ name: string }>("select tablename as name from pg_tables where schemaname = 'rowmate'");
      const found: string[] = [];
      for (const { name: table } of tables) {
        const rows = JSON.stringify(await db.rows(`select * from rowmate.${table}`));
        found.push(...traces.filter((trace) => rows.includes(trace)).map((trace) => `${table}: ${trace}`));
      }
      return found;
    };
    const traces = [a.userId, account!.id, name, "Words to forget", "Group words to forget", "Zoe Forgotten"];
    const before = await tablesWith(traces);
    for (const trace of traces) expect(before.some((place) => place.endsWith(trace))).toBe(true);

    await db.rows("delete from auth.users where id = $1", [a.userId]);
    expect(await tablesWith(traces)).toEqual([]);
    const topics = await db.rows("select created_by from rowmate.topics where class_id = $1 and label = 'photosynthesis'", [
      course.id,
    ]);
    expect(topics).toEqual([{ created_by: null }]);
    expect((await course.read(b, groupId)).map(({ text }) => text)).toEqual(["Words to keep"]);
    expect((await course.see(b)).groups[0]!.seats).toHaveLength(2);
  });
});

describe("live events", () => {
  const listen = (who: Student | null, channel: string) =>
    db.queryAs(who, "select * from realtime.messages", [], channel);

  it("reach only people in the class, and each person's own channel", async () => {
    const course = await TestClass.make(db, 1);
    const [student] = course.students as [Student];
    const outsider = await db.signUp();
    await db.takeEvents();
    await course.say(student, "The words stay out of live events");
    const classChannel = `class:${course.id}`;

    expect(await listen(student, classChannel)).toHaveLength(1);
    expect(await listen(outsider, classChannel)).toEqual([]);
    expect(await listen(null, classChannel)).toEqual([]);
    expect(await listen(student, `person:${student.userId}`)).toHaveLength(1);
    expect(await listen(student, `person:${course.owner.userId}`)).toEqual([]);
    const withPassword = { ...student, signedInWith: "password" };
    for (const channel of [classChannel, `person:${student.userId}`]) {
      expect(await listen(withPassword, channel)).toEqual([]);
    }
    for (const channel of ["", "class:", "class:%", "person:", "person:null", "class:" + "0".repeat(36)]) {
      expect(await listen(outsider, channel)).toEqual([]);
    }
  });

  it("can't be sent from a browser", async () => {
    const course = await TestClass.make(db, 1);
    const send = `insert into realtime.messages (topic, extension, payload) values ('class:${course.id}', 'broadcast', '{}')`;
    for (const who of [null, course.owner, course.students[0]!]) {
      const refusal = await refusalOf(db.queryAs(who, send, [], `class:${course.id}`));
      expect(refusal.message).toMatch(/row-level security/);
    }
  });

  it("never carry text, names or counts", async () => {
    const course = await TestClass.make(db, 4);
    const [a, b, c, d] = course.students as [Student, Student, Student, Student];
    await db.takeEvents();
    const groupId = await course.openGroup([a, b, c]);
    const messageId = await course.say(a, "secret words", groupId);
    const inClass = await course.say(d, "more secret words");
    await db.call(course.owner, "delete_message", { p_message_id: inClass });
    for (const [i, who] of [a, b, c].entries()) {
      await db.call(who, "agree_to_names", { p_group_id: groupId, p_real_name: `Name ${"ABC"[i]}` });
    }
    const events = await db.takeEvents();
    expect(events.length).toBeGreaterThan(8);
    for (const { payload } of events) {
      expect([{}, { id: groupId }, { id: inClass }]).toContainEqual(payload);
    }
    expect(JSON.stringify(events)).not.toContain(messageId);
  });
});
