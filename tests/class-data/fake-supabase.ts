import type { SupabaseClient } from "@supabase/supabase-js";
import { vi } from "vitest";
import type { ClassSnapshot } from "../../src/data/types.ts";
import { LiveClassData } from "../../src/data/live/live-class-data.ts";
import findGroups from "../../supabase/functions/find-groups/index.ts";
import sendEmails from "../../supabase/functions/send-emails/index.ts";
import similarTopics from "../../supabase/functions/similar-topics/index.ts";
import { Refusal, TestDatabase, type Student } from "../db/database.ts";

const SECRET_KEY = "sb_secret_test";
const EMAIL_SERVICE = "http://mail.test/batch";
const FUNCTIONS: Record<string, { fetch(request: Request): Promise<Response> }> = {
  "find-groups": findGroups,
  "send-emails": sendEmails,
  "similar-topics": similarTopics,
};

/** Stands in for the wording model: texts mean the same when they share these numbers. */
const MEANINGS: Record<string, number> = { osmosis: 0, "why water moves": 0, "napoleon's wars": 1 };
class Session {
  async run(text: string): Promise<number[]> {
    const place = MEANINGS[text] ?? 2 + (text.length % 300);
    return Array.from({ length: 384 }, (_, i) => (i === place ? 1 : 0));
  }
}

export interface SentEmail {
  to: string[];
  subject: string;
  text: string;
}

/**
 * A Supabase project without the network: the real migrations, the real Edge
 * Functions, and live events passed from one browser to the others.
 */
export class FakeSupabase {
  readonly db: TestDatabase;
  readonly browsers = new Set<FakeBrowser>();
  /** Edge Functions that are down. */
  readonly broken = new Set<string>();
  /** Everything the email service was asked to send. */
  readonly emails: SentEmail[] = [];
  readonly #running = new Set<Promise<Response>>();

  private constructor(db: TestDatabase) {
    this.db = db;
  }

  static async start(): Promise<FakeSupabase> {
    return new FakeSupabase(await TestDatabase.start());
  }

  /** What a browser and an Edge Function find around them. Call it before each test. */
  standIn(): void {
    const window = Object.assign(new EventTarget(), { location: { origin: "https://rowmate.test" } });
    vi.stubGlobal("window", window);
    vi.stubGlobal("document", Object.assign(new EventTarget(), { hidden: false }));
    const settings: Record<string, string> = {
      SUPABASE_URL: "http://db.test",
      SUPABASE_SECRET_KEYS: JSON.stringify({ default: SECRET_KEY }),
      SB_REGION: "test",
      EMAIL_API_KEY: "key",
      EMAIL_API_URL: EMAIL_SERVICE,
      EMAIL_FROM: "Rowmate <hello@rowmate.test>",
      APP_URL: "https://rowmate.test",
    };
    vi.stubGlobal("Deno", { env: { get: (name: string) => settings[name] } });
    vi.stubGlobal("Supabase", { ai: { Session } });
    vi.stubGlobal("fetch", async (url: string, { headers, body }: { headers: Record<string, string>; body: string }) => {
      if (url === EMAIL_SERVICE) {
        this.emails.push(...(JSON.parse(body) as SentEmail[]));
        return Response.json({ data: [] });
      }
      const name = url.replace("http://db.test/rest/v1/rpc/", "");
      const args = JSON.parse(body) as Record<string, unknown>;
      try {
        const answer =
          headers.apikey === SECRET_KEY
            ? await this.db.callAsServer(name, args)
            : await this.db.call({ userId: headers.Authorization!.replace("Bearer ", ""), email: "", signedInWith: "otp" }, name, args);
        await this.passOnEvents();
        return Response.json(answer ?? null);
      } catch (error) {
        return new Response((error as Error).message, { status: 400 });
      }
    });
  }

