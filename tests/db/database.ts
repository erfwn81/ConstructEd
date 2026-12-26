import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { PGlite, type Results } from "@electric-sql/pglite";
import { vector } from "@electric-sql/pglite-pgvector";
import type { FreeTime } from "../../src/core/free-times.ts";
import { matchGroups, type MatchInput } from "../../src/core/matching.ts";

/**
 * The real migrations in a PostgreSQL that runs inside the test, so checking
 * the access rules needs no Docker and no Supabase account. The few parts of
 * Supabase that they touch are stood in for below, with its older and looser
 * defaults: everything new in "public" is open to everyone until it is closed.
 */
const SUPABASE = `
  create role anon nologin;
  create role authenticated nologin;
  create role service_role nologin bypassrls;
  grant usage on schema public to anon, authenticated, service_role;
  alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
  alter default privileges in schema public grant all on functions to anon, authenticated, service_role;

  create schema extensions;
  grant usage on schema extensions to anon, authenticated, service_role;

  create schema auth;
  grant usage on schema auth to anon, authenticated, service_role;
  create table auth.users (id uuid primary key, email text, email_confirmed_at timestamptz);
  create function auth.jwt() returns jsonb language sql stable
    return nullif(current_setting('request.jwt.claims', true), '')::jsonb;
  create function auth.uid() returns uuid language sql stable return (auth.jwt() ->> 'sub')::uuid;
  grant execute on all functions in schema auth to anon, authenticated, service_role;

  create schema realtime;
  grant usage on schema realtime to anon, authenticated, service_role;
  create table realtime.messages (
    id bigint generated always as identity, topic text, extension text, event text, payload jsonb,
    private boolean, inserted_at timestamptz default now()
  );
  alter table realtime.messages enable row level security;
  grant select, insert on realtime.messages to anon, authenticated;
  create function realtime.topic() returns text language sql stable return current_setting('realtime.topic', true);
  create function realtime.send(payload jsonb, event text, topic text, private boolean default true) returns void
    language sql as $$ insert into realtime.messages (topic, extension, event, payload, private)
      values (topic, 'broadcast', event, payload, private) $$;
`;

const MIGRATIONS = join(import.meta.dirname, "../../supabase/migrations");

export interface Student {
  userId: string;
  email: string;
  /** How Supabase says that this session began: with a code from an email, or some other way. */
  signedInWith: string;
}

export interface LiveEvent {
  topic: string;
  event: string;
  payload: unknown;
}

/** What the app shows for an error, and everything the database said about it. */
export class Refusal extends Error {
  readonly code: string;
  readonly everything: string;

  constructor(error: { message: string; code?: string }) {
    super(error.message);
    this.code = error.code ?? "";
    // The stack, the query and its values are the test's own, not the database's.
    const own = ["stack", "query", "params"];
    this.everything = JSON.stringify(error, Object.getOwnPropertyNames(error).filter((key) => !own.includes(key)));
  }
}

export class TestDatabase {
  readonly sql: PGlite;
  #people = 0;

  private constructor(sql: PGlite) {
    this.sql = sql;
  }

  static async start(options: { before?: string } = {}): Promise<TestDatabase> {
    const sql = await PGlite.create({ extensions: { vector } });
    await sql.exec(SUPABASE);
    const db = new TestDatabase(sql);
    await db.migrate("", options.before);
    return db;
  }

  /** Runs the migrations from one point in time up to another. */
  async migrate(from: string, before = "9"): Promise<void> {
    for (const file of readdirSync(MIGRATIONS).sort()) {
      if (file >= from && file < before) await this.sql.exec(readFileSync(join(MIGRATIONS, file), "utf8"));
    }
  }

  /** Straight to the tables, as nobody but the server can. */
  async rows<T = Record<string, unknown>>(query: string, values: unknown[] = []): Promise<T[]> {
    return ((await this.sql.query(query, values)) as Results<T>).rows;
  }

  async signUp(email?: string, how: { method?: string; confirmed?: boolean } = {}): Promise<Student> {
    this.#people += 1;
    const [user] = await this.rows<{ id: string }>(
      "insert into auth.users values (gen_random_uuid(), $1, $2) returning id",
      [email ?? `student${this.#people}@unc.edu`, how.confirmed === false ? null : new Date()],
    );
    return { userId: user!.id, email: email ?? `student${this.#people}@unc.edu`, signedInWith: how.method ?? "otp" };
  }

  /** Runs SQL the way the Data API does for a signed-in student, or for nobody. */
  async queryAs<T>(who: Student | null, query: string, values: unknown[] = [], channel = ""): Promise<T[]> {
    try {
      return await this.sql.transaction(async (tx) => {
        const claims = who
          ? { sub: who.userId, role: "authenticated", amr: [{ method: who.signedInWith }] }
          : { role: "anon" };
        await tx.query("select set_config('request.jwt.claims', $1, true), set_config('realtime.topic', $2, true)", [
          JSON.stringify(claims),
          channel,
        ]);
        await tx.exec(`set local role ${who ? "authenticated" : "anon"}`);
        return (await tx.query<T>(query, values)).rows;
      });
    } catch (error) {
      throw new Refusal(error as { message: string; code?: string });
    }
  }

