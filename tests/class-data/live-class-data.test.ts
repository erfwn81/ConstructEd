import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { LiveClassData } from "../../src/data/live/live-class-data.ts";
import type { ClassSnapshot, StudyGroup } from "../../src/data/types.ts";
import { TestClass, type Student } from "../db/database.ts";
import { FakeBrowser, FakeSupabase } from "./fake-supabase.ts";

let project: FakeSupabase;
let open: FakeBrowser[] = [];

beforeAll(async () => {
  project = await FakeSupabase.start();
});
beforeEach(() => project.standIn());
afterEach(async () => {
  for (const browser of open) browser.close();
  open = [];
  await project.settle();
  project.broken.clear();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

/** A class whose owner and students all have it open. The owner comes first. */
async function openClass(students: number): Promise<{ course: TestClass; browsers: FakeBrowser[] }> {
  const course = await TestClass.make(project.db, students);
  const browsers = await Promise.all(
    [course.owner, ...course.students].map((student) => FakeBrowser.open(project, student, course.id)),
  );
  open.push(...browsers);
  return { course, browsers };
}

/** The emails that went to the students in these browsers. */
const emailsTo = (browsers: FakeBrowser[]) =>
  project.emails.filter(({ to }) => browsers.some(({ student }) => to.includes(student.email)));

const eventually = <T>(look: () => T) => vi.waitFor(look, { timeout: 5_000, interval: 20 });
const texts = (seen: ClassSnapshot) => seen.messages.map((message) => message.text);
const OK = { ok: true };

describe("a class in several browsers", () => {
  it("opens with the class, and refuses someone who isn't in it", async () => {
    const { course, browsers } = await openClass(1);
    const [owner, student] = browsers as [FakeBrowser, FakeBrowser];
    const { link } = await course.see(course.owner);
    expect(owner.see).toMatchObject({
      course: { id: course.id, name: "Biology 101", people: 2 },
      messages: [],
      chatIsOn: true,
      shareLink: `https://rowmate.test/join?class=${link}`,
      reportsToReview: 0,
      isOnline: true,
    });
    expect(student.see.reportsToReview, "not theirs to know").toBeNull();
    const outsider = await project.db.signUp();
    await expect(FakeBrowser.open(project, outsider, course.id)).rejects.toMatchObject({ code: "RM404" });
    await expect(FakeBrowser.open(project, outsider, "not-an-id")).rejects.toMatchObject({ code: "RM404" });
  });

  it("brings a message to everyone, and says why one is refused", async () => {
    const { browsers } = await openClass(2);
    const [owner, a, b] = browsers as [FakeBrowser, FakeBrowser, FakeBrowser];
    expect(await a.data.sendMessage(null, "Anyone else lost?")).toEqual(OK);
    expect(a.see.messages, "no waiting for the own message").toMatchObject([{ mine: true, text: "Anyone else lost?" }]);
    for (const { see } of [owner, b]) expect(see.messages).toEqual([]);
    await eventually(() => {
      for (const { see } of [owner, b]) expect(see.messages).toMatchObject([{ mine: false, author: { id: a.see.me.id } }]);
    });
    expect(await a.data.sendMessage(null, "Me again")).toEqual({
      ok: false,
      message: "One message every few seconds. Try again in a moment.",
    });
  });

  it("loads older messages in front, without gaps or repeats", async () => {
    const course = await TestClass.make(project.db, 1);
    const [student] = course.students as [Student];
    const all = Array.from({ length: 70 }, (_, i) => `Message ${i}`);
    for (const text of all) await course.say(course.owner, text);
    const browser = await FakeBrowser.open(project, student, course.id);
    open.push(browser);
    expect(texts(browser.see)).toEqual(all.slice(40));
    // Two quick scrolls share one request, so the same page never comes twice.
    await Promise.all([browser.data.loadOlderMessages(null), browser.data.loadOlderMessages(null)]);
    expect(texts(browser.see)).toEqual(all.slice(10));
    expect(browser.see.hasOlderMessages).toBe(true);
    await browser.data.loadOlderMessages(null);
    expect(texts(browser.see)).toEqual(all);
    expect(browser.see.hasOlderMessages).toBe(false);
  });

  it("shows nothing twice after the messages at both ends went away with their author's account", async () => {
    const course = await TestClass.make(project.db, 2);
    const [reader, leaving] = course.students as [Student, Student];
    const older = Array.from({ length: 5 }, (_, i) => `Older ${i}`);
    const kept = Array.from({ length: 28 }, (_, i) => `Kept ${i}`);
    for (const text of older) await course.say(course.owner, text);
    await course.say(leaving, "First on the page");
    for (const text of kept) await course.say(course.owner, text);
    await course.say(leaving, "Last on the page");
    const scrolling = await FakeBrowser.open(project, reader, course.id);
    const waiting = await FakeBrowser.open(project, reader, course.id);
    open.push(scrolling, waiting);
    for (const { see } of open) expect(texts(see)).toEqual(["First on the page", ...kept, "Last on the page"]);
    await project.db.rows("delete from auth.users where id = $1", [leaving.userId]);

    await scrolling.data.loadOlderMessages(null);
    expect(texts(scrolling.see)).toEqual([...older.slice(3), ...kept]);
    await course.say(course.owner, "After");
    await project.passOnEvents();
    await eventually(() => expect(texts(waiting.see)).toEqual([...older.slice(4), ...kept, "After"]));
  });

  it("stays the same object until something changes", async () => {
    const { browsers } = await openClass(1);
    const [owner, student] = browsers as [FakeBrowser, FakeBrowser];
    const before = student.see;
    expect(student.see).toBe(before);
    const heard = vi.fn();
    const stop = student.data.subscribe(heard);
    await owner.data.sendMessage(null, "hello");
    await eventually(() => expect(heard).toHaveBeenCalled());
    expect(student.see).not.toBe(before);
    stop();
  });
});

describe("a group", () => {
  /** Four students who all tapped, up to the suggestion on every screen. */
  async function suggest(browsers: FakeBrowser[]): Promise<string> {
    const [first, second, third, helper] = browsers as [FakeBrowser, FakeBrowser, FakeBrowser, FakeBrowser];
    expect(await first.data.tapLost({ text: "I don't get osmosis" })).toEqual(OK);
    expect(first.see.taps.lost?.label).toBe("osmosis");
    for (const browser of [second, third]) {
      const [similar] = await browser.data.findSimilarTopics("osmos");
      expect(similar, "words without a number, while there are fewer than three").toEqual({
        id: first.see.taps.lost!.topicId,
        label: "osmosis",
        lost: null,
      });
      expect(await browser.data.tapLost({ topicId: similar!.id })).toEqual(OK);
    }
    const lit = await eventually(() => {
      expect(helper.see.topics).toMatchObject([{ label: "osmosis", lost: 3 }]);
      return helper.see.topics[0]!;
    });
    expect(await helper.data.tapGetsIt(lit.id)).toEqual(OK);
    for (const { data } of browsers) expect(await data.saveFreeTimes(["tue-eve", "wed-day"])).toEqual(OK);
    return eventually(() => {
      for (const { see } of browsers) expect(see.suggestion?.seats).toHaveLength(4);
      return first.see.suggestion!.id;
    });
  }

  const groupOf = (browser: FakeBrowser): StudyGroup => browser.see.groups[0]!;

  it("goes from a tap to names on the seats, and nothing on the way says who anyone is", async () => {
    const { browsers } = await openClass(3);
    const groupId = await suggest(browsers);
    for (const { see } of browsers) {
      expect(see.suggestion!.topic).toBe("osmosis");
      expect(see.suggestion!.seats.filter((seat) => seat.getsIt)).toHaveLength(1);
    }

    for (const { data } of browsers) expect(await data.answerSuggestion(groupId, true)).toEqual(OK);
    await eventually(() => {
      for (const browser of browsers) expect(groupOf(browser)).toMatchObject({ id: groupId, status: "open", messages: null });
    });
    for (const { data } of browsers) data.openChat(groupId);
    await eventually(() => {
      for (const browser of browsers) expect(groupOf(browser).messages).toEqual([]);
    });
    expect(await browsers[0]!.data.sendMessage(groupId, "Hi! Thursday works too.")).toEqual(OK);
    await eventually(() => {
      for (const browser of browsers) expect(groupOf(browser).messages).toMatchObject([{ text: "Hi! Thursday works too." }]);
    });
    for (const { see } of browsers) expect(see.messages, "not in the class chat").toEqual([]);

    const { id: meetingId } = groupOf(browsers[0]!).meeting!;
    for (const [i, { data }] of browsers.entries()) {
      expect(groupOf(browsers[0]!).meeting!.isSet).toBe(false);
      expect(await data.answerMeeting(groupId, meetingId, "yes"), `yes number ${i + 1}`).toEqual(OK);
    }
    await eventually(() => {
      for (const browser of browsers) expect(groupOf(browser).meeting).toMatchObject({ id: meetingId, isSet: true });
    });
    // One email each for the new group, and one each once the time is set.
    await eventually(() => expect(emailsTo(browsers)).toHaveLength(8));
    const subjects = emailsTo(browsers).map(({ subject }) => subject);
    expect(new Set(subjects.slice(0, 4))).toEqual(new Set(["A small group is ready for you"]));
    expect(new Set(subjects.slice(4))).toEqual(new Set(["Your group has a time to meet"]));
    expect(JSON.stringify(emailsTo(browsers)), "nothing about what the group is on").not.toContain("osmosis");

    const names = ["Maya Lopez", "Omar Haddad", "Lena Fischer", "Sam Lee"];
    for (const [i, { data }] of browsers.slice(0, 3).entries()) {
      expect(await data.agreeToNames(groupId, names[i]!)).toEqual(OK);
    }
    // Three of four have agreed. Nobody's browser knows, and nobody's holds a name.
    for (const { data } of browsers) data.openChat(groupId);
    for (const [i, browser] of browsers.entries()) {
      expect(groupOf(browser).names).toEqual({ shown: false, iAgreed: i < 3 });
      const all = JSON.stringify(browser.received);
      for (const [j, name] of names.entries()) if (j !== i) expect(all, `browser ${i}`).not.toContain(name);
    }
    expect(await browsers[3]!.data.agreeToNames(groupId, names[3]!)).toEqual(OK);
    await eventually(() => {
      for (const browser of browsers) {
        const seats = groupOf(browser).seats;
        expect(seats.map((seat) => seat.realName).sort()).toEqual([...names].sort());
      }
    });

    // Everything that reached a browser from the first tap on, live events and refusals included.
    for (const browser of browsers) {
      const all = JSON.stringify(browser.received);
      for (const { student } of browsers) {
        const [account] = await project.db.rows<{ id: string }>(
          "select id from rowmate.accounts_in_class where user_id = $1",
          [student.userId],
        );
        expect(all).not.toContain(account!.id);
        if (student === browser.student) continue;
        expect(all).not.toContain(student.userId);
        expect(all).not.toContain(student.email);
      }
    }
  });

  it("forms without a helper once the wait for one is over, because the app looks again", async () => {
    const { course, browsers } = await openClass(2);
    const [first] = browsers as [FakeBrowser];
    await first.data.tapLost({ text: "enzymes" });
    const { topicId } = first.see.taps.lost!;
    for (const { data } of browsers.slice(1)) await data.tapLost({ topicId });
    for (const { data } of browsers) await data.saveFreeTimes(["mon-day"]);
    await eventually(() => expect(browsers.at(-1)!.asked).toContain("find-groups"));
    for (const { see } of browsers) expect(see.suggestion).toBeNull();

    // Two minutes later in the database. The timer in the app is set for the same moment.
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    await first.data.saveFreeTimes(["mon-day"]);
    await vi.waitFor(() => expect(vi.getTimerCount()).toBeGreaterThan(0));
    await course.passMinutes(3);
    await vi.advanceTimersByTimeAsync(3 * 60_000);
    await eventually(() => {
      for (const { see } of browsers) expect(see.suggestion).toMatchObject({ topic: "enzymes" });
    });
    expect(first.see.suggestion!.seats.some((seat) => seat.getsIt)).toBe(false);
  });

  it("looks for another group after a no or after leaving", async () => {
    const { browsers } = await openClass(3);
    const [first, ...others] = browsers as [FakeBrowser, FakeBrowser, FakeBrowser, FakeBrowser];
    const groupId = await suggest(browsers);
    expect(await others[2]!.data.answerSuggestion(groupId, false)).toEqual(OK);
    expect(others[2]!.see.suggestion).toBeNull();
    // Three are enough, so the group goes on without them, and nobody is told who said no.
    for (const browser of [first, others[0]!, others[1]!]) await browser.data.answerSuggestion(groupId, true);
    await eventually(() => expect(groupOf(first)).toMatchObject({ status: "open", seats: { length: 3 } }));
    expect(await first.data.leaveGroup(groupId)).toEqual(OK);
    expect(first.see.groups).toEqual([]);
    expect(await first.data.sendMessage(groupId, "still here?")).toMatchObject({ ok: false });
  });
});

describe("open groups", () => {
  it("lets someone join from the list, read from then on, and see the time that was set", async () => {
    const { course, browsers } = await openClass(4);
    const [newcomer, ...members] = browsers as [FakeBrowser, ...FakeBrowser[]];
    const groupId = await course.openGroup(course.students.slice(0, 3));
    await project.passOnEvents();
    await eventually(() => expect(members[0]!.see.groups).toHaveLength(1));
    members[0]!.data.openChat(groupId);
    await course.say(course.students[0]!, "Before anyone else came", groupId);
    await eventually(() => expect(newcomer.see.openGroups).toMatchObject([{ id: groupId, taken: 3, meets: null }]));
    expect(members[0]!.see.openGroups, "not the ones they are in").toEqual([]);

    expect(await newcomer.data.joinOpenGroup(groupId)).toEqual(OK);
    expect(newcomer.see.groups).toMatchObject([{ id: groupId, status: "open", seats: { length: 4 } }]);
    expect(newcomer.see.openGroups).toEqual([]);
    newcomer.data.openChat(groupId);
    await eventually(() => expect(newcomer.see.groups[0]!.messages).toMatchObject([{ state: "joined", mine: true, text: "" }]));
    await eventually(() =>
      expect(members[0]!.see.groups[0]!.messages).toMatchObject([
        { text: "Before anyone else came" },
        { state: "joined", author: { id: newcomer.see.me.id } },
      ]),
    );
  });

  it("says that a group is gone without saying why", async () => {
    const { course, browsers } = await openClass(5);
    const [, , , late, tooLate] = browsers as FakeBrowser[];
    const groupId = await course.openGroup([course.owner, course.students[0]!, course.students[1]!]);
    await project.passOnEvents();
    await eventually(() => expect(tooLate!.see.openGroups).toHaveLength(1));
    tooLate!.loseLiveEvents();
    expect(await late!.data.joinOpenGroup(groupId)).toEqual(OK);
    expect(tooLate!.see.openGroups, "still on their screen").toHaveLength(1);
    expect(await tooLate!.data.joinOpenGroup(groupId)).toEqual({
      ok: false,
      message: "You can't join that group any more. It may be full by now. Pick another one.",
    });
    expect(tooLate!.see.openGroups).toEqual([]);
  });
});

describe("private messages", () => {
  it("go from a request to a chat, with a mark until they are seen", async () => {
    const { browsers } = await openClass(2);
    const [a, b, other] = browsers as [FakeBrowser, FakeBrowser, FakeBrowser];
    expect(await a.data.writePrivately(b.see.me.id, "Want to share notes?")).toEqual(OK);
    expect(a.see.privateChats).toMatchObject([{ person: { id: b.see.me.id }, status: "waiting", isNew: false, messages: null }]);
    const { id } = a.see.privateChats[0]!;
    a.data.openChat(id);
    await eventually(() => expect(a.see.privateChats[0]!.messages).toMatchObject([{ mine: true, text: "Want to share notes?" }]));
    await eventually(() => expect(b.see.privateChats).toMatchObject([{ id, status: "request", isNew: true }]));

    b.data.openChat(id);
    await eventually(() => expect(b.see.privateChats[0]).toMatchObject({ isNew: false, messages: [{ mine: false }] }));
    expect(await b.data.answerPrivateRequest(id, true)).toEqual(OK);
    await eventually(() => expect(a.see.privateChats[0]!.status).toBe("open"));
    await project.db.passSeconds();
    expect(await b.data.sendMessage(id, "Sure, after class?")).toEqual(OK);
    await eventually(() => expect(a.see.privateChats[0]).toMatchObject({ isNew: true, messages: [{}, { text: "Sure, after class?" }] }));

    // Nobody else hears of it, not even that something happened.
    expect(other.see.privateChats).toEqual([]);
    expect(JSON.stringify(other.received)).not.toContain(id);
    for (const { see } of browsers) expect(see.messages).toEqual([]);
  });

  it("look the same to the sender whether they were ignored or never arrived", async () => {
    const { browsers } = await openClass(2);
    const [a, ignores, isOff] = browsers as [FakeBrowser, FakeBrowser, FakeBrowser];
    expect(await isOff.data.setPrivateMessages(false)).toEqual(OK);
    expect(isOff.see.me.privateIsOn).toBe(false);
    for (const { see } of [ignores, isOff]) {
      await project.db.passSeconds();
      expect(await a.data.writePrivately(see.me.id, "Hi!")).toEqual(OK);
    }
    await eventually(() => expect(ignores.see.privateChats).toHaveLength(1));
    expect(await ignores.data.answerPrivateRequest(ignores.see.privateChats[0]!.id, false)).toEqual(OK);
    expect(ignores.see.privateChats).toEqual([]);
    expect(isOff.see.privateChats).toEqual([]);
    const [toOff, toIgnores] = a.see.privateChats.map(({ status, isNew }) => ({ status, isNew }));
    expect(toOff).toEqual(toIgnores);
    expect(toOff).toEqual({ status: "waiting", isNew: false });
  });

  it("disappear with a block, and come back with the person", async () => {
    const { browsers } = await openClass(1);
    const [a, b] = browsers as [FakeBrowser, FakeBrowser];
    await a.data.writePrivately(b.see.me.id, "Hi!");
    await eventually(() => expect(b.see.privateChats).toHaveLength(1));
    const { id, person } = b.see.privateChats[0]!;
    b.data.openChat(id);
    await eventually(() => expect(b.see.privateChats[0]!.messages).toHaveLength(1));
    expect(await b.data.blockPerson(person.id)).toEqual(OK);
    expect(b.see.privateChats).toEqual([]);
    expect(await b.data.unblockPerson(person.id)).toEqual(OK);
    expect(b.see.privateChats).toMatchObject([{ id, status: "request", messages: [{ text: "Hi!" }] }]);
  });
});

describe("what a student sets about themselves", () => {
  it("switches to a real name, and nothing that reaches a classmate links the two", async () => {
    const { browsers } = await openClass(1);
    const [me, classmate] = browsers as [FakeBrowser, FakeBrowser];
    const before = me.see.me;
    await me.data.sendMessage(null, "Under my nickname");
    await eventually(() => expect(classmate.see.messages).toHaveLength(1));
    const heard = classmate.received.length;
    expect(await me.data.switchToRealName("Mia Example")).toEqual(OK);
    expect(me.see.me).toMatchObject({ name: "Mia Example", kind: "real", realName: "Mia Example" });
    expect(me.see.me.id).not.toBe(before.id);
    expect(me.see.messages, "still theirs").toMatchObject([{ mine: true, author: { name: before.name } }]);
    await project.passOnEvents();
    expect(classmate.received, "not even an event").toHaveLength(heard);
    await project.db.passSeconds();
    await me.data.sendMessage(null, "Under my own");
    await eventually(() =>
      expect(classmate.see.messages.map(({ author }) => author)).toEqual([
        { id: before.id, name: before.name, kind: "nickname" },
        { id: me.see.me.id, name: "Mia Example", kind: "real" },
      ]),
    );
    expect(await me.data.switchToRealName("Mia Again")).toMatchObject({ ok: false });
  });

  it("keeps tags to the student until three share one", async () => {
    const { browsers } = await openClass(3);
    const [a, b, c, reader] = browsers as [FakeBrowser, FakeBrowser, FakeBrowser, FakeBrowser];
    for (const { data } of [a, b]) expect(await data.saveTags(["Commuter"], "Biology")).toEqual(OK);
    expect(a.see.me.tags).toEqual(["Biology", "Commuter"]);
    const look = () => reader.data.lookAtPerson(a.see.me.id);
    expect(await look()).toEqual({ id: a.see.me.id, name: a.see.me.name, kind: "nickname", tags: [], helping: null });
    await c.data.saveTags(["Commuter"], "");
    expect(await look()).toMatchObject({ tags: ["Commuter"] });
    expect(await reader.data.lookAtPerson(crypto.randomUUID())).toBeNull();
  });

  it("turns emails off and on for all classes", async () => {
    const { browsers } = await openClass(0);
    const [me] = browsers as [FakeBrowser];
    expect(me.see.me.emailsOn).toBe(true);
    expect(await me.data.setEmails(false)).toEqual(OK);
    expect(me.see.me.emailsOn).toBe(false);
    expect(await me.data.setEmails(true)).toEqual(OK);
    expect(me.see.me.emailsOn).toBe(true);
  });
});

describe("helpers and teachers", () => {
  it("lets a helper say yes, look after the class, and stop", async () => {
    const { browsers } = await openClass(2);
    const [owner, helper, student] = browsers as [FakeBrowser, FakeBrowser, FakeBrowser];
    const { id, name } = helper.see.me;
    expect(await owner.data.lookingAfter.askToHelp(id)).toEqual(OK);
    expect(await owner.data.lookAtPerson(id)).toMatchObject({ helping: "asked" });
    await eventually(() => expect(helper.see.helping).toMatchObject([{ id, name, accepted: false }]));
    expect(helper.see.reportsToReview, "not before they said yes").toBeNull();
    expect(await helper.data.answerHelpRequest(id, true)).toEqual(OK);
    expect(helper.see).toMatchObject({ helping: [{ id, accepted: true }], reportsToReview: 0 });
    expect(await student.data.lookAtPerson(id), "only the owner is told").toMatchObject({ helping: null });

    expect(await helper.data.lookingAfter.mutePerson(student.see.me.id)).toEqual(OK);
    expect(await helper.data.lookingAfter.replaceLink()).toMatchObject({ ok: false });
    expect(await helper.data.lookingAfter.loadSettings()).toMatchObject({ forOwner: null, muted: [{ id: student.see.me.id }] });
    await eventually(() => expect(owner.see.iAmMuted).toBe(false));
    const { version } = owner.see;
    const { forOwner, log } = await owner.data.lookingAfter.loadSettings();
    expect(owner.see.version, "a new version would load them again, without end").toBe(version);
    expect(forOwner).toMatchObject({ details: { name: "Biology 101", endings: ["unc.edu"] }, helpers: [{ id, accepted: true }] });
    expect(log).toMatchObject([
      { by: "helper", helper: name, action: "mute", about: student.see.me.name },
      { by: "you", helper: null, action: "ask-to-help", about: name },
    ]);
    expect(await helper.data.answerHelpRequest(id, false)).toEqual(OK);
    expect(helper.see).toMatchObject({ helping: [], reportsToReview: null });
  });

  it("lets a teacher into the class chat from now on, and nowhere else", async () => {
    const { course, browsers } = await openClass(1);
    const [owner, student] = browsers as [FakeBrowser, FakeBrowser];
    await student.data.sendMessage(null, "Before the teacher came");
    const teacher = await project.db.signUp();
    expect(await owner.data.lookingAfter.inviteTeacher(teacher.email)).toEqual(OK);
    const [invitation] = (await owner.data.lookingAfter.loadSettings()).forOwner!.invitations;
    expect(invitation).toMatchObject({ email: teacher.email });
    const link = new URL(invitation!.link);
    expect(link.origin + link.pathname).toBe("https://rowmate.test/join");
    await project.db.call(teacher, "join_class", {
      p_link: link.searchParams.get("class"), p_kind: "teacher", p_shown_name: "Dana Ruiz",
    });
    await project.passOnEvents();
    const theirs = await FakeBrowser.open(project, teacher, course.id);
    open.push(theirs);
    expect(theirs.see).toMatchObject({
      role: "teacher", me: { name: "Dana Ruiz", kind: "teacher" }, shareLink: null, course: { people: 2 },
      topics: [], groups: [], openGroups: [], privateChats: [], suggestion: null,
    });
    expect(theirs.see.messages).toMatchObject([{ state: "joined", mine: true }]);
    await eventually(() =>
      expect(student.see.messages).toMatchObject([{}, { state: "joined", author: { name: "Dana Ruiz", kind: "teacher" } }]),
    );
    expect(await theirs.data.writePrivately(student.see.me.id, "See me after class")).toMatchObject({ ok: false });
    expect(await theirs.data.tapFirstDay()).toMatchObject({ ok: false });

    expect(await theirs.data.sendMessage(null, "Hi all")).toEqual(OK);
    await eventually(() => expect(owner.see.messages).toHaveLength(3));
    expect(await owner.data.lookingAfter.removeTeacher(theirs.see.me.id)).toEqual(OK);
    expect(texts(owner.see), "their messages go with them").toEqual(["Before the teacher came"]);
    await eventually(() => expect(theirs.isOut).toBe(true));
    expect(browsers.some(({ isOut }) => isOut)).toBe(false);
    expect(await theirs.data.sendMessage(null, "Still here?")).toMatchObject({ ok: false });
  });
});

describe("similar wording", () => {
  it("offers what means the same, even when no word is shared", async () => {
    const { browsers } = await openClass(2);
    const [first, second, typing] = browsers as [FakeBrowser, FakeBrowser, FakeBrowser];
    await first.data.tapLost({ text: "osmosis" });
    await second.data.tapLost({ text: "Napoleon's wars" });
    expect(await typing.data.findSimilarTopics("why water moves")).toEqual([
      { id: first.see.taps.lost!.topicId, label: "osmosis", lost: null },
    ]);
  });
});

describe("a connection that comes and goes", () => {
  it("says so, keeps what is on screen, and catches up on everything", async () => {
    const { browsers } = await openClass(1);
    const [owner, student] = browsers as [FakeBrowser, FakeBrowser];
    await owner.data.sendMessage(null, "before");
    await eventually(() => expect(texts(student.see)).toEqual(["before"]));

    student.goOffline();
    expect(await student.data.sendMessage(null, "from a tunnel")).toEqual({
      ok: false,
      message: "That didn't go through. Check your connection and try again.",
    });
    expect(student.see).toMatchObject({ isOnline: false, messages: [{ text: "before" }] });
    await project.db.passSeconds();
    await owner.data.sendMessage(null, "meanwhile");
    expect(texts(student.see)).toEqual(["before"]);

    student.goOnline();
    await eventually(() => expect(student.see.isOnline).toBe(true));
    await eventually(() => expect(texts(student.see)).toEqual(["before", "meanwhile"]));
  });

  it("isn't fooled by an answer that was on its way when the connection dropped", async () => {
    const { browsers } = await openClass(1);
    const [, student] = browsers as [FakeBrowser, FakeBrowser];
    const arrive = student.holdAnswers();
    const sent = student.data.sendMessage(null, "Right before the tunnel");
    student.goOffline();
    window.dispatchEvent(new Event("offline"));
    const seen = new Set([student.see.isOnline]);
    student.data.subscribe(() => seen.add(student.see.isOnline));
    arrive();
    expect(await sent).toEqual(OK);
    expect([...seen]).toEqual([false]);

    student.goOnline();
    window.dispatchEvent(new Event("online"));
    await eventually(() => expect(student.see).toMatchObject({ isOnline: true, messages: [{ text: "Right before the tunnel" }] }));
  });

  it("says so when the connection dropped while the class was opening", async () => {
    const course = await TestClass.make(project.db, 1);
    const [student] = course.students as [Student];
    const browser = new FakeBrowser(project, student);
    open.push(browser);
    browser.data = await LiveClassData.open(browser.client, course.id, student.userId);
    browser.goOffline();
    vi.stubGlobal("navigator", { onLine: false });
    browser.disconnect = browser.data.connect();
    expect(browser.see.isOnline).toBe(false);
  });

  it("asks every ten seconds while live events can't get through", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const { browsers } = await openClass(1);
    const [owner, student] = browsers as [FakeBrowser, FakeBrowser];
    student.loseLiveEvents();
    await owner.data.sendMessage(null, "Did you get this?");
    await vi.advanceTimersByTimeAsync(9_000);
    expect(student.see.messages).toEqual([]);
    await vi.advanceTimersByTimeAsync(1_500);
    await vi.waitFor(() => expect(texts(student.see)).toEqual(["Did you get this?"]));
    expect(student.see.isOnline, "slower, but not offline").toBe(true);
  });

  it("asks nothing in a tab that nobody looks at, and catches up when it comes back", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const { browsers } = await openClass(1);
    const [owner, student] = browsers as [FakeBrowser, FakeBrowser];
    student.loseLiveEvents();
    Object.assign(document, { hidden: true });
    await vi.advanceTimersByTimeAsync(11_000);
    await owner.data.sendMessage(null, "Are you there?");
    const asked = student.asked.length;
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    expect(student.asked).toHaveLength(asked);
    Object.assign(document, { hidden: false });
    document.dispatchEvent(new Event("visibilitychange"));
    await vi.waitFor(() => expect(texts(student.see)).toEqual(["Are you there?"]));
  });

  it("asks nothing more once the class is closed", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const { browsers } = await openClass(1);
    const [owner, student] = browsers as [FakeBrowser, FakeBrowser];
    await student.data.tapFirstDay();
    await student.data.saveFreeTimes(["mon-day"]);
    await vi.advanceTimersByTimeAsync(1_000);
    student.disconnect();
    const asked = student.asked.length;
    await owner.data.sendMessage(null, "Anyone?");
    await vi.advanceTimersByTimeAsync(20 * 60_000);
    expect(student.asked).toHaveLength(asked);
  });
});

