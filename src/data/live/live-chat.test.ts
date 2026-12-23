import { describe, expect, it } from "vitest";
import type { ChatMessage } from "../types.ts";
import { LiveChat, type GetMessages } from "./live-chat.ts";

const author = { id: "heron", name: "Quiet Heron", kind: "nickname" } as const;
const message = (n: number): ChatMessage => ({ id: `m${n}`, author, mine: false, state: "shown", text: `${n}`, sentAt: n });

/** A server with numbered messages that answers the way get_messages does. */
class Server {
  count: number;
  readonly asked: Parameters<GetMessages>[0][] = [];
  isDown = false;
  /** Runs once, while the next answer is on its way. */
  meanwhile: (() => Promise<void>) | null = null;

  constructor(count: number) {
    this.count = count;
  }

  get: GetMessages = async (args) => {
    this.asked.push(args);
    if (this.isDown) throw new Error("down");
    const all = Array.from({ length: this.count }, (_, i) => message(i));
    const limit = args.p_limit ?? 30;
    const at = (id: string) => Number(id.slice(1));
    const found = args.p_after ? all.slice(at(args.p_after) + 1) : all.slice(0, args.p_before ? at(args.p_before) : undefined);
    const messages = args.p_after ? found.slice(0, limit) : found.slice(-limit);
    const { meanwhile } = this;
    this.meanwhile = null;
    await meanwhile?.();
    return { hasMore: found.length > limit, messages };
  };
}

const numbers = (chat: LiveChat) => chat.messages?.map(({ sentAt }) => sentAt);
const range = (from: number, to: number) => Array.from({ length: to - from }, (_, i) => from + i);

describe("one chat in this browser", () => {
  it("starts with the newest page, then only asks for what came after", async () => {
    const server = new Server(50);
    const chat = new LiveChat(server.get);
    expect(chat.messages, "not loaded isn't the same as empty").toBeNull();
    await chat.catchUp();
    expect(numbers(chat)).toEqual(range(20, 50));
    expect(chat.hasOlder).toBe(true);
    server.count = 53;
    await chat.catchUp();
    expect(numbers(chat)).toEqual(range(20, 53));
    expect(server.asked).toEqual([{}, { p_after: "m49", p_limit: 100 }]);
  });

  it("notices the first message in an empty chat", async () => {
    const server = new Server(0);
    const chat = new LiveChat(server.get);
    await chat.catchUp();
    expect(chat.messages).toEqual([]);
    server.count = 1;
    await chat.catchUp();
    expect(numbers(chat)).toEqual([0]);
  });

  it("reads on after a short sleep, and starts over after a long one", async () => {
    const server = new Server(50);
    const chat = new LiveChat(server.get);
    await chat.catchUp();
    server.count = 300;
    await chat.catchUp();
    expect(numbers(chat)).toEqual(range(20, 300));
    server.count = 2_000;
    await chat.catchUp();
    expect(numbers(chat), "no gap in the middle").toEqual(range(1_970, 2_000));
    expect(chat.hasOlder).toBe(true);
  });

  it("drops an older page that arrives after the chat has started over", async () => {
    const server = new Server(100);
    const chat = new LiveChat(server.get);
    await chat.catchUp();
    server.meanwhile = async () => {
      server.count = 200;
      await chat.startOver();
    };
    await chat.loadOlder();
    expect(numbers(chat)).toEqual(range(170, 200));
    await chat.loadOlder();
    expect(numbers(chat)).toEqual(range(140, 200));
  });

  it("keeps what it has when starting over fails, and starts over the next time", async () => {
    const server = new Server(10);
    const chat = new LiveChat(server.get);
    await chat.catchUp();
    server.isDown = true;
    await expect(chat.startOver()).rejects.toThrow("down");
    expect(numbers(chat)).toEqual(range(0, 10));
    server.isDown = false;
    server.asked.length = 0;
    await chat.catchUp();
    expect(server.asked).toEqual([{}]);
  });

  it("swaps one message, and drops the ones under a blocked name", async () => {
    const chat = new LiveChat(new Server(3).get);
    await chat.catchUp();
    chat.replace({ ...message(1), state: "removed", text: "" });
    expect(chat.messages!.map(({ text }) => text)).toEqual(["0", "", "2"]);
    chat.replace(message(9));
    expect(numbers(chat), "nothing is added").toEqual([0, 1, 2]);
    expect([chat.has("m1"), chat.has("m9")]).toEqual([true, false]);
    chat.forget("someone else");
    expect(numbers(chat)).toEqual([0, 1, 2]);
    chat.forget(author.id);
    expect(chat.messages).toEqual([]);
  });
});