  async runFunction(name: string, request: Request): Promise<Response> {
    const running = FUNCTIONS[name]!.fetch(request);
    this.#running.add(running);
    return running.finally(() => this.#running.delete(running));
  }

  /** Edge Functions finish what they began, even when nobody waits for the answer. */
  async settle(): Promise<void> {
    while (this.#running.size > 0) await Promise.all(this.#running);
  }

  async passOnEvents(): Promise<void> {
    for (const { topic, event, payload } of await this.db.takeEvents()) {
      for (const browser of this.browsers) browser.hear(topic, event, payload);
    }
  }
}

class FakeChannel {
  readonly name: string;
  readonly #acts: { event: string; act: (message: { payload: unknown }) => void }[] = [];
  tell: (status: string) => void = () => {};

  constructor(name: string) {
    this.name = name;
  }

  on(_: "broadcast", { event }: { event: string }, act: (message: { payload: unknown }) => void): this {
    this.#acts.push({ event, act });
    return this;
  }

  subscribe(tell: (status: string) => void): this {
    this.tell = tell;
    return this;
  }

  hear(event: string, payload: unknown): void {
    for (const each of this.#acts) if (each.event === event) each.act({ payload });
  }
}

/** One student's browser: the parts of supabase-js that the app uses, and a class on top of them. */
export class FakeBrowser {
  readonly project: FakeSupabase;
  readonly student: Student;
  /** Every function this browser asked for. */
  readonly asked: string[] = [];
  /** Everything that ever reached this browser, refusals and live events included. */
  readonly received: unknown[] = [];
  data!: LiveClassData;
  disconnect: () => void = () => {};
  /** The class page heard that this person isn't in the class any more. */
  isOut = false;
  readonly #channels = new Set<FakeChannel>();
  #isOffline = false;
  /** Requests get through while live events don't, as on some school networks. */
  #hasLiveEvents = true;
  /** Answers wait for this before they arrive. */
  #road: Promise<void> = Promise.resolve();

  constructor(project: FakeSupabase, student: Student) {
    this.project = project;
    this.student = student;
    project.browsers.add(this);
  }

  /** Opens a class the way the class page does. */
  static async open(project: FakeSupabase, student: Student, classId: string): Promise<FakeBrowser> {
    const browser = new FakeBrowser(project, student);
    browser.data = await LiveClassData.open(browser.client, classId, student.userId);
    browser.disconnect = browser.data.connect(() => {
      browser.isOut = true;
    });
    await vi.waitFor(() => {
      if (browser.#channels.size < 2) throw new Error("Still connecting");
    });
    return browser;
  }

  get see(): ClassSnapshot {
    return this.data.getSnapshot();
  }

  close(): void {
    this.disconnect();
    this.project.browsers.delete(this);
  }

  goOffline(): void {
    this.#isOffline = true;
    for (const channel of this.#channels) channel.tell("CHANNEL_ERROR");
  }

  goOnline(): void {
    this.#isOffline = false;
    for (const channel of this.#channels) channel.tell("SUBSCRIBED");
  }

  /** Keeps answers on their way until the returned function is called. */
  holdAnswers(): () => void {
    let arrive = () => {};
    this.#road = new Promise((resolve) => (arrive = resolve));
    return arrive;
  }

  loseLiveEvents(): void {
    this.#hasLiveEvents = false;
    for (const channel of this.#channels) channel.tell("CHANNEL_ERROR");
  }

  hear(topic: string, event: string, payload: unknown): void {
    if (this.#isOffline || !this.#hasLiveEvents) return;
    for (const channel of this.#channels) {
      if (channel.name !== topic) continue;
      this.received.push({ topic, event, payload });
      channel.hear(event, payload);
    }
  }

  readonly client = {
    rpc: (name: string, args: Record<string, unknown>) => ({ abortSignal: () => this.#rpc(name, args) }),
    functions: {
      invoke: (name: string, { body }: { body: unknown }) => this.#invoke(name, body),
    },
    realtime: { setAuth: async () => {} },
    channel: (name: string) => {
      const channel = new FakeChannel(name);
      const subscribe = channel.subscribe.bind(channel);
      channel.subscribe = (tell) => {
        void this.#join(channel, tell);
        return subscribe(tell);
      };
      return channel;
    },
    removeChannel: async (channel: FakeChannel) => {
      this.#channels.delete(channel);
      return "ok";
    },
  } as unknown as SupabaseClient;

  async #rpc(name: string, args: Record<string, unknown>) {
    this.asked.push(name);
    // The shape that supabase-js gives a request that never arrived.
    if (this.#isOffline) return { data: null, error: { code: "", message: "TypeError: Failed to fetch" }, status: 0 };
    try {
      const data = await this.project.db.call(this.student, name, args);
      await this.#road;
      this.received.push(data);
      await this.project.passOnEvents();
      return { data, error: null, status: 200 };
    } catch (error) {
      if (!(error instanceof Refusal)) throw error;
      this.received.push(error.everything);
      return { data: null, error: { code: error.code, message: error.message }, status: 400 };
    }
  }

  async #invoke(name: string, body: unknown) {
    this.asked.push(name);
    if (this.#isOffline || this.project.broken.has(name)) return { data: null, error: new Error("No answer") };
    const response = await this.project.runFunction(
      name,
      new Request("http://functions.test", {
        method: "POST",
        headers: { apikey: "sb_publishable_test", Authorization: `Bearer ${this.student.userId}` },
        body: JSON.stringify(body),
      }),
    );
    const data: unknown = await response.json();
    this.received.push(data);
    return response.ok ? { data, error: null } : { data: null, error: new Error(`Status ${response.status}`) };
  }

  /** Realtime asks the database who may listen, once, when someone connects. */
  async #join(channel: FakeChannel, tell: (status: string) => void): Promise<void> {
    const mayListen = await this.project.db.call<boolean>(this.student, "can_listen", { p_channel: channel.name });
    if (mayListen) this.#channels.add(channel);
    tell(mayListen && !this.#isOffline ? "SUBSCRIBED" : "CHANNEL_ERROR");
  }
}
