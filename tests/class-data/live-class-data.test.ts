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
afterEach(() => {
  for (const browser of open) browser.close();
  open = [];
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
    expect(await a.data.sendMessage("Anyone else lost?")).toEqual(OK);
    expect(a.see.messages, "no waiting for the own message").toMatchObject([{ mine: true, text: "Anyone else lost?" }]);
    for (const { see } of [owner, b]) expect(see.messages).toEqual([]);
    await eventually(() => {
      for (const { see } of [owner, b]) expect(see.messages).toMatchObject([{ mine: false, author: { id: a.see.me.id } }]);
    });
    expect(await a.data.sendMessage("Me again")).toEqual({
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
    await owner.data.sendMessage("hello");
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
    for (const { data } of browsers) data.openGroupChat(groupId);
    await eventually(() => {
      for (const browser of browsers) expect(groupOf(browser).messages).toEqual([]);
    });
    expect(await browsers[0]!.data.sendGroupMessage(groupId, "Hi! Thursday works too.")).toEqual(OK);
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

    const names = ["Maya Lopez", "Omar Haddad", "Lena Fischer", "Sam Lee"];
    for (const [i, { data }] of browsers.slice(0, 3).entries()) {
      expect(await data.agreeToNames(groupId, names[i]!)).toEqual(OK);
    }
    // Three of four have agreed. Nobody's browser knows, and nobody's holds a name.
    for (const { data } of browsers) data.openGroupChat(groupId);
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
    expect(await first.data.sendGroupMessage(groupId, "still here?")).toMatchObject({ ok: false });
  });
});

describe("a connection that comes and goes", () => {
  it("says so, keeps what is on screen, and catches up on everything", async () => {
    const { browsers } = await openClass(1);
    const [owner, student] = browsers as [FakeBrowser, FakeBrowser];
    await owner.data.sendMessage("before");
    await eventually(() => expect(texts(student.see)).toEqual(["before"]));

    student.goOffline();
    expect(await student.data.sendMessage("from a tunnel")).toEqual({
      ok: false,
      message: "That didn't go through. Check your connection and try again.",
    });
    expect(student.see).toMatchObject({ isOnline: false, messages: [{ text: "before" }] });
    await project.db.passSeconds();
    await owner.data.sendMessage("meanwhile");
    expect(texts(student.see)).toEqual(["before"]);

    student.goOnline();
    await eventually(() => expect(student.see.isOnline).toBe(true));
    await eventually(() => expect(texts(student.see)).toEqual(["before", "meanwhile"]));
  });

  it("isn't fooled by an answer that was on its way when the connection dropped", async () => {
    const { browsers } = await openClass(1);
    const [, student] = browsers as [FakeBrowser, FakeBrowser];
    const arrive = student.holdAnswers();
    const sent = student.data.sendMessage("Right before the tunnel");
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
    await owner.data.sendMessage("Did you get this?");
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
    await owner.data.sendMessage("Are you there?");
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
    await owner.data.sendMessage("Anyone?");
    await vi.advanceTimersByTimeAsync(20 * 60_000);
    expect(student.asked).toHaveLength(asked);
  });
});

describe("safety", () => {
  it("swaps a message that was reported, hidden or removed, where it stands", async () => {
    const { browsers } = await openClass(4);
    const [owner, mean, ...readers] = browsers as [FakeBrowser, FakeBrowser, ...FakeBrowser[]];
    await owner.data.sendMessage("Welcome");
    await mean.data.sendMessage("Something unkind");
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
      expect(await browser.data.sendMessage(text)).toEqual(OK);
    }
    await eventually(() => expect(texts(reader.see)).toEqual(["one", "buy my notes", "two"]));
    const { id } = spammer.see.me;
    expect(await reader.data.blockPerson(id)).toEqual(OK);
    expect(texts(reader.see)).toEqual(["one", "two"]);
    expect(reader.see.blocked).toMatchObject([{ id }]);
    await project.db.passSeconds();
    await spammer.data.sendMessage("last chance");
    await owner.data.sendMessage("three");
    await eventually(() => expect(texts(reader.see)).toEqual(["one", "two", "three"]));
    expect(texts(owner.see), "only for the reader").toContain("last chance");
    expect(await reader.data.unblockPerson(id)).toEqual(OK);
    expect(texts(reader.see)).toEqual(["one", "buy my notes", "two", "last chance", "three"]);
  });

  it("empties a chat that is turned off, and fills it again", async () => {
    const { browsers } = await openClass(1);
    const [owner, student] = browsers as [FakeBrowser, FakeBrowser];
    await student.data.sendMessage("before");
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
    expect(await student.data.sendMessage("psst")).toMatchObject({ ok: false });
    await project.db.rows("update rowmate.classes set paused_until = now() + interval '700 ms' where id = $1", [course.id]);
    await owner.data.lookingAfter.loadSettings();
    await student.data.clearTap("lost");
    expect(student.see.pausedUntil).not.toBeNull();
    await eventually(() => {
      for (const { see } of browsers) expect(see.pausedUntil).toBeNull();
    });
    expect(await student.data.sendMessage("we're back")).toEqual(OK);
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
