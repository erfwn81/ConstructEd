import { findNameProblem, findTextProblem, LONGEST_MESSAGE, LONGEST_TOPIC, TEXT_PROBLEM_WORDS, tidyTopic, waitBeforeSending } from "@/core/message-rules.ts";
import { DAY_NAMES, FREE_TIMES, splitFreeTime, type FreeTime } from "@/core/free-times.ts";
import { matchGroups, SMALLEST_GROUP } from "@/core/matching.ts";
import { meetingIsOver, suggestMeeting, wallClock } from "@/core/meeting.ts";
import { shownCount } from "@/core/counts.ts";
import { createRandom, pickOne, randomInt, shuffle, type Random } from "@/core/random.ts";
import { findSimilar } from "@/core/similar.ts";
import type { ClassSnapshot, Outcome, TapKind, TopicSuggestion } from "../types.ts";
import { AFTER_MEETING_SET, AFTER_NAMES, AFTER_NEW_TIME, ANY_TOPIC, CHATTER, GROUP_HELLOS, MEETING_PLACES, TOPICS } from "./content.ts";
import { chooseClassReply, chooseGroupReply } from "./replies.ts";
import { activeTaps, buildSnapshot, countLost, meetingId, topicsFor } from "./snapshot.ts";
import { makeId, ME, MESSAGES_PER_PAGE, type DemoEvent, type DemoGroup, type DemoState } from "./state.ts";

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

  // --- Class chat ----------------------------------------------------------

  sendMessage(text: string, now: number): Outcome {
    const problem = this.#findSendProblem(text, now);
    if (problem) return refuse(problem);
    const { state } = this;
    state.messages.push(this.#message(ME, text.trim(), now));
    state.lastSentAt = now;

    const talkers = shuffle(this.#random, this.#idlePeople());
    for (let i = 0; i < 2; i++) {
      const reply = chooseClassReply(text, state, this.#random, i === 0);
      const person = talkers[i];
      if (!reply || person === undefined) break;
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
    const message = [...this.state.messages, ...this.state.groups.flatMap((group) => group.messages)].find(
      ({ id }) => id === messageId,
    );
    if (message?.person === ME) return refuse("That's your own message.");
    return this.#report(messageId);
  }

  blockPerson(identityId: string): Outcome {
    const { state } = this;
    if (state.people[ME]!.id === identityId) return refuse("That's you.");
    if (!state.people.some((person) => person.id === identityId)) return refuse("That person isn't in this class.");
    state.blocked = [...new Set([...state.blocked, identityId])];
    return OK;
  }

  unblockPerson(identityId: string): Outcome {
    this.state.blocked = this.state.blocked.filter((id) => id !== identityId);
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

  leaveGroup(groupId: string): Outcome {
    const group = this.#openGroup(groupId);
    if (!group) return refuse("That can wait until the group is together.");
    const { state } = this;
    group.status = "closed";
    state.turnedDown.push(group.members.map((member) => state.people[member]!.id));
    state.queue = state.queue.filter(({ event }) => !("groupId" in event && event.groupId === groupId));
    return OK;
  }

  sendGroupMessage(groupId: string, text: string, now: number): Outcome {
    const group = this.#openGroup(groupId);
    if (!group) return refuse("This chat opens when everyone has answered.");
    const problem = this.#findSendProblem(text, now);
    if (problem) return refuse(problem);
    group.messages.push(this.#message(ME, text.trim(), now));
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
        const person = pickOne(this.#random, this.#idlePeople());
        if (line === undefined) return;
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
    }
  }

  #tapAsVisitor(kind: TapKind, topicId: string | null, now: number): Outcome {
    const { state } = this;
    if (state.groups.some((group) => group.status === "open" && group.topicId === topicId)) {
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
    const people = this.#idlePeople().slice(0, wanted.length);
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
      const [person] = this.#idlePeople();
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
    for (const [i, person] of this.#others(group).entries()) {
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

  #findSendProblem(text: string, now: number): string | null {
    const linksAllowed = this.state.people[ME]!.writesAsRealName;
    const problem = findTextProblem(text, { longest: LONGEST_MESSAGE, linksAllowed });
    if (problem) return TEXT_PROBLEM_WORDS[problem];
    if (waitBeforeSending(this.state.lastSentAt, now) > 0) {
      return "One message every few seconds. Try again in a moment.";
    }
    return null;
  }

  #message(person: number, text: string, sentAt: number) {
    return { id: makeId("msg", this.#random), person, text, sentAt };
  }

  #topic(id: string) {
    return this.state.topics.find((topic) => topic.id === id);
  }

  #group(id: string): DemoGroup | undefined {
    return this.state.groups.find((group) => group.id === id);
  }

  #openGroup(id: string): DemoGroup | undefined {
    const group = this.#group(id);
    return group?.status === "open" ? group : undefined;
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

  /** Classmates with nothing going on: no tap, no plan to tap, not blocked or in a group with the visitor. */
  #idlePeople(): number[] {
    const { state } = this;
    const busy = new Set([
      ME,
      ...state.taps.map((tap) => tap.person),
      ...state.company.people,
      ...state.groups.filter((group) => group.status !== "closed").flatMap((group) => group.members),
      ...state.queue.flatMap(({ event }) => (event.kind === "tap" ? [event.person] : [])),
    ]);
    return state.people.flatMap(({ id }, person) =>
      busy.has(person) || state.blocked.includes(id) ? [] : [person],
    );
  }
}
