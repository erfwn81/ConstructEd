import type { FreeTime } from "@/core/free-times.ts";
import type { ClassData, ClassSnapshot, Outcome, TapKind, TopicSuggestion } from "../types.ts";
import { createDemoState, STATE_VERSION, type DemoState } from "./state.ts";
import { DemoWorld } from "./world.ts";

const STORAGE_KEY = "rowmate-demo";

/**
 * The demo behind the same interface as a real class. It runs the simulated
 * world on real time and keeps it in this tab, so a reload carries on. Nothing
 * is sent anywhere.
 */
export class DemoClassData implements ClassData {
  readonly mode = "demo";
  readonly #storage: Storage | null;
  readonly #listeners = new Set<() => void>();
  #world: DemoWorld;
  #snapshot: ClassSnapshot;
  #timer: ReturnType<typeof setTimeout> | undefined;

  constructor(storage: Storage | null) {
    this.#storage = storage;
    this.#world = new DemoWorld(readState(storage) ?? newState());
    this.#world.advance(Date.now());
    this.#snapshot = this.#world.snapshot(Date.now());
  }

  subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    if (this.#listeners.size === 1) this.#wakeForNextEvent();
    return () => {
      this.#listeners.delete(listener);
      if (this.#listeners.size === 0) clearTimeout(this.#timer);
    };
  };

  getSnapshot = (): ClassSnapshot => this.#snapshot;

  sendMessage = (chatId: string | null, text: string) =>
    this.#act((now) => this.#world.sendMessage(chatId, text, now));
  loadOlderMessages = () => this.#act(() => this.#world.loadOlderMessages());
  /** Every chat of the demo is already in this tab. Only the mark for new messages goes away. */
  openChat = (chatId: string): void => {
    if (this.#world.sawPrivateChat(chatId)) this.#changed();
  };
  reportMessage = (messageId: string) => this.#act(() => this.#world.reportMessage(messageId));
  blockPerson = (identityId: string) => this.#act(() => this.#world.blockPerson(identityId));
  unblockPerson = (identityId: string) => this.#act(() => this.#world.unblockPerson(identityId));
  lookAtPerson = async (identityId: string) => this.#world.lookAtPerson(identityId);
  writePrivately = (identityId: string, text: string) =>
    this.#act((now) => this.#world.writePrivately(identityId, text, now));
  answerPrivateRequest = (chatId: string, accept: boolean) =>
    this.#act((now) => this.#world.answerPrivateRequest(chatId, accept, now));
  setPrivateMessages = (isOn: boolean) => this.#act(() => this.#world.setPrivateMessages(isOn));
  switchToRealName = (name: string) => this.#act(() => this.#world.switchToRealName(name));
  saveTags = (tags: readonly string[], major: string) => this.#act(() => this.#world.saveTags(tags, major));
  tapLost = (on: { topicId: string } | { text: string }) => this.#act((now) => this.#world.tapLost(on, now));
  tapGetsIt = (topicId: string) => this.#act((now) => this.#world.tapGetsIt(topicId, now));
  tapFirstDay = () => this.#act((now) => this.#world.tapFirstDay(now));
  clearTap = (kind: TapKind) => this.#act(() => this.#world.clearTap(kind));
  reportTopic = (topicId: string) => this.#act(() => this.#world.reportTopic(topicId));
  saveFreeTimes = (times: readonly FreeTime[]) => this.#act((now) => this.#world.saveFreeTimes(times, now));
  answerSuggestion = (groupId: string, accept: boolean) =>
    this.#act((now) => this.#world.answerSuggestion(groupId, accept, now));
  joinOpenGroup = (groupId: string) => this.#act((now) => this.#world.joinOpenGroup(groupId, now));
  leaveGroup = (groupId: string) => this.#act(() => this.#world.leaveGroup(groupId));
  answerMeeting = (groupId: string, meetingId: string, answer: "yes" | "another") =>
    this.#act((now) => this.#world.answerMeeting(groupId, meetingId, answer, now));
  agreeToNames = (groupId: string, realName: string | null) =>
    this.#act((now) => this.#world.agreeToNames(groupId, realName, now));

  findSimilarTopics = async (text: string): Promise<TopicSuggestion[]> =>
    this.#world.findSimilarTopics(text, Date.now());

  startOver = (): void => {
    this.#world = new DemoWorld(newState());
    this.#changed();
  };

  async #act(action: (now: number) => Outcome): Promise<Outcome> {
    const now = Date.now();
    this.#world.advance(now);
    const outcome = action(now);
    this.#changed();
    return outcome;
  }

  #changed(): void {
    this.#snapshot = this.#world.snapshot(Date.now());
    saveState(this.#storage, this.#world.state);
    for (const listener of this.#listeners) listener();
    if (this.#listeners.size > 0) this.#wakeForNextEvent();
  }

  #wakeForNextEvent(): void {
    clearTimeout(this.#timer);
    const next = this.#world.nextEventAt();
    if (next === null) return;
    this.#timer = setTimeout(
      () => {
        if (this.#world.advance(Date.now())) this.#changed();
        else this.#wakeForNextEvent();
      },
      Math.max(0, next - Date.now()),
    );
  }
}

function newState(): DemoState {
  return createDemoState(crypto.randomUUID(), Date.now());
}

function readState(storage: Storage | null): DemoState | null {
  try {
    const saved = JSON.parse(storage?.getItem(STORAGE_KEY) ?? "null") as DemoState | null;
    return saved?.version === STATE_VERSION ? saved : null;
  } catch {
    return null;
  }
}

/** Private windows may refuse storage. The demo works without it until a reload. */
function saveState(storage: Storage | null, state: DemoState): void {
  try {
    storage?.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Nothing to do: the demo is still in memory.
  }
}
