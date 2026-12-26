import {
  findNameProblem,
  findTextProblem,
  LONGEST_MESSAGE,
  LONGEST_TOPIC,
  TEXT_PROBLEM_WORDS,
  tidyTopic,
  waitBeforeSending,
} from "@/core/message-rules.ts";
import { DAY_NAMES, FREE_TIMES, sharedFreeTimes, splitFreeTime, type FreeTime } from "@/core/free-times.ts";
import { matchGroups, SMALLEST_GROUP } from "@/core/matching.ts";
import { meetingIsOver, suggestMeeting, wallClock } from "@/core/meeting.ts";
import { shownCount } from "@/core/counts.ts";
import { sameName } from "@/core/nicknames.ts";
import { createRandom, pickOne, randomInt, shuffle, type Random } from "@/core/random.ts";
import { findSimilar } from "@/core/similar.ts";
import { MAJOR_LENGTH, OTHER_TAGS, YEARS } from "@/core/tags.ts";
import type { ClassSnapshot, Outcome, Person, TapKind, TopicSuggestion } from "../types.ts";
import {
  AFTER_JOINING,
  AFTER_MEETING_SET,
  AFTER_NAMES,
  AFTER_NEW_TIME,
  AFTER_PRIVATE_YES,
  ANY_TOPIC,
  CHATTER,
  GROUP_HELLOS,
  MEETING_PLACES,
  PRIVATE_REQUEST,
  TOPICS,
} from "./content.ts";
import { chooseClassReply, chooseGroupReply, choosePrivateReply } from "./replies.ts";
import { activeTaps, buildSnapshot, countLost, groupsToJoin, lookAt, meetingId, topicsFor } from "./snapshot.ts";
import {
  makeId,
  ME,
  MESSAGES_PER_PAGE,
  type DemoEvent,
  type DemoGroup,
  type DemoMessage,
  type DemoPrivateChat,
  type DemoState,
} from "./state.ts";

const OK: Outcome = { ok: true };
const refuse = (message: string): Outcome => ({ ok: false, message });

/** How long the visitor watches seats light up before a group is suggested. */
const WATCH_MS = 7_000;
const MATCH_AFTER_TIMES_MS = 3_000;

/**
 * The simulated class: what the real server does for real classes, plus forty
 * classmates who react to the visitor. It has no timers and reads no clock.
 * Someone else tells it the time, so a test can run two minutes in an instant.
 */
export class DemoWorld {
  readonly state: DemoState;

  constructor(state: DemoState) {
    this.state = state;
  }

  snapshot(now: number): ClassSnapshot {
    return buildSnapshot(this.state, now);
  }

  nextEventAt(): number | null {
    return this.state.queue.reduce<number | null>(
      (soonest, { at }) => (soonest === null || at < soonest ? at : soonest),
      null,
    );
  }

  /** Plays everything that was due by `now`. Says whether anything happened. */
  advance(now: number): boolean {
    let played = false;
    for (;;) {
      const next = this.state.queue
        .filter((scheduled) => scheduled.at <= now)
        .sort((a, b) => a.at - b.at || a.order - b.order)[0];
      if (!next) return played;
      this.state.queue = this.state.queue.filter((scheduled) => scheduled !== next);
      this.#play(next.event, next.at);
      played = true;
    }
  }

  // --- Chats ---------------------------------------------------------------

  /** To the class, to one of the visitor's groups, or to one person. */
  sendMessage(chatId: string | null, text: string, now: number): Outcome {
    if (chatId === null) return this.#sendToClass(text, now);
    const privateChat = this.state.privateChats.find((chat) => chat.id === chatId);
    return privateChat ? this.#sendPrivately(privateChat, text, now) : this.#sendToGroup(chatId, text, now);
  }

