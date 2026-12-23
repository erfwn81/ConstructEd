import type { SupabaseClient } from "@supabase/supabase-js";
import type { FreeTime } from "@/core/free-times.ts";
import { tidyTopic } from "@/core/message-rules.ts";
import { findSimilar } from "@/core/similar.ts";
import type {
  ChatMessage,
  ClassData,
  ClassDetails,
  ClassSettings,
  ClassSnapshot,
  LookingAfter,
  Outcome,
  ReportReason,
  StudyGroup,
  TapKind,
  TopicSuggestion,
} from "../types.ts";
import { listen } from "./listen.ts";
import { LiveChat, type MessagePage } from "./live-chat.ts";
import { oneAtATime } from "./one-at-a-time.ts";
import { ask, NoAnswer, outcomeOf } from "./supabase.ts";

/** What get_class answers: everything on the class screen except messages. */
interface ClassAnswer
  extends Pick<ClassSnapshot, "me" | "topics" | "firstDay" | "taps" | "suggestion" | "blocked" | "pausedUntil" | "iAmMuted" | "reportsToReview"> {
  course: ClassSnapshot["course"] & { room: string | null };
  link: string;
  role: "owner" | "student";
  chatOn: boolean;
  groups: Omit<StudyGroup, "messages" | "hasOlderMessages">[];
}

/** Live events bring news in a moment. This catches what they don't cover, such as taps that run out. */
const SLOW_MS = 5 * 60_000;
/** While live events can't get through. */
const FAST_MS = 10_000;
/** One event reaches the whole class. Spread the questions that follow. */
const SPREAD_MS = 300;
/** When the server couldn't look for a group. */
const LOOK_RETRY_MS = 30_000;
/** Suggestions while typing have to be quick, or they are in the way. */
const SIMILAR_WAIT_MS = 1_500;

/**
 * A real class behind the same interface as the demo. The database decides
 * everything: this only asks, shows the answer, and asks again when a live
 * event says that something changed.
 */
export class LiveClassData implements ClassData {
  readonly mode = "live";
  readonly #client: SupabaseClient;
  readonly #classId: string;
  readonly #userId: string;
  readonly #listeners = new Set<() => void>();
  readonly #classChat: LiveChat;
  readonly #groupChats = new Map<string, LiveChat>();
  readonly #reportedTopics = new Set<string>();
  #answer!: ClassAnswer;
  #snapshot!: ClassSnapshot;
  #isOnline = true;
  /** Goes up each time the browser says that its connection dropped or came back. */
  #connection = 0;

  /** Channels that are open right now. */
  readonly #joined = new Set<string>();
  #isConnected = false;
  #nextRefresh: ReturnType<typeof setTimeout> | undefined;
  #pauseEnds: ReturnType<typeof setTimeout> | undefined;
  #nextLook: ReturnType<typeof setTimeout> | undefined;
  #lastLookAt = 0;

  private constructor(client: SupabaseClient, classId: string, userId: string) {
    this.#client = client;
    this.#classId = classId;
    this.#userId = userId;
    this.#classChat = this.#newChat(null);
  }