describe("safety", () => {
  it("swaps a message that was reported, hidden or removed, where it stands", async () => {
    const { browsers } = await openClass(4);
    const [owner, mean, ...readers] = browsers as [FakeBrowser, FakeBrowser, ...FakeBrowser[]];
    await owner.data.sendMessage(null, "Welcome");
    await mean.data.sendMessage(null, "Something unkind");
    await eventually(() => {
      for (const { see } of browsers) expect(texts(see)).toEqual(["Welcome", "Something unkind"]);
    });
    const { id } = mean.see.messages[1]!;
    expect(await readers[0]!.data.reportMessage(id, "mean")).toEqual(OK);
    expect(readers[0]!.see.messages[1], "at once, for whoever reported it").toMatchObject({ state: "reported", text: "" });
    await eventually(() => expect(owner.see.reportsToReview).toBe(1));
    expect(owner.see.messages[1]).toMatchObject({ state: "shown" });
    for (const { data } of readers.slice(1)) await data.reportMessage(id, "mean");
    await eventually(() => {
      for (const { see } of browsers) expect(see.messages).toMatchObject([{ text: "Welcome" }, { id, text: "" }]);
      expect(owner.see.messages[1]!.state).toBe("hidden");
    });

    expect(await mean.data.lookingAfter.reviewMessage(id, true), "not by its author").toMatchObject({ ok: false });
    expect(await owner.data.lookingAfter.reviewMessage(id, false)).toEqual(OK);
    expect(owner.see.reportsToReview).toBe(0);
    await eventually(() => {
      for (const { see } of browsers) expect(see.messages[1]).toMatchObject({ state: "removed", text: "" });
    });
  });

  it("drops a blocked name's messages, and brings them back in place", async () => {
    const { browsers } = await openClass(2);
    const [owner, spammer, reader] = browsers as [FakeBrowser, FakeBrowser, FakeBrowser];
    for (const [browser, text] of [[owner, "one"], [spammer, "buy my notes"], [owner, "two"]] as const) {
      await project.db.passSeconds();
      expect(await browser.data.sendMessage(null, text)).toEqual(OK);
    }
    await eventually(() => expect(texts(reader.see)).toEqual(["one", "buy my notes", "two"]));
    const { id } = spammer.see.me;
    expect(await reader.data.blockPerson(id)).toEqual(OK);
    expect(texts(reader.see)).toEqual(["one", "two"]);
    expect(reader.see.blocked).toMatchObject([{ id }]);
    await project.db.passSeconds();
    await spammer.data.sendMessage(null, "last chance");
    await owner.data.sendMessage(null, "three");
    await eventually(() => expect(texts(reader.see)).toEqual(["one", "two", "three"]));
    expect(texts(owner.see), "only for the reader").toContain("last chance");
    expect(await reader.data.unblockPerson(id)).toEqual(OK);
    expect(texts(reader.see)).toEqual(["one", "buy my notes", "two", "last chance", "three"]);
  });

  it("empties a chat that is turned off, and fills it again", async () => {
    const { browsers } = await openClass(1);
    const [owner, student] = browsers as [FakeBrowser, FakeBrowser];
    await student.data.sendMessage(null, "before");
    await owner.data.lookingAfter.setClassChat(false);
    await eventually(() => expect(student.see).toMatchObject({ chatIsOn: false, messages: [] }));
    await owner.data.lookingAfter.setClassChat(true);
    await eventually(() => expect(student.see).toMatchObject({ chatIsOn: true, messages: [{ text: "before" }] }));
  });

  it("ends a pause by itself on every screen", async () => {
    const { course, browsers } = await openClass(1);
    const [owner, student] = browsers as [FakeBrowser, FakeBrowser];
    expect(await owner.data.lookingAfter.pauseChat(60)).toEqual(OK);
    await eventually(() => expect(student.see.pausedUntil).not.toBeNull());
    expect(await student.data.sendMessage(null, "psst")).toMatchObject({ ok: false });
    await project.db.rows("update rowmate.classes set paused_until = now() + interval '700 ms' where id = $1", [course.id]);
    for (const { data, see } of browsers) {
      await data.clearTap("lost");
      expect(see.pausedUntil).not.toBeNull();
    }
    await eventually(() => {
      for (const { see } of browsers) expect(see.pausedUntil).toBeNull();
    });
    expect(await student.data.sendMessage(null, "we're back")).toEqual(OK);
  });

  it("takes a reported topic off the reporter's screen and out of their suggestions", async () => {
    const { browsers } = await openClass(3);
    const [owner, reader, ...rest] = browsers as [FakeBrowser, FakeBrowser, ...FakeBrowser[]];
    await owner.data.tapLost({ text: "Mr Smith's haircut" });
    const { topicId } = owner.see.taps.lost!;
    for (const { data } of rest) await data.tapLost({ topicId });
    await eventually(() => expect(reader.see.topics).toHaveLength(1));
    expect(await reader.data.reportTopic(topicId)).toEqual(OK);
    expect(reader.see.topics).toEqual([]);
    expect(await reader.data.findSimilarTopics("haircut")).toEqual([]);
    expect(await rest[0]!.data.findSimilarTopics("haircut")).toMatchObject([{ id: topicId, lost: 3 }]);
  });
});

