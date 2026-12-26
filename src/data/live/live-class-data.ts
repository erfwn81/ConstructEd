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
  OwnerSettings,
  Person,
  PrivateChat,
  ReportReason,
  StudyGroup,
  TapKind,
  TopicSuggestion,
} from "../types.ts";
import { listen } from "./listen.ts";
import { LiveChat, type MessagePage } from "./live-chat.ts";
import { oneAtATime } from "./one-at-a-time.ts";
import { ask, NoAnswer, outcomeOf, Refusal } from "./supabase.ts";

type WithoutMessages<T> = Omit<T, "messages" | "hasOlderMessages">;

/** What get_class answers: everything on the class screen except messages. */
interface ClassAnswer
  extends Omit<ClassSnapshot, "messages" | "hasOlderMessages" | "groups" | "privateChats" | "chatIsOn" | "shareLink" | "isOnline"> {
  course: ClassSnapshot["course"] & { room: string | null };
  link: string | null;
  chatOn: boolean;
  groups: WithoutMessages<StudyGroup>[];
  privateChats: WithoutMessages<PrivateChat>[];
}

/** What get_class_settings answers. The name, room and times come with the class itself. */
interface SettingsAnswer extends Omit<ClassSettings, "forOwner"> {
  forOwner: (Omit<OwnerSettings, "details"> & Pick<ClassDetails, "endings" | "places">) | null;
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
  /** Chats of groups and private ones, from the first time they were on screen. */
  readonly #otherChats = new Map<string, LiveChat>();
  readonly #reportedTopics = new Set<string>();
  #answer!: ClassAnswer;
  /** How many answers there have been. */
  #version = 0;
  #snapshot!: ClassSnapshot;
  #isOnline = true;
  /** Goes up each time the browser says that its connection dropped or came back. */
  #connection = 0;

  /** Channels that are open right now. */
  readonly #joined = new Set<string>();
  #isConnected = false;
  #whenGone = (): void => {};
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

  /**
   * Keeps the class up to date until the returned function is called, or until
   * the server says that this person isn't in the class any more.
   */
  connect = (onGone?: () => void): (() => void) => {
    this.#isConnected = true;
    const onMessage = ({ id }: { id?: string }) => {
      if (id) this.#soon(() => this.#updateMessage(id));
    };
    const onChat = ({ id }: { id?: string }) => {
      void this.#refreshClass();
      const chat = id && this.#otherChats.get(id);
      if (chat) void this.#catchUp(chat);
    };
    const stops = [
      this.#listen(`class:${this.#classId}`, {
        class: () => this.#soon(this.#refreshClass),
        messages: () => this.#soon(() => this.#catchUp(this.#classChat)),
        message: onMessage,
      }),
      this.#listen(`person:${this.#userId}`, {
        class: () => void this.#refreshClass(),
        group: onChat,
        private: onChat,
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