  /** Calls one of the public functions, by name, as the browser does. */
  async call<T = unknown>(who: Student | null, name: string, args: Record<string, unknown> = {}): Promise<T> {
    const keys = Object.keys(args);
    const list = keys.map((key, i) => `${key} => $${i + 1}`).join(", ");
    const [row] = await this.queryAs<{ result: T }>(who, `select public.${name}(${list}) as result`, Object.values(args));
    return row?.result as T;
  }

  /** Calls a function with the secret key, as the Edge Function does. */
  async callAsServer<T = unknown>(name: string, args: Record<string, unknown>): Promise<T> {
    const keys = Object.keys(args);
    const list = keys.map((key, i) => `${key} => $${i + 1}`).join(", ");
    return this.sql.transaction(async (tx) => {
      await tx.exec("set local role service_role");
      return (await tx.query<{ result: T }>(`select public.${name}(${list}) as result`, Object.values(args))).rows[0]!.result;
    });
  }

  /** Live events since the last time this was called. */
  async takeEvents(): Promise<LiveEvent[]> {
    return this.rows<LiveEvent>(
      "with gone as (delete from realtime.messages returning *) select topic, event, payload from gone order by id",
    );
  }

  /** Lets everyone write again without waiting. */
  async passSeconds(): Promise<void> {
    await this.sql.exec("update rowmate.accounts_in_class set last_message_at = null");
  }
}

export interface Snapshot {
  course: { id: string; name: string; people: number; room: string | null; when: string | null };
  link: string | null;
  role: string;
  chatOn: boolean;
  pausedUntil: number | null;
  iAmMuted: boolean;
  reportsToReview: number | null;
  me: {
    id: string; name: string; kind: string; freeTimes: string[]; realName: string; tags: string[];
    emailsOn: boolean; privateIsOn: boolean;
  };
  topics: { id: string; label: string; lost: number }[];
  firstDay: number | null;
  taps: { lost: { topicId: string; label: string } | null; gets: { topicId: string } | null; firstDay: boolean };
  suggestion: { id: string; topic: string | null; seats: Seat[]; sharedTimes: string[] } | null;
  groups: {
    id: string;
    topic: string | null;
    status: string;
    seats: Seat[];
    meeting: { id: string; option: Record<string, string>; isSet: boolean; isOver: boolean; iSaidYes: boolean } | null;
    names: { shown: boolean; iAgreed: boolean };
  }[];
  openGroups: {
    id: string; topic: string | null; taken: number; sharedTimes: string[]; someoneGetsIt: boolean;
    meets: { date: string; time: string } | null;
  }[];
  privateChats: {
    id: string; person: { id: string; name: string }; as: { id: string; name: string }; status: string; isNew: boolean; lastAt: number;
  }[];
  helping: { id: string; name: string; accepted: boolean }[];
  blocked: { id: string; name: string }[];
}

export interface Seat {
  identity: { id: string; name: string; kind: string };
  isMe: boolean;
  getsIt: boolean;
  tags: string[];
  realName: string | null;
}

export interface Settings {
  reports: {
    messageId: string; author: { name: string }; text: string; where: string; isHidden: boolean;
    reasons: Record<string, number>;
  }[];
  muted: { id: string; name: string }[];
  log: { by: string; helper: string | null; action: string; about: string | null; detail: string | null }[];
  forOwner: {
    endings: string[];
    places: string[];
    helpers: { id: string; name: string; accepted: boolean }[];
    teachers: { id: string; name: string }[];
    invitations: { id: string; email: string; link: string }[];
  } | null;
}

export interface Page {
  hasMore: boolean;
  messages: { id: string; author: { id: string; name: string }; mine: boolean; state: string; text: string }[];
}

/** A class with an owner and some students, and short ways to act as each of them. */
export class TestClass {
  readonly db: TestDatabase;
  readonly id: string;
  readonly owner: Student;
  readonly students: Student[];

  private constructor(db: TestDatabase, id: string, owner: Student, students: Student[]) {
    this.db = db;
    this.id = id;
    this.owner = owner;
    this.students = students;
  }

  static async make(db: TestDatabase, students: number, endings = ["unc.edu"]): Promise<TestClass> {
    const owner = await db.signUp();
    const id = await db.call<string>(owner, "make_class", {
      p_name: "Biology 101",
      p_room: "Genome Sciences 100",
      p_meets: "Tue and Thu, 9:30 am",
      p_time_zone: "America/New_York",
      p_endings: endings,
      p_kind: "nickname",
      p_shown_name: await db.call(owner, "suggest_nickname"),
    });
    const made = new TestClass(db, id, owner, []);
    for (let i = 0; i < students; i++) await made.join();
    return made;
  }

