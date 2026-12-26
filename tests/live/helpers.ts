import { expect, test as base, type BrowserContextOptions, type Page } from "@playwright/test";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { expectAccessible } from "../e2e/helpers.ts";

const { API_URL, PUBLISHABLE_KEY, MAILPIT_URL } = JSON.parse(process.env.LOCAL_SUPABASE!) as Record<string, string>;

/** A student with a browser of their own. */
export interface Student {
  page: Page;
  email: string;
}

export const test = base.extend<{ newStudent: (email?: string) => Promise<Student> }>({
  /** Opens a browser for one more student. Any browser error fails the test. */
  newStudent: async ({ browser, contextOptions, viewport, hasTouch, baseURL }, provide) => {
    const problems: string[] = [];
    const options: BrowserContextOptions = { ...contextOptions, viewport, hasTouch, baseURL };
    await provide(async (email = newEmail()) => {
      const page = await (await browser.newContext(options)).newPage();
      page.on("pageerror", (error) => problems.push(error.message));
      page.on("console", (message) => {
        // Browsers log every refused or dropped request by themselves. The tests look at what the app says about it.
        const isBrowsersOwn = /^Failed to load resource|net::ERR_INTERNET_DISCONNECTED/.test(message.text());
        if (message.type() === "error" && !isBrowsersOwn) problems.push(message.text());
      });
      return { page, email };
    });
    expect(problems).toEqual([]);
  },
});

export { expect, expectAccessible };

/** The part of the server's answer that these tests read. */
interface ClassAnswer {
  me: { id: string; name: string };
  taps: Record<"lost" | "gets", { topicId: string } | null>;
  suggestion: { id: string } | null;
  groups: { id: string }[];
  privateChats: { id: string; status: string }[];
}

let people = 0;
export function newEmail(host = "unc.edu"): string {
  people += 1;
  return `student-${Date.now().toString(36)}-${process.pid}-${people}@${host}`;
}

/** The code that Supabase mailed, from the local mailbox that catches everything. */
export async function readCode(email: string, after: number): Promise<string> {
  let code = "";
  await expect(async () => {
    const answer = await fetch(`${MAILPIT_URL}/api/v1/search?query=${encodeURIComponent(`to:"${email}"`)}`);
    const { messages } = (await answer.json()) as { messages: { Subject: string; Created: string }[] };
    code = messages.find(({ Created }) => Date.parse(Created) >= after)?.Subject.match(/\d{6,}/)?.[0] ?? "";
    expect(code, `a code for ${email}`).not.toBe("");
  }).toPass();
  return code;
}

export async function signIn({ page, email }: Student): Promise<void> {
  // The mailbox rounds down to whole seconds.
  const after = Date.now() - 1000;
  await page.getByRole("textbox", { name: "School email" }).fill(email);
  await page.getByRole("button", { name: "Send me a code" }).click();
  await page.getByRole("textbox", { name: "Code" }).fill(await readCode(email, after));
  await page.getByRole("button", { name: "Confirm" }).click();
}

/** Makes a class in the browser and returns its link. */
export async function makeClass(owner: Student, name: string): Promise<string> {
  const { page } = owner;
  await page.goto("/classes/new");
  await signIn(owner);
  await page.getByRole("textbox", { name: "Class name" }).fill(name);
  await page.getByRole("button", { name: "Make the class" }).click();
  await expect(page.getByText("You're the first one here.")).toBeVisible();
  await page.getByRole("button", { name: "Share the link" }).click();
  const link = await page.getByRole("textbox", { name: "Class link" }).inputValue();
  await page.getByRole("button", { name: "Close" }).click();
  return link;
}

/** Goes up to the last step of joining, and returns the nickname that is offered. */
export async function openDoor(student: Student, link: string): Promise<string> {
  const { page } = student;
  await page.goto(link);
  await signIn(student);
  const choice = page.getByRole("radio", { name: /A nickname/ });
  await expect(choice).toBeChecked();
  await expect(page.getByText("Finding a nickname")).toBeHidden();
  return (await page.locator("label").filter({ has: choice }).innerText()).split("\n")[0]!;
}