  #sendToClass(text: string, now: number): Outcome {
    const problem = this.#findSendProblem(text, now);
    if (problem) return refuse(problem);
    const { state } = this;
    state.messages.push(this.#message(ME, text.trim(), now));
    state.lastSentAt = now;

    // Someone who read it writes to the visitor alone, once.
    for (const scheduled of state.queue) {
      if (scheduled.event.kind === "private-request") scheduled.at = Math.min(scheduled.at, now + 14_000);
    }
    for (const [i, person] of this.#callOn(2).entries()) {
      const reply = chooseClassReply(text, state, this.#random, i === 0);
      if (!reply) break;
      state.saidLines.push(reply);
      this.#plan(now + randomInt(this.#random, 2_200, 3_800) + i * 3_500, { kind: "say", person, text: reply });
    }
    return OK;
  }

  loadOlderMessages(): Outcome {
    this.state.olderMessages = Math.max(0, this.state.olderMessages - MESSAGES_PER_PAGE);
    return OK;
  }

  reportMessage(messageId: string): Outcome {
    const { messages, groups, privateChats } = this.state;
    const message = [{ messages }, ...groups, ...privateChats]
      .flatMap((chat) => chat.messages)
      .find(({ id }) => id === messageId);
    if (message?.person === ME) return refuse("That's your own message.");
    return this.#report(messageId);
  }

  // --- One classmate -------------------------------------------------------

  lookAtPerson(identityId: string): Person | null {
    return lookAt(this.state, identityId);
  }

  blockPerson(identityId: string): Outcome {
    const person = this.#findClassmate(identityId);
    if (typeof person !== "number") return person;
    this.state.blocked = [...new Set([...this.state.blocked, identityId])];
    return OK;
  }

  unblockPerson(identityId: string): Outcome {
    this.state.blocked = this.state.blocked.filter((id) => id !== identityId);
    return OK;
  }

  writePrivately(identityId: string, text: string, now: number): Outcome {
    const { state } = this;
    const person = this.#findClassmate(identityId);
    if (typeof person !== "number") return person;
    if (state.blocked.includes(identityId)) return refuse("You blocked this person. Unblock them first.");
    const known = state.privateChats.find((chat) => chat.person === person && !chat.underOldName);
    if (known) return this.#sendPrivately(known, text, now);
    const chat: DemoPrivateChat = { id: makeId("private", this.#random), person, status: "waiting", messages: [], seen: 0 };
    const outcome = this.#sendPrivately(chat, text, now);
    if (outcome.ok) state.privateChats.push(chat);
    return outcome;
  }

  #sendPrivately(chat: DemoPrivateChat, text: string, now: number): Outcome {
    const { state } = this;
    if (!state.privateIsOn) return refuse("Your private messages are off. Turn them on in the settings first.");
    if (chat.status === "waiting" && chat.messages.length > 0) return refuse("You can write again once they say yes.");
    const problem = this.#findSendProblem(text, now, chat.underOldName);
    if (problem) return refuse(problem);
    chat.messages.push(this.#message(ME, text.trim(), now, chat.underOldName));
    chat.seen = chat.messages.length;
    state.lastSentAt = now;
    this.#answerPrivately(chat, choosePrivateReply(text, chat, state, this.#random), now);
    // Writing back is a yes.
    if (chat.status !== "waiting") chat.status = "open";
    return OK;
  }

  answerPrivateRequest(chatId: string, accept: boolean, now: number): Outcome {
    const chat = this.state.privateChats.find(({ id, status }) => id === chatId && status === "request");
    if (!chat) return refuse("There is nothing to answer here.");
    chat.status = accept ? "open" : "ignored";
    if (accept) this.#answerPrivately(chat, AFTER_PRIVATE_YES[0]!, now);
    return OK;
  }

  #answerPrivately(chat: DemoPrivateChat, line: string | null, now: number): void {
    if (line === null) return;
    this.state.saidLines.push(`${chat.id} ${line}`);
    this.#plan(now + randomInt(this.#random, 2_400, 4_200), { kind: "private-say", chatId: chat.id, text: line });
  }

  /** Says whether that changed anything. */
  sawPrivateChat(chatId: string): boolean {
    const chat = this.state.privateChats.find(({ id }) => id === chatId);
    if (!chat || chat.seen === chat.messages.length) return false;
    chat.seen = chat.messages.length;
    return true;
  }

  // --- What the visitor sets about themselves -------------------------------

  setPrivateMessages(isOn: boolean): Outcome {
    this.state.privateIsOn = isOn;
    return OK;
  }

  /** The new name starts empty, as if someone new had come in. */
  switchToRealName(typed: string): Outcome {
    const { state } = this;
    const me = state.people[ME]!;
    const name = typed.trim().replace(/\s+/g, " ");
    if (me.kind === "real") return refuse("You already use your real name in this class.");
    const problem = findNameProblem(name);
    if (problem === "empty") return refuse("Type your name first.");
    if (problem) return refuse(TEXT_PROBLEM_WORDS[problem]);
    if (state.people.some((person) => person.kind === "nickname" && sameName(person.name, name))) {
      return refuse("That one is a nickname. Type your real name.");
    }
    const id = makeId("seat", this.#random);
    state.oldName = { id: me.id, name: me.name, tags: me.tags };
    state.turnedDown = state.turnedDown.map((ids) => ids.map((each) => (each === me.id ? id : each)));
    state.people[ME] = { ...me, id, name, kind: "real", realName: name, tags: [] };
    const old = [...state.groups.filter((group) => group.members.includes(ME)), ...state.privateChats];
    for (const each of old) each.underOldName = true;
    for (const message of [{ messages: state.messages }, ...old].flatMap((chat) => chat.messages)) {
      if (message.person === ME) message.underOldName = true;
    }
    return OK;
  }

  saveTags(tags: readonly string[], major: string): Outcome {
    const known = [...YEARS, ...OTHER_TAGS].filter((tag) => tags.includes(tag));
    const typed = major.trim().replace(/\s+/g, " ");
    const problem = typed && findTextProblem(typed, { longest: MAJOR_LENGTH, linksAllowed: false });
    if (problem) return refuse(TEXT_PROBLEM_WORDS[problem]);
    this.state.people[ME]!.tags = typed ? [typed, ...known] : known;
    return OK;
  }

  // --- The three buttons ---------------------------------------------------

  findSimilarTopics(text: string, now: number): TopicSuggestion[] {
    const taps = activeTaps(this.state, now);
    return findSimilar(text, topicsFor(this.state)).map(({ id, label }) => ({
      id,
      label,
      lost: shownCount(countLost(taps, id)),
    }));
  }

  tapLost(on: { topicId: string } | { text: string }, now: number): Outcome {
    if ("topicId" in on) {
      if (!this.#topic(on.topicId)) return refuse("That one is gone. Type what lost you instead.");
      return this.#tapAsVisitor("lost", on.topicId, now);
    }
    const label = tidyTopic(on.text);
    const problem = findTextProblem(label, { longest: LONGEST_TOPIC, linksAllowed: false });
    if (problem === "empty") return refuse("Say what lost you. One word is enough.");
    if (problem) return refuse(TEXT_PROBLEM_WORDS[problem]);
    // Two topics are never merged for the student, but two with the very same
    // words would look like a mistake, so ask which one they mean.
    if (this.state.topics.some((topic) => topic.label.toLowerCase() === label.toLowerCase())) {
      return refuse("A classmate wrote exactly that. Tap theirs, or add a few words to yours.");
    }
    const id = makeId("topic", this.#random);
    const outcome = this.#tapAsVisitor("lost", id, now);
    if (outcome.ok) this.state.topics.push({ id, label });
    return outcome;
  }

  tapGetsIt(topicId: string, now: number): Outcome {
    if (!this.#topic(topicId)) return refuse("That one is gone. Pick another.");
    return this.#tapAsVisitor("gets", topicId, now);
  }

  tapFirstDay(now: number): Outcome {
    return this.#tapAsVisitor("first-day", null, now);
  }

  clearTap(kind: TapKind): Outcome {
    this.state.taps = this.state.taps.filter((tap) => tap.person !== ME || tap.kind !== kind);
    return OK;
  }

  reportTopic(topicId: string): Outcome {
    return this.#report(topicId);
  }

  saveFreeTimes(times: readonly FreeTime[], now: number): Outcome {
    const chosen = FREE_TIMES.filter((time) => times.includes(time));
    if (chosen.length === 0) return refuse("Pick at least one time, so we can find people who are free too.");
    this.state.people[ME]!.freeTimes = chosen;
    this.#agreeOnATime();
    this.#planMatch(now);
    return OK;
  }

  // --- Groups --------------------------------------------------------------

  answerSuggestion(groupId: string, accept: boolean, now: number): Outcome {
    const group = this.#group(groupId);
    if (!group || group.status !== "gathering") return refuse("That group is no longer waiting for you.");
    if (accept) {
      this.#accept(group, ME, now);
      return OK;
    }
    group.status = "closed";
    const { state } = this;
    state.turnedDown.push(group.members.map((member) => state.people[member]!.id));
    state.queue = state.queue.filter(({ event }) => !("groupId" in event && event.groupId === groupId));
    // The others carry on without the visitor, who stays on the list.
    const others = group.members.filter((member) => member !== ME);
    if (others.length >= SMALLEST_GROUP) {
      this.#plan(now + 2_000, { kind: "untap", people: others, topicId: group.topicId });
    }
    for (const tap of this.#myTaps(now)) this.#bringCompany(tap.kind, tap.topicId, now);
    this.#planMatch(now);
    return OK;
  }

  joinOpenGroup(groupId: string, now: number): Outcome {
    const { state } = this;
    const group = groupsToJoin(state, now).find(({ id }) => id === groupId);
    if (!group || group.members.some((member) => state.blocked.includes(state.people[member]!.id))) {
      // One answer for every reason, as in a real class. A reason could tell who is in the group.
      state.turnedAway.push(groupId);
      return refuse("You can't join that group any more. It may be full by now. Pick another one.");
    }
    const { freeTimes, name } = state.people[ME]!;
    if (this.#myTaps(now).some((tap) => tap.kind === "gets" && tap.topicId === group.topicId)) group.helpers.push(ME);
    group.members.push(ME);
    group.accepted.push(ME);
    if (freeTimes.length > 0) group.sharedTimes = sharedFreeTimes([group.sharedTimes, freeTimes]);
    group.messages.push(this.#message(ME, null, now));
    this.#untap([ME], group.topicId);

    const { meeting } = group;
    if (meeting?.isSet) {
      // The list said when they meet, so joining is a yes to that.
      meeting.yes.push(ME);
    } else if (!meeting || !group.sharedTimes.includes(meeting.option.freeTime)) {
      this.#suggestMeeting(group, (meeting?.round ?? -1) + 1, now);
    } else {
      this.#askForYes(group, now);
    }
    const [greeter] = shuffle(this.#random, this.#others(group));
    this.#sayInGroup(group, greeter, AFTER_JOINING, now + 1_600, { name });
    this.#breakTheIce(group, now + 3_500);
    return OK;
  }

  leaveGroup(groupId: string): Outcome {
    const group = this.#openGroup(groupId);
    if (!group) return refuse("That can wait until the group is together.");
    const { state } = this;
    group.status = "closed";
    state.turnedDown.push(group.members.map((member) => state.people[member]!.id));
    state.queue = state.queue.filter(({ event }) => !("groupId" in event && event.groupId === groupId));
    return OK;
  }

  #sendToGroup(groupId: string, text: string, now: number): Outcome {
    const group = this.#openGroup(groupId);
    if (!group) return refuse("This chat opens when everyone has answered.");
    const problem = this.#findSendProblem(text, now, group.underOldName);
    if (problem) return refuse(problem);
    group.messages.push(this.#message(ME, text.trim(), now, group.underOldName));
    this.state.lastSentAt = now;

    const reply = chooseGroupReply(text, group, this.state, this.#random);
    if (reply) {
      const at = now + randomInt(this.#random, 2_000, 3_600);
      if (reply.kind === "explain") this.#plan(at, { kind: "explain", groupId });
      else {
        this.state.saidLines.push(`${groupId} ${reply.text}`);
        this.#plan(at, { kind: "group-say", groupId, person: reply.person, text: reply.text });
      }
    }
    return OK;
  }

  answerMeeting(groupId: string, id: string, answer: "yes" | "another", now: number): Outcome {
    const group = this.#openGroup(groupId);
    const isOver =
      group?.meeting && meetingIsOver(group.meeting.option, group.meeting.isSet, wallClock(now));
    if (!group?.meeting || (group.meeting.isSet && !isOver) || meetingId(group) !== id) {
      return refuse("The meeting changed while you were answering. Look again.");
    }
    if (answer === "yes" && isOver) return refuse("That time has passed. Ask for another.");
    if (answer === "yes") {
      this.#sayYesToMeeting(group, ME, now);
      return OK;
    }
    this.#suggestMeeting(group, group.meeting.round + 1, now);
    const [speaker] = shuffle(this.#random, this.#others(group));
    this.#sayInGroup(group, speaker, AFTER_NEW_TIME, now + 4_000);
    return OK;
  }

  agreeToNames(groupId: string, realName: string | null, now: number): Outcome {
    const group = this.#openGroup(groupId);
    if (!group) return refuse("Names can wait until the group is together.");
    if (group.namesShown) return OK;
    if (realName === null) {
      group.nameVotes = group.nameVotes.filter((voter) => voter !== ME);
      return OK;
    }
    const problem = findNameProblem(realName);
    if (problem === "empty") return refuse("Type the name your group should see.");
    if (problem) return refuse(TEXT_PROBLEM_WORDS[problem]);
    this.state.people[ME]!.realName = realName.trim();
    group.nameVotes = [...new Set([...group.nameVotes, ME])];
    for (const [i, person] of this.#others(group).entries()) {
      this.#plan(now + 2_000 + i * 1_500, { kind: "agree-to-names", groupId, person });
    }
    return OK;
  }

  // --- What happens over time ----------------------------------------------

  #play(event: DemoEvent, now: number): void {
    const { state } = this;
    switch (event.kind) {
      case "chatter": {
        const line = CHATTER[state.chatterSaid];
        const [person] = this.#callOn(1);
        if (line === undefined || person === undefined) return;
        state.messages.push(this.#message(person, line, now));
        state.chatterSaid += 1;
        this.#plan(now + randomInt(this.#random, 9_000, 16_000), { kind: "chatter" });
        return;
      }
      case "say":
        state.messages.push(this.#message(event.person, event.text, now));
        return;
      case "tap":
        // The class only stirs by itself until the visitor joins in.
        if (event.because === "background" && this.#myTaps(now).length > 0) return;
        state.taps = state.taps.filter((tap) => tap.person !== event.person);
        state.taps.push({ person: event.person, kind: event.tap, topicId: event.topicId, at: now });
        return;
      case "untap":
        this.#untap(event.people, event.topicId);
        return;
      case "match":
        this.#match(now);
        return;
      case "accept": {
        const group = this.#group(event.groupId);
        if (group?.status === "gathering") this.#accept(group, event.person, now);
        return;
      }
      case "group-say": {
        const group = this.#openGroup(event.groupId);
        group?.messages.push(this.#message(event.person, event.text, now));
        return;
      }
      case "explain": {
        const group = this.#openGroup(event.groupId);
        const helper = group?.helpers.find((person) => person !== ME);
        const line = group && this.#linesFor(group).explains[group.explained];
        if (!group || helper === undefined || line === undefined) return;
        group.explained += 1;
        group.messages.push(this.#message(helper, line, now));
        return;
      }
      case "meeting-yes": {
        const group = this.#openGroup(event.groupId);
        if (group?.meeting?.round === event.round) this.#sayYesToMeeting(group, event.person, now);
        return;
      }
      case "agree-to-names": {
        const group = this.#openGroup(event.groupId);
        // If the visitor changed their mind, the others are asked again later.
        if (!group || group.namesShown || !group.nameVotes.includes(ME)) return;
        group.nameVotes = [...new Set([...group.nameVotes, event.person])];
        if (group.nameVotes.length === group.members.length) this.#showNames(group, now);
        return;
      }
      case "private-request": {
        const [person] = this.#callOn(1, state.privateChats.map((chat) => chat.person));
        if (!state.privateIsOn || person === undefined) return;
        state.privateChats.push({
          id: makeId("private", this.#random),
          person,
          status: "request",
          messages: [this.#message(person, PRIVATE_REQUEST, now)],
          seen: 0,
        });
        return;
      }
      case "private-say": {
        const chat = state.privateChats.find(({ id }) => id === event.chatId);
        // Nothing gets through a block, or while private messages are off.
        if (!chat || !state.privateIsOn || state.blocked.includes(state.people[chat.person]!.id)) return;
        chat.messages.push(this.#message(chat.person, event.text, now));
        chat.status = "open";
        return;
      }
    }
  }

  #tapAsVisitor(kind: TapKind, topicId: string | null, now: number): Outcome {
    const { state } = this;
    if (state.groups.some((group) => group.topicId === topicId && this.#isMine(group))) {
      return refuse("You already have a group for this. Open it from the top of the page.");
    }
    state.taps = state.taps.filter((tap) => tap.person !== ME || tap.kind !== kind);
    state.taps.push({ person: ME, kind, topicId, at: now });
    this.#bringCompany(kind, topicId, now);
    if (state.people[ME]!.freeTimes.length > 0) this.#planMatch(now);
    return OK;
  }

  /**
   * Classmates who tap because the visitor did, a moment apart, so the visitor
   * can watch the seats light up. They will be free when the visitor is.
   */
  #bringCompany(kind: TapKind, topicId: string | null, now: number): void {
    const taps = activeTaps(this.state, now).filter((tap) => tap.person !== ME);
    const wanting = taps.filter((tap) => tap.kind === (kind === "first-day" ? "first-day" : "lost") && tap.topicId === topicId).length;
    const join = kind === "first-day" ? "first-day" : "lost";
    const wanted: TapKind[] = Array.from({ length: Math.max(2, 4 - wanting) }, () => join);
    if (kind === "lost") wanted.splice(2, 0, "gets");
    const people = this.#callOn(wanted.length, this.#involved(now));
    this.state.company.people.push(...people);
    this.#agreeOnATime();
    for (const [i, person] of people.entries()) {
      this.#plan(now + 1_200 + i * 1_400, { kind: "tap", person, tap: wanted[i]!, topicId, because: "visitor" });
    }
  }

  /** Gives the visitor's company one free time that the visitor has too. */
  #agreeOnATime(): void {
    const { company, people } = this.state;
    const mine = people[ME]!.freeTimes;
    if (mine.length === 0) return;
    if (company.freeTime === null || !mine.includes(company.freeTime)) {
      company.freeTime = pickOne(this.#random, mine);
    }
    for (const person of company.people) {
      const times = new Set([...people[person]!.freeTimes, company.freeTime]);
      people[person]!.freeTimes = FREE_TIMES.filter((time) => times.has(time));
    }
  }

  #planMatch(now: number): void {
    const latestTap = Math.max(...this.#myTaps(now).map((tap) => tap.at));
    if (!Number.isFinite(latestTap)) return;
    this.state.queue = this.state.queue.filter(({ event }) => event.kind !== "match");
    this.#plan(Math.max(now + MATCH_AFTER_TIMES_MS, latestTap + WATCH_MS), { kind: "match" });
  }

  /** Runs the same matching function as a real class over everyone who tapped. */
  #match(now: number): void {
    const { state } = this;
    const mine = this.#myTaps(now);
    const waiting = state.groups.some((group) => group.status === "gathering");
    if (mine.length === 0 || waiting || state.people[ME]!.freeTimes.length === 0) return;

    const taps = activeTaps(state, now);
    const iHelpOn = mine.find((tap) => tap.kind === "gets")?.topicId;
    const byKind = (kind: TapKind) => taps.filter((tap) => tap.kind === kind);
    const topicTaps = (kind: TapKind) =>
      byKind(kind).map((tap) => ({ personId: state.people[tap.person]!.id, topicId: tap.topicId ?? "" }));
    const me = state.people[ME]!.id;
    const { groups } = matchGroups({
      seed: `${state.seed} ${state.draws}`,
      people: state.people,
      lost: topicTaps("lost"),
      // When the visitor offers to help, the other helpers step back.
      helpers: topicTaps("gets").filter((tap) => tap.topicId !== iHelpOn || tap.personId === me),
      firstDay: byKind("first-day").map((tap) => state.people[tap.person]!.id),
      blocks: state.blocked.map((id) => [me, id]),
      turnedDown: state.turnedDown,
      // A helper is always a moment away in this class, so hold out for one.
      waitForHelper: state.topics.map((topic) => topic.id),
    });
    const found = groups.find((group) => group.memberIds.includes(me));

    // Too few helpers to go round, or an uneven number of people. One more
    // classmate joins and the app looks again.
    if (!found) {
      const [person] = this.#callOn(1, this.#involved(now));
      const tap = mine[0]!;
      if (person === undefined) return;
      state.company.people.push(person);
      this.#agreeOnATime();
      const kind = tap.kind === "lost" ? "gets" : tap.kind === "gets" ? "lost" : "first-day";
      this.#plan(now + 500, { kind: "tap", person, tap: kind, topicId: tap.topicId, because: "visitor" });
      this.#plan(now + 1_000, { kind: "match" });
      return;
    }

    const indexOf = (id: string) => state.people.findIndex((person) => person.id === id);
    const group: DemoGroup = {
      id: makeId("group", this.#random),
      topicId: found.topicId,
      members: found.memberIds.map(indexOf),
      helpers: found.helperIds.map(indexOf),
      sharedTimes: found.sharedTimes,
      status: "gathering",
      accepted: [],
      messages: [],
      meeting: null,
      nameVotes: [],
      namesShown: false,
      explained: 0,
    };
    state.groups.push(group);
    for (const [i, person] of this.#others(group).entries()) {
      this.#plan(now + 2_000 + i * 1_500, { kind: "accept", groupId: group.id, person });
    }
  }

  #accept(group: DemoGroup, person: number, now: number): void {
    group.accepted = [...new Set([...group.accepted, person])];
    if (group.accepted.length < group.members.length) return;
    group.status = "open";
    this.#untap(group.members, group.topicId);
    this.state.company.people = this.state.company.people.filter((p) => !group.members.includes(p));
    this.#suggestMeeting(group, 0, now);
    this.#breakTheIce(group, now);
    // Another tap may still be waiting for its own group.
    if (this.#myTaps(now).length > 0) this.#planMatch(now);
  }

  #breakTheIce(group: DemoGroup, now: number): void {
    const others = this.#others(group);
    const helper = others.find((person) => group.helpers.includes(person));
    const lost = shuffle(this.#random, others.filter((person) => person !== helper));
    const { asks } = this.#linesFor(group);
    if (group.topicId === null) {
      for (const [i, person] of others.slice(0, 2).entries()) {
        this.#sayInGroup(group, person, GROUP_HELLOS.firstDay, now + 1_000 + i * 3_000);
      }
      return;
    }
    if (helper !== undefined) {
      this.#sayInGroup(group, helper, GROUP_HELLOS.helper, now + 1_000);
      this.#sayInGroup(group, lost[0], asks, now + 4_000);
      this.#plan(now + 8_000, { kind: "explain", groupId: group.id });
      return;
    }
    const hello = group.helpers.includes(ME) ? GROUP_HELLOS.toHelper : GROUP_HELLOS.noHelper;
    this.#sayInGroup(group, lost[0], hello, now + 1_000);
    this.#sayInGroup(group, lost[1] ?? lost[0], asks, now + 4_000);
  }

  #suggestMeeting(group: DemoGroup, round: number, now: number): void {
    const option = suggestMeeting({
      sharedTimes: group.sharedTimes,
      places: MEETING_PLACES,
      now: wallClock(now),
      askedAgain: round,
    });
    if (!option) return;
    group.meeting = { round, option, yes: [], isSet: false };
    this.#askForYes(group, now);
  }

  /** The others say yes to the time, one after the other. */
  #askForYes(group: DemoGroup, now: number): void {
    const { round, yes } = group.meeting!;
    for (const [i, person] of this.#others(group).filter((member) => !yes.includes(member)).entries()) {
      this.#plan(now + 3_500 + i * 1_800, { kind: "meeting-yes", groupId: group.id, person, round });
    }
  }

  #sayYesToMeeting(group: DemoGroup, person: number, now: number): void {
    const { meeting } = group;
    if (!meeting || meeting.isSet) return;
    meeting.yes = [...new Set([...meeting.yes, person])];
    if (meeting.yes.length < group.members.length) return;
    meeting.isSet = true;
    const day = DAY_NAMES[splitFreeTime(meeting.option.freeTime).day];
    const [speaker] = shuffle(this.#random, this.#others(group));
    this.#sayInGroup(group, speaker, AFTER_MEETING_SET, now + 1_800, { day });
  }

  #showNames(group: DemoGroup, now: number): void {
    group.namesShown = true;
    const name = this.state.people[ME]!.realName.split(/\s+/)[0]!;
    for (const [i, person] of shuffle(this.#random, this.#others(group)).slice(0, 2).entries()) {
      this.#sayInGroup(group, person, AFTER_NAMES, now + 2_500 + i * 3_500, { name });
    }
  }

  // --- Small helpers -------------------------------------------------------

  /** Seeded, and it picks up where it left off after a reload. */
  readonly #random: Random = () => {
    this.state.draws += 1;
    return createRandom(`${this.state.seed} ${this.state.draws}`)();
  };

  #report(id: string): Outcome {
    this.state.reported = [...new Set([...this.state.reported, id])];
    return OK;
  }

  #plan(at: number, event: DemoEvent): void {
    const order = 1 + Math.max(0, ...this.state.queue.map((scheduled) => scheduled.order));
    this.state.queue.push({ at, order, event });
  }

  /** Plans a line that has not been said in this group yet. */
  #sayInGroup(
    group: DemoGroup,
    person: number | undefined,
    lines: readonly string[],
    at: number,
    fill: { day?: string; name?: string } = {},
  ): void {
    const line = lines.find((text) => !this.state.saidLines.includes(`${group.id} ${text}`));
    if (person === undefined || line === undefined) return;
    this.state.saidLines.push(`${group.id} ${line}`);
    const text = line.replace("{day}", fill.day ?? "").replace("{name}", fill.name ?? "");
    this.#plan(at, { kind: "group-say", groupId: group.id, person, text });
  }

  /** The visitor's index is taken for granted, so this is about anyone else. */
  #findClassmate(identityId: string): number | Outcome {
    const { people, oldName } = this.state;
    const person = people.findIndex(({ id }) => id === identityId);
    if (person === ME || oldName?.id === identityId) return refuse("That's you.");
    return person < 0 ? refuse("That person isn't in this class.") : person;
  }

  #findSendProblem(text: string, now: number, underOldName = false): string | null {
    const linksAllowed = this.state.people[ME]!.kind === "real" && !underOldName;
    const problem = findTextProblem(text, { longest: LONGEST_MESSAGE, linksAllowed });
    if (problem) return TEXT_PROBLEM_WORDS[problem];
    if (waitBeforeSending(this.state.lastSentAt, now) > 0) {
      return "One message every few seconds. Try again in a moment.";
    }
    return null;
  }

  #message(person: number, text: string | null, sentAt: number, underOldName = false): DemoMessage {
    const message = { id: makeId("msg", this.#random), person, text, sentAt };
    return underOldName ? { ...message, underOldName } : message;
  }

  #topic(id: string) {
    return this.state.topics.find((topic) => topic.id === id);
  }

  #group(id: string): DemoGroup | undefined {
    return this.state.groups.find((group) => group.id === id);
  }

  /** A group that is together, with the visitor in it. */
  #openGroup(id: string): DemoGroup | undefined {
    const group = this.#group(id);
    return group && this.#isMine(group) ? group : undefined;
  }

  #isMine(group: DemoGroup): boolean {
    return group.status === "open" && group.members.includes(ME);
  }

  #others(group: DemoGroup): number[] {
    return group.members.filter((member) => member !== ME);
  }

  #linesFor(group: DemoGroup): { asks: readonly string[]; explains: readonly string[] } {
    return TOPICS.find((topic) => topic.id === group.topicId) ?? ANY_TOPIC;
  }

  #myTaps(now: number) {
    return activeTaps(this.state, now).filter((tap) => tap.person === ME);
  }

  #untap(people: readonly number[], topicId: string | null): void {
    this.state.taps = this.state.taps.filter((tap) => !people.includes(tap.person) || tap.topicId !== topicId);
  }

  /**
   * Classmates for something new. The ones with nothing going on come first: no
   * tap, no plan to tap and no group. After a few groups there are too few of
   * them, and the others join in again.
   */
  #callOn(count: number, except: readonly number[] = []): number[] {
    const { state } = this;
    const busy = new Set([
      ...state.taps.map((tap) => tap.person),
      ...state.company.people,
      ...state.groups.filter((group) => group.status !== "closed").flatMap((group) => group.members),
      ...this.#aboutToTap(),
    ]);
    const people = shuffle(this.#random, [...state.people.keys()]).filter(
      (person) => person !== ME && !except.includes(person) && !state.blocked.includes(state.people[person]!.id),
    );
    return [...people.filter((person) => !busy.has(person)), ...people.filter((person) => busy.has(person))].slice(0, count);
  }

  /** Classmates who are on one of the visitor's things already, or about to be. */
  #involved(now: number): number[] {
    const { taps, groups } = this.state;
    const mine = this.#myTaps(now).map((tap) => tap.topicId);
    return [
      ...taps.filter((tap) => mine.includes(tap.topicId)).map((tap) => tap.person),
      ...groups
        .filter((group) => group.status !== "closed" && mine.includes(group.topicId))
        .flatMap((group) => group.members),
      ...this.#aboutToTap(),
    ];
  }

  #aboutToTap(): number[] {
    return this.state.queue.flatMap(({ event }) => (event.kind === "tap" ? [event.person] : []));
  }
}
