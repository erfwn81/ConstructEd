import type { ChatMessage } from "../types.ts";
import { oneAtATime } from "./one-at-a-time.ts";

export interface MessagePage {
  /** With no messages it means: the message you asked from is gone, so start over. */
  hasMore: boolean;
  messages: ChatMessage[];
}

/** Asks for the newest page, or the one right before or after a message. */
export type GetMessages = (args: { p_before?: string; p_after?: string; p_limit?: number }) => Promise<MessagePage>;

/** After a long sleep, start over from the newest messages instead of reading them all. */
const MOST_PAGES_BEHIND = 3;

/** The part of one chat that is in this browser: a run without gaps, up to the newest message. */
export class LiveChat {
  /** Null until the first page is here. */
  messages: ChatMessage[] | null = null;
  hasOlder = false;
  #isStale = true;
  readonly #get: GetMessages;

  constructor(get: GetMessages) {
    this.#get = get;
  }

  /** Loads everything after the last message, or the newest page the first time. */
  readonly catchUp = oneAtATime(async () => {
    for (let pages = 0; pages < MOST_PAGES_BEHIND && !this.#isStale; pages++) {
      const last = this.messages?.at(-1);
      if (!last) break;
      const { messages, hasMore } = await this.#get({ p_after: last.id, p_limit: 100 });
      this.messages = [...(this.messages ?? []), ...messages];
      if (!hasMore) return;
      if (messages.length === 0) break;
    }
    this.#isStale = false;
    try {
      const { messages, hasMore } = await this.#get({});
      this.messages = messages;
      this.hasOlder = hasMore;
    } catch (error) {
      this.#isStale = true;
      throw error;
    }
  });

  readonly loadOlder = oneAtATime(async () => {
    const first = this.messages?.[0];
    if (!first || !this.hasOlder) return;
    const { messages, hasMore } = await this.#get({ p_before: first.id });
    // The chat may have started over meanwhile.
    if (this.messages?.[0]?.id !== first.id) return;
    if (hasMore && messages.length === 0) return this.startOver();
    this.messages = [...messages, ...this.messages];
    this.hasOlder = hasMore;
  });

  /** For when the same question has a new answer. What is here stays until then. */
  async startOver(): Promise<void> {
    this.#isStale = true;
    await this.catchUp();
  }

  has(messageId: string): boolean {
    return this.messages?.some((message) => message.id === messageId) ?? false;
  }

  replace(message: ChatMessage): void {
    this.messages = this.messages?.map((old) => (old.id === message.id ? message : old)) ?? null;
  }

  /** Drops the messages under a name that was just blocked. */
  forget(identityId: string): void {
    this.messages = this.messages?.filter((message) => message.author.id !== identityId) ?? null;
  }
}