  async join(email?: string, realName?: string): Promise<Student> {
    const { link } = await this.see(this.owner);
    const student = await this.db.signUp(email);
    await this.db.call(student, "join_class", {
      p_link: link,
      p_kind: realName ? "real" : "nickname",
      p_shown_name: realName ?? (await this.db.call(student, "suggest_nickname", { p_link: link })),
    });
    this.students.push(student);
    return student;
  }

  settings(who: Student = this.owner): Promise<Settings> {
    return this.db.call<Settings>(who, "get_class_settings", { p_class_id: this.id });
  }

  /** The id of the name that someone writes under now. */
  async nameOf(who: Student): Promise<string> {
    return (await this.see(who)).me.id;
  }

  /** Asks someone to help look after the class, and lets them say yes. */
  async addHelper(who: Student): Promise<string> {
    const about = { p_class_id: this.id, p_identity_id: await this.nameOf(who) };
    await this.db.call(this.owner, "ask_to_help", about);
    await this.db.call(who, "answer_help_request", { ...about, p_accept: true });
    return about.p_identity_id;
  }

  /** The link that only this address can use. */
  async invite(email: string): Promise<string> {
    await this.db.call(this.owner, "invite_teacher", { p_class_id: this.id, p_email: email });
    return (await this.settings()).forOwner!.invitations.find((invitation) => invitation.email === email)!.link;
  }

  async addTeacher(name = "Dana Ruiz"): Promise<Student> {
    const teacher = await this.db.signUp();
    const args = { p_link: await this.invite(teacher.email), p_kind: "teacher", p_shown_name: name };
    await this.db.call(teacher, "join_class", args);
    return teacher;
  }

  switchName(who: Student, realName: string): Promise<unknown> {
    return this.db.call(who, "switch_to_real_name", { p_class_id: this.id, p_name: realName });
  }

  see(who: Student): Promise<Snapshot> {
    return this.db.call<Snapshot>(who, "get_class", { p_class_id: this.id });
  }

  async read(who: Student, groupId: string | null = null): Promise<Page["messages"]> {
    return (await this.db.call<Page>(who, "get_messages", { p_class_id: this.id, p_chat_id: groupId })).messages;
  }

  async say(who: Student, text: string, groupId: string | null = null): Promise<string> {
    await this.db.passSeconds();
    const args = { p_class_id: this.id, p_text: text, p_chat_id: groupId };
    return (await this.db.call<{ id: string }>(who, "send_message", args)).id;
  }

  async getLost(who: Student, topic: string | { id: string }): Promise<string> {
    const on = typeof topic === "string" ? { p_new_topic: topic } : { p_topic_id: topic.id };
    await this.db.call(who, "tap", { p_class_id: this.id, p_kind: "lost", ...on });
    return (await this.see(who)).taps.lost!.topicId;
  }

  tap(who: Student, kind: "lost" | "gets" | "first-day", topicId: string | null = null): Promise<unknown> {
    return this.db.call(who, "tap", { p_class_id: this.id, p_kind: kind, p_topic_id: topicId });
  }

  freeAt(who: Student, ...times: FreeTime[]): Promise<unknown> {
    return this.db.call(who, "save_free_times", { p_class_id: this.id, p_times: times });
  }

  /** What the Edge Function does: read, match with the shared function, save. */
  async match(): Promise<{ saved: number; skipped: number; input: MatchInput & { lookAgainInMs: number | null } }> {
    const input = await this.db.callAsServer<MatchInput & { lookAgainInMs: number | null }>("matching_input", {
      p_class_id: this.id,
    });
    const { groups } = matchGroups(input);
    const args = { p_class_id: this.id, p_groups: JSON.stringify(groups) };
    return { ...(await this.db.callAsServer<{ saved: number; skipped: number }>("save_groups", args)), input };
  }

  /** Taps from a while ago, so nobody waits for a helper any longer. */
  async passMinutes(minutes: number): Promise<void> {
    await this.db.sql.query(
      `update rowmate.signals set tapped_at = tapped_at - make_interval(mins => $1)
       where account_id in (select id from rowmate.accounts_in_class where class_id = $2)`,
      [minutes, this.id],
    );
  }

  /** Three or four students who are lost on the same thing, suggested as one group. */
  async suggestGroup(members: Student[], options: { helper?: boolean } = {}): Promise<string> {
    const topic = await this.getLost(members[0]!, `topic ${crypto.randomUUID().slice(0, 8)}`);
    for (const [i, member] of members.entries()) {
      if (i > 0) await this.tap(member, options.helper && i === 1 ? "gets" : "lost", topic);
      await this.freeAt(member, "tue-eve", "wed-day");
    }
    await this.passMinutes(5);
    await this.match();
    const { suggestion } = await this.see(members[0]!);
    if (!suggestion || suggestion.seats.length !== members.length) throw new Error("The test group did not form");
    return suggestion.id;
  }

  answer(who: Student, groupId: string, accept: boolean): Promise<unknown> {
    return this.db.call(who, "answer_suggestion", { p_group_id: groupId, p_accept: accept });
  }

  async openGroup(members: Student[]): Promise<string> {
    const id = await this.suggestGroup(members);
    for (const member of members) await this.answer(member, id, true);
    return id;
  }
}