  /** Loads a class, or throws a Refusal when this student isn't in it. */
  static async open(client: SupabaseClient, classId: string, userId: string): Promise<LiveClassData> {
    const data = new LiveClassData(client, classId, userId);
    await Promise.all([data.#loadClass(), data.#classChat.catchUp()]);
    data.#changed();
    return data;
  }

  subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  };

  getSnapshot = (): ClassSnapshot => this.#snapshot;

  // --- Staying up to date --------------------------------------------------

  /** Keeps the class up to date until the returned function is called. */
  connect = (): (() => void) => {
    this.#isConnected = true;
    const onMessage = ({ id }: { id?: string }) => {
      if (id) this.#soon(() => this.#updateMessage(id));
    };
    const stops = [
      this.#listen(`class:${this.#classId}`, {
        class: () => this.#soon(this.#refreshClass),
        messages: () => this.#soon(() => this.#catchUp(this.#classChat)),
        message: onMessage,
      }),
      this.#listen(`person:${this.#userId}`, {
        class: () => void this.#refreshClass(),
        group: ({ id }) => {
          void this.#refreshClass();
          const chat = id && this.#groupChats.get(id);
          if (chat) void this.#catchUp(chat);
        },
        message: onMessage,
      }),
    ];
    const onVisible = () => {
      if (!document.hidden) void this.#refresh();
    };
    const onOnline = () => {
      this.#connection += 1;
      void this.#refresh();
    };
    const onOffline = () => {
      this.#connection += 1;
      this.#setOnline(false);
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    // It may have dropped before anyone was listening.
    if (navigator.onLine === false) onOffline();
    this.#planRefresh();

    return () => {
      this.#isConnected = false;
      this.#joined.clear();
      for (const stop of stops) stop();
      for (const timer of [this.#nextRefresh, this.#pauseEnds, this.#nextLook]) clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  };

  #listen(channel: string, onEvent: Parameters<typeof listen>[2]): () => void {
    return listen(this.#client, channel, onEvent, (isJoined) => {
      if (isJoined) this.#joined.add(channel);
      else this.#joined.delete(channel);
      // Anything may have happened before the channels were open.
      if (this.#joined.size === 2) void this.#refresh();
      else this.#planRefresh();
    });
  }

  #soon(act: () => Promise<void>): void {
    setTimeout(() => void act(), Math.random() * SPREAD_MS);
  }

  #planRefresh(): void {
    clearTimeout(this.#nextRefresh);
    if (!this.#isConnected || document.hidden) return;
    const isLive = this.#joined.size === 2 && this.#isOnline;
    this.#nextRefresh = setTimeout(() => void this.#refresh(), isLive ? SLOW_MS : FAST_MS);
  }

  async #refresh(): Promise<void> {
    const open = new Set(this.#answer.groups.map((group) => group.id));
    const chats = [...this.#groupChats].filter(([id]) => open.has(id)).map(([, chat]) => chat);
    await Promise.all([this.#refreshClass(), ...[this.#classChat, ...chats].map((chat) => this.#catchUp(chat))]);
    this.#planRefresh();
    if (Date.now() - this.#lastLookAt > SLOW_MS - FAST_MS) this.#lookForGroups();
  }

  readonly #loadClass = oneAtATime(async () => {
    const chatWasOn = this.#answer?.chatOn;
    this.#answer = await this.#ask<ClassAnswer>("get_class");
    const { chatOn, pausedUntil } = this.#answer;
    if (chatWasOn !== undefined && chatWasOn !== chatOn) void this.#quietly(this.#classChat.startOver());
    clearTimeout(this.#pauseEnds);
    if (pausedUntil !== null && this.#isConnected) {
      this.#pauseEnds = setTimeout(() => void this.#refreshClass(), pausedUntil - Date.now() + 500);
    }
  });

  readonly #refreshClass = (): Promise<void> => this.#quietly(this.#loadClass());

  #catchUp(chat: LiveChat): Promise<void> {
    return this.#quietly(chat.catchUp());
  }

  async #updateMessage(id: string): Promise<void> {
    const chat = [this.#classChat, ...this.#groupChats.values()].find((each) => each.has(id));
    if (!chat) return;
    await this.#quietly(
      this.#ask<ChatMessage>("get_message", { p_message_id: id }, false).then((message) => chat.replace(message)),
    );
  }

  /** For work in the background: nobody is waiting for it, and it happens again anyway. */
  async #quietly(work: Promise<void>): Promise<void> {
    await work.catch(() => {});
    this.#changed();
  }

  async #ask<T>(name: string, args: Record<string, unknown> = {}, aboutClass = true): Promise<T> {
    const connection = this.#connection;
    let gotAnswer = true;
    try {
      return await ask<T>(this.#client, name, aboutClass ? { p_class_id: this.#classId, ...args } : args);
    } catch (error) {
      gotAnswer = !(error instanceof NoAnswer);
      throw error;
    } finally {
      // An answer that was on its way when the connection changed says nothing about it now.
      if (connection === this.#connection) this.#setOnline(gotAnswer);
    }
  }

  #setOnline(isOnline: boolean): void {
    if (this.#isOnline === isOnline) return;
    this.#isOnline = isOnline;
    this.#planRefresh();
    this.#changed();
  }

  #newChat(groupId: string | null): LiveChat {
    return new LiveChat((args) => this.#ask<MessagePage>("get_messages", { p_group_id: groupId, ...args }));
  }

  #changed(): void {
    // The first answer is still on its way.
    if (!this.#answer) return;
    const { course, link, chatOn, groups, me, topics, firstDay, taps, suggestion, blocked, pausedUntil, iAmMuted, reportsToReview } =
      this.#answer;
    this.#snapshot = {
      course: { id: course.id, name: course.name, when: course.when, people: course.people },
      me,
      topics,
      firstDay,
      taps,
      messages: this.#classChat.messages ?? [],
      hasOlderMessages: this.#classChat.hasOlder,
      suggestion,
      groups: groups.map((group) => ({
        ...group,
        messages: this.#groupChats.get(group.id)?.messages ?? null,
        hasOlderMessages: this.#groupChats.get(group.id)?.hasOlder ?? false,
      })),
      chatIsOn: chatOn,
      pausedUntil,
      iAmMuted,
      blocked,
      shareLink: `${window.location.origin}/join?class=${link}`,
      reportsToReview,
      isOnline: this.#isOnline,
    };
    for (const listener of this.#listeners) listener();
  }

  // --- Actions -------------------------------------------------------------

  /** Runs one of the database's functions, then shows what it changed. */
  async #act(name: string, args: Record<string, unknown> = {}, aboutClass = true): Promise<Outcome> {
    const outcome = await outcomeOf(this.#ask(name, args, aboutClass));
    // After a refusal too: it often means that the screen is out of date.
    await this.#refreshClass();
    return outcome;
  }

  sendMessage = (text: string): Promise<Outcome> => this.#send(text, null, this.#classChat);

  sendGroupMessage = (groupId: string, text: string): Promise<Outcome> =>
    this.#send(text, groupId, this.#chatOf(groupId));

  async #send(text: string, groupId: string | null, chat: LiveChat): Promise<Outcome> {
    const outcome = await outcomeOf(this.#ask("send_message", { p_text: text, p_group_id: groupId }));
    // The message comes back with everything that was said just before it.
    await this.#catchUp(chat);
    // A refusal can be the first sign of a pause or a mute.
    if (!outcome.ok) await this.#refreshClass();
    return outcome;
  }

  loadOlderMessages = async (groupId: string | null): Promise<Outcome> => {
    const outcome = await outcomeOf((groupId === null ? this.#classChat : this.#chatOf(groupId)).loadOlder());
    this.#changed();
    return outcome;
  };

  openGroupChat = (groupId: string): void => {
    const group = this.#answer.groups.find(({ id }) => id === groupId);
    if (group?.status === "open") void this.#catchUp(this.#chatOf(groupId));
  };

  #chatOf(groupId: string): LiveChat {
    const chat = this.#groupChats.get(groupId) ?? this.#newChat(groupId);
    this.#groupChats.set(groupId, chat);
    return chat;
  }

  reportMessage = async (messageId: string, reason: ReportReason): Promise<Outcome> => {
    const outcome = await outcomeOf(
      this.#ask("report_message", { p_message_id: messageId, p_reason: reason }, false),
    );
    await this.#updateMessage(messageId);
    return outcome;
  };

  blockPerson = async (identityId: string): Promise<Outcome> => {
    const outcome = await this.#act("block_person", { p_identity_id: identityId });
    if (!outcome.ok) return outcome;
    for (const chat of this.#loadedChats()) {
      // Anything that was on its way when the block took hold has landed after this.
      await this.#catchUp(chat);
      chat.forget(identityId);
    }
    this.#changed();
    return outcome;
  };

  unblockPerson = async (identityId: string): Promise<Outcome> => {
    const outcome = await this.#act("unblock_person", { p_identity_id: identityId });
    if (outcome.ok) await Promise.all(this.#loadedChats().map((chat) => this.#quietly(chat.startOver())));
    return outcome;
  };

  #loadedChats(): LiveChat[] {
    return [this.#classChat, ...this.#groupChats.values()].filter((chat) => chat.messages !== null);
  }

  findSimilarTopics = async (text: string): Promise<TopicSuggestion[]> => {
    try {
      const { topics } = await this.#callFunction<{ topics: TopicSuggestion[] }>("similar-topics", { text }, SIMILAR_WAIT_MS);
      return topics.filter((topic) => !this.#reportedTopics.has(topic.id));
    } catch {
      // Slow or down: look through what is already here.
      return findSimilar(text, this.#snapshot.topics);
    }
  };

  tapLost = (on: { topicId: string } | { text: string }): Promise<Outcome> =>
    this.#tap("lost", "topicId" in on ? { p_topic_id: on.topicId } : { p_new_topic: tidyTopic(on.text) });
  tapGetsIt = (topicId: string): Promise<Outcome> => this.#tap("gets", { p_topic_id: topicId });
  tapFirstDay = (): Promise<Outcome> => this.#tap("first-day", {});
  #tap = (kind: TapKind, args: Record<string, unknown>) => this.#actThenLook("tap", { p_kind: kind, ...args });

  clearTap = (kind: TapKind): Promise<Outcome> => this.#act("clear_tap", { p_kind: kind });

  reportTopic = async (topicId: string): Promise<Outcome> => {
    const outcome = await this.#act("report_topic", { p_topic_id: topicId }, false);
    if (outcome.ok) this.#reportedTopics.add(topicId);
    return outcome;
  };

  saveFreeTimes = (times: readonly FreeTime[]): Promise<Outcome> =>
    this.#actThenLook("save_free_times", { p_times: times });

  answerSuggestion = (groupId: string, accept: boolean): Promise<Outcome> => {
    const args = { p_group_id: groupId, p_accept: accept };
    return accept ? this.#act("answer_suggestion", args, false) : this.#actThenLook("answer_suggestion", args, false);
  };

  leaveGroup = (groupId: string): Promise<Outcome> =>
    this.#actThenLook("leave_group", { p_group_id: groupId }, false);

  answerMeeting = (groupId: string, meetingId: string, answer: "yes" | "another"): Promise<Outcome> =>
    this.#act("answer_meeting", { p_group_id: groupId, p_meeting_id: meetingId, p_answer: answer }, false);

  agreeToNames = (groupId: string, realName: string | null): Promise<Outcome> =>
    this.#act("agree_to_names", { p_group_id: groupId, p_real_name: realName }, false);

  // --- Looking for groups --------------------------------------------------

  async #actThenLook(name: string, args: Record<string, unknown>, aboutClass = true): Promise<Outcome> {
    const outcome = await this.#act(name, args, aboutClass);
    if (outcome.ok) this.#lookForGroups();
    return outcome;
  }

  /** Asks the server to look, as long as this student is waiting for a group. */
  #lookForGroups(): void {
    clearTimeout(this.#nextLook);
    const { taps, me, suggestion } = this.#answer;
    const isWaiting = taps.lost !== null || taps.gets !== null || taps.firstDay;
    if (isWaiting && me.freeTimes.length > 0 && !suggestion) void this.#look();
  }

  readonly #look = oneAtATime(async () => {
    this.#lastLookAt = Date.now();
    const { lookAgainInMs } = await this.#callFunction<{ lookAgainInMs: number | null }>("find-groups", {}).catch(
      () => ({ lookAgainInMs: LOOK_RETRY_MS }),
    );
    if (this.#joined.size < 2) await this.#refreshClass();
    if (lookAgainInMs === null || !this.#isConnected) return;
    clearTimeout(this.#nextLook);
    this.#nextLook = setTimeout(() => this.#lookForGroups(), lookAgainInMs + SPREAD_MS);
  });

  async #callFunction<T>(name: string, body: Record<string, unknown>, timeout = 15_000): Promise<T> {
    const { data, error } = await this.#client.functions.invoke<T>(name, {
      body: { classId: this.#classId, ...body },
      timeout,
    });
    if (error || data === null) throw new Error(`${name} didn't answer`);
    return data;
  }

  // --- Looking after the class ---------------------------------------------

  readonly lookingAfter: LookingAfter = {
    loadSettings: async (): Promise<ClassSettings> => {
      const [{ endings, places, ...rest }] = await Promise.all([
        this.#ask<Omit<ClassSettings, "details"> & Pick<ClassDetails, "endings" | "places">>("get_class_settings"),
        this.#refreshClass(),
      ]);
      const { name, room, when } = this.#answer.course;
      return { ...rest, details: { name, room: room ?? "", meets: when ?? "", endings, places } };
    },
    deleteMessage: (messageId) => this.#actOnMessage(messageId, "delete_message", {}),
    reviewMessage: (messageId, keep) => this.#actOnMessage(messageId, "review_message", { p_keep: keep }),
    mutePerson: (identityId) => this.#act("mute_person", { p_identity_id: identityId }),
    unmutePerson: (identityId) => this.#act("unmute_person", { p_identity_id: identityId }),
    pauseChat: (minutes) => this.#act("pause_chat", { p_minutes: minutes }),
    setClassChat: (isOn) => this.#act("set_class_chat", { p_on: isOn }),
    replaceLink: () => this.#act("replace_link"),
    saveDetails: ({ name, room, meets, endings, places }) =>
      this.#act("save_class_details", {
        p_name: name,
        p_room: room,
        p_meets: meets,
        p_endings: endings,
        p_places: places,
      }),
  };

  async #actOnMessage(messageId: string, name: string, args: Record<string, unknown>): Promise<Outcome> {
    const outcome = await this.#act(name, { p_message_id: messageId, ...args }, false);
    await this.#updateMessage(messageId);
    return outcome;
  }
}