    const stop = () => {
      this.#isConnected = false;
      this.#joined.clear();
      for (const stop of stops) stop();
      for (const timer of [this.#nextRefresh, this.#pauseEnds, this.#nextLook]) clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
    this.#whenGone = () => {
      if (!this.#isConnected) return;
      stop();
      onGone?.();
    };
    return stop;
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
    const open = new Set([...this.#answer.groups, ...this.#answer.privateChats].map(({ id }) => id));
    const chats = [...this.#otherChats].filter(([id]) => open.has(id)).map(([, chat]) => chat);
    await Promise.all([this.#refreshClass(), ...[this.#classChat, ...chats].map((chat) => this.#catchUp(chat))]);
    this.#planRefresh();
    if (Date.now() - this.#lastLookAt > SLOW_MS - FAST_MS) this.#lookForGroups();
  }

  readonly #loadClass = oneAtATime(async () => {
    const chatWasOn = this.#answer?.chatOn;
    this.#answer = await this.#ask<ClassAnswer>("get_class");
    this.#version += 1;
    const { chatOn, pausedUntil } = this.#answer;
    if (chatWasOn !== undefined && chatWasOn !== chatOn) void this.#quietly(this.#classChat.startOver());
    clearTimeout(this.#pauseEnds);
    if (pausedUntil !== null && this.#isConnected) {
      this.#pauseEnds = setTimeout(() => void this.#refreshClass(), pausedUntil - Date.now() + 500);
    }
  });

  readonly #refreshClass = (): Promise<void> =>
    this.#quietly(
      this.#loadClass().catch((error: unknown) => {
        if (error instanceof Refusal && error.code === "RM404") this.#whenGone();
      }),
    );

  #catchUp(chat: LiveChat): Promise<void> {
    return this.#quietly(chat.catchUp());
  }

  async #updateMessage(id: string): Promise<void> {
    const chat = [this.#classChat, ...this.#otherChats.values()].find((each) => each.has(id));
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

  #newChat(chatId: string | null): LiveChat {
    return new LiveChat((args) => this.#ask<MessagePage>("get_messages", { p_chat_id: chatId, ...args }));
  }

  #changed(): void {
    // The first answer is still on its way.
    if (!this.#answer) return;
    const { course, link, chatOn, groups, privateChats, ...rest } = this.#answer;
    const withMessages = <T extends { id: string }>(chat: T) => ({
      ...chat,
      messages: this.#otherChats.get(chat.id)?.messages ?? null,
      hasOlderMessages: this.#otherChats.get(chat.id)?.hasOlder ?? false,
    });
    this.#snapshot = {
      ...rest,
      course: { id: course.id, name: course.name, when: course.when, people: course.people },
      messages: this.#classChat.messages ?? [],
      hasOlderMessages: this.#classChat.hasOlder,
      groups: groups.map(withMessages),
      privateChats: privateChats.map(withMessages),
      chatIsOn: chatOn,
      shareLink: link && joinLink(link),
      isOnline: this.#isOnline,
      version: this.#version,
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

  sendMessage = async (chatId: string | null, text: string): Promise<Outcome> => {
    const outcome = await outcomeOf(this.#ask("send_message", { p_text: text, p_chat_id: chatId }));
    // The message comes back with everything that was said just before it.
    await this.#catchUp(this.#chatOf(chatId));
    // A refusal can be the first sign of a pause or a mute.
    if (!outcome.ok) await this.#refreshClass();
    return outcome;
  };

  loadOlderMessages = async (chatId: string | null): Promise<Outcome> => {
    const outcome = await outcomeOf(this.#chatOf(chatId).loadOlder());
    this.#changed();
    return outcome;
  };

  openChat = (chatId: string): void => {
    const { groups, privateChats } = this.#answer;
    const privateChat = privateChats.find(({ id }) => id === chatId);
    if (privateChat || groups.some(({ id, status }) => id === chatId && status === "open")) {
      void this.#catchUp(this.#chatOf(chatId));
    }
    if (privateChat?.isNew) void this.#act("saw_private_chat", { p_chat_id: chatId }, false);
  };

  #chatOf(chatId: string | null): LiveChat {
    if (chatId === null) return this.#classChat;
    const chat = this.#otherChats.get(chatId) ?? this.#newChat(chatId);
    this.#otherChats.set(chatId, chat);
    return chat;
  }

  reportMessage = async (messageId: string, reason: ReportReason): Promise<Outcome> => {
    const outcome = await outcomeOf(
      this.#ask("report_message", { p_message_id: messageId, p_reason: reason }, false),
    );
    await this.#updateMessage(messageId);
    return outcome;
  };

  lookAtPerson = async (identityId: string): Promise<Person | null> => {
    try {
      return await this.#ask<Person>("get_person", { p_identity_id: identityId });
    } catch (error) {
      if (error instanceof Refusal) return null;
      throw error;
    }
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
    return [this.#classChat, ...this.#otherChats.values()].filter((chat) => chat.messages !== null);
  }

  writePrivately = (identityId: string, text: string): Promise<Outcome> =>
    this.#act("write_privately", { p_identity_id: identityId, p_text: text });

  answerPrivateRequest = (chatId: string, accept: boolean): Promise<Outcome> =>
    this.#act("answer_private_request", { p_chat_id: chatId, p_accept: accept }, false);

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

  joinOpenGroup = async (groupId: string): Promise<Outcome> => {
    const joining = this.#ask<boolean>("join_open_group", { p_group_id: groupId }, false).then((isIn) => {
      // The database doesn't say why not, because a reason could tell who is in the group.
      if (!isIn) throw new Refusal("RM400", "You can't join that group any more. It may be full by now. Pick another one.");
    });
    const outcome = await outcomeOf(joining);
    await this.#refreshClass();
    return outcome;
  };

  leaveGroup = async (groupId: string): Promise<Outcome> => {
    const outcome = await this.#actThenLook("leave_group", { p_group_id: groupId }, false);
    // They may have been the only one who hadn't said yes to a time.
    if (outcome.ok) this.#sendEmails();
    return outcome;
  };

  answerMeeting = async (groupId: string, meetingId: string, answer: "yes" | "another"): Promise<Outcome> => {
    const args = { p_group_id: groupId, p_meeting_id: meetingId, p_answer: answer };
    const outcome = await this.#act("answer_meeting", args, false);
    if (outcome.ok && this.#answer.groups.some(({ id, meeting }) => id === groupId && meeting?.isSet)) this.#sendEmails();
    return outcome;
  };

  /** A meeting may be set now. The server knows who wants an email about it, and nothing waits for this. */
  #sendEmails(): void {
    void this.#callFunction("send-emails", {}).catch(() => {});
  }

  agreeToNames = (groupId: string, realName: string | null): Promise<Outcome> =>
    this.#act("agree_to_names", { p_group_id: groupId, p_real_name: realName }, false);

  // --- What a student sets about themselves --------------------------------

  switchToRealName = (name: string): Promise<Outcome> => this.#act("switch_to_real_name", { p_name: name });
  saveTags = (tags: readonly string[], major: string): Promise<Outcome> =>
    this.#act("save_tags", { p_tags: tags, p_major: major });
  setPrivateMessages = (isOn: boolean): Promise<Outcome> => this.#act("set_private_messages", { p_on: isOn });
  setEmails = (isOn: boolean): Promise<Outcome> => this.#act("set_emails", { p_on: isOn }, false);
  answerHelpRequest = (identityId: string, accept: boolean): Promise<Outcome> =>
    this.#act("answer_help_request", { p_identity_id: identityId, p_accept: accept });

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
    // The class was closed in the meantime.
    if (!this.#isConnected) return;
    if (this.#joined.size < 2) await this.#refreshClass();
    if (lookAgainInMs === null) return;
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
      const settings = await this.#ask<SettingsAnswer>("get_class_settings");
      if (!settings.forOwner) return { ...settings, forOwner: null };
      const { endings, places, invitations, ...people } = settings.forOwner;
      const { name, room, when } = this.#answer.course;
      return {
        ...settings,
        forOwner: {
          ...people,
          details: { name, room: room ?? "", meets: when ?? "", endings, places },
          invitations: invitations.map((invitation) => ({ ...invitation, link: joinLink(invitation.link) })),
        },
      };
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
    askToHelp: (identityId) => this.#act("ask_to_help", { p_identity_id: identityId }),
    removeHelper: (identityId) => this.#act("remove_helper", { p_identity_id: identityId }),
    inviteTeacher: (email) => this.#act("invite_teacher", { p_email: email }),
    cancelInvitation: (invitationId) => this.#act("cancel_invitation", { p_invitation_id: invitationId }),
    removeTeacher: async (identityId) => {
      const outcome = await this.#act("remove_teacher", { p_identity_id: identityId });
      if (outcome.ok) {
        this.#classChat.forget(identityId);
        this.#changed();
      }
      return outcome;
    },
  };

  async #actOnMessage(messageId: string, name: string, args: Record<string, unknown>): Promise<Outcome> {
    const outcome = await this.#act(name, { p_message_id: messageId, ...args }, false);
    await this.#updateMessage(messageId);
    return outcome;
  }
}

/** The page that lets someone in. The same one works for classmates and for an invited teacher. */
function joinLink(link: string): string {
  return `${window.location.origin}/join?class=${link}`;
}