/** Joins with the nickname that is offered, and returns it. */
export async function joinClass(student: Student, link: string): Promise<string> {
  const { page } = student;
  await openDoor(student, link);
  const box = page.getByRole("textbox", { name: /^Write as/ });
  // Two people who join at the same moment can be offered the same nickname. Then the app offers another.
  await expect(async () => {
    if (!(await box.isVisible())) await page.getByRole("button", { name: "Join the class" }).click({ timeout: 1000 });
    await expect(box).toBeVisible({ timeout: 4000 });
  }).toPass();
  return (await box.getAttribute("placeholder"))!.replace("Write as ", "");
}

/** Sends a message. These tests type faster than one message every few seconds, so it presses Send until it's gone. */
export async function send(page: Page, text: string): Promise<void> {
  const box = page.getByRole("textbox", { name: /^Write as/ });
  await box.fill(text);
  await expect(async () => {
    await page.getByRole("button", { name: "Send" }).click({ timeout: 1000 });
    await expect(page.getByRole("log").getByText(text)).toBeVisible({ timeout: 1000 });
  }).toPass();
}

/** A classmate without a browser, who uses the same functions as the app. */
export class Classmate {
  readonly #client: SupabaseClient;
  readonly classId: string;
  private constructor(client: SupabaseClient, classId: string) {
    this.#client = client;
    this.classId = classId;
  }

  /** Joins with this nickname, or with the ones that the server offers until one is free. */
  static async join(link: string, nickname?: string): Promise<Classmate> {
    const client = createClient(API_URL!, PUBLISHABLE_KEY!, { auth: { persistSession: false } });
    const email = newEmail();
    const after = Date.now() - 1000;
    const sent = await client.auth.signInWithOtp({ email });
    if (sent.error) throw sent.error;
    const signedIn = await client.auth.verifyOtp({ email, token: await readCode(email, after), type: "email" });
    if (signedIn.error) throw signedIn.error;
    const code = new URL(link).searchParams.get("class");
    for (;;) {
      const name = nickname ?? (await client.rpc("suggest_nickname", { p_link: code })).data;
      const { data, error } = await client.rpc("join_class", { p_link: code, p_kind: "nickname", p_shown_name: name });
      if (!error) return new Classmate(client, data as string);
      if (nickname || !error.message.includes("just took that nickname")) throw error;
    }
  }

  async call<T = unknown>(name: string, args: Record<string, unknown>): Promise<T> {
    const { data, error } = await this.#client.rpc(name, args);
    if (error) throw error;
    return data as T;
  }

  say(text: string): Promise<{ id: string }> {
    return this.call("send_message", { p_class_id: this.classId, p_text: text, p_chat_id: null });
  }

  /** Taps on new words, or on what a classmate wrote. Returns the topic, so that others can tap it too. */
  async tap(kind: "lost" | "gets", on: { p_new_topic: string } | { p_topic_id: string }): Promise<string> {
    await this.call("tap", { p_class_id: this.classId, p_kind: kind, ...on });
    return (await this.look()).taps[kind]!.topicId;
  }

  /** Has the server look for groups, the way the app does after a tap. */
  async findGroups(): Promise<void> {
    const { error } = await this.#client.functions.invoke("find-groups", { body: { classId: this.classId } });
    if (error) throw error;
  }

  /** Who writes under this name, as anyone in the class can find out: from a message. */
  async idOf(name: string): Promise<string> {
    const { messages } = await this.call<{ messages: { author: { id: string; name: string } }[] }>("get_messages", {
      p_class_id: this.classId,
    });
    return messages.find(({ author }) => author.name === name)!.author.id;
  }

  /** What the app would show this classmate. */
  look(): Promise<ClassAnswer> {
    return this.call("get_class", { p_class_id: this.classId });
  }
}