describe("when an Edge Function is down", () => {
  it("compares words with the topics that are already here", async () => {
    const { browsers } = await openClass(3);
    const [first, second, third, typing] = browsers as [FakeBrowser, FakeBrowser, FakeBrowser, FakeBrowser];
    project.broken.add("similar-topics");
    await first.data.tapLost({ text: "osmosis" });
    expect(await typing.data.findSimilarTopics("osmos"), "below three it isn't here to find").toEqual([]);
    for (const { data } of [second, third]) await data.tapLost({ topicId: first.see.taps.lost!.topicId });
    await eventually(() => expect(typing.see.topics).toHaveLength(1));
    expect(await typing.data.findSimilarTopics("osmos")).toMatchObject([{ label: "osmosis", lost: 3 }]);
  });

  it("tries again for a group until the server can look", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const { browsers } = await openClass(2);
    project.broken.add("find-groups");
    for (const { data } of browsers) {
      expect(await data.tapFirstDay()).toEqual(OK);
      expect(await data.saveFreeTimes(["fri-day"])).toEqual(OK);
    }
    await vi.advanceTimersByTimeAsync(5_000);
    for (const { see } of browsers) expect(see.suggestion).toBeNull();
    project.broken.clear();
    await vi.advanceTimersByTimeAsync(31_000);
    await vi.waitFor(() => {
      for (const { see } of browsers) expect(see.suggestion).toMatchObject({ topic: null });
    });
  });
});
