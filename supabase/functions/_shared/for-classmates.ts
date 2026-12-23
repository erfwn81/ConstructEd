/** The app's type check covers these files too, and it has never heard of Deno. */
declare const Deno: { readonly env: { get(name: string): string | undefined } };

export interface ClassRequest {
  classId: string;
  body: Readonly<Record<string, unknown>>;
  /** Runs one of the database functions that only the server may call. */
  callAsServer<T>(name: string, args?: Readonly<Record<string, unknown>>): Promise<T>;
}

/**
 * A function that answers people in a class and nobody else. It asks the
 * database about the caller with the caller's own sign-in. The secret key comes
 * out only after the database says that they are in the class.
 *
 * It needs no packages: three small requests don't call for a library, and
 * without one a function is awake in milliseconds.
 */
export function forClassmates(answer: (request: ClassRequest) => Promise<object>) {
  return {
    async fetch(request: Request): Promise<Response> {
      const reply = (body: object, status = 200) => Response.json(body, { status, headers: corsFor(request) });
      if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: corsFor(request) });
      try {
        const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
        const classId = body?.classId;
        if (!body || typeof classId !== "string" || !(await isInClass(request, classId))) {
          // The same words for a class that doesn't exist, as in the database.
          return reply({ message: "This class isn't here, or you're not in it." }, 404);
        }
        const callAsServer = <T>(name: string, args: Readonly<Record<string, unknown>> = {}) =>
          callDatabase<T>(name, { p_class_id: classId, ...args }, serverHeaders());
        return reply(await answer({ classId, body, callAsServer }));
      } catch (error) {
        // The log is only for the project's owner. The browser gets no details.
        console.error(error);
        return reply({ message: "That didn't work. Try again in a moment." }, 500);
      }
    },
  };
}

/** A class id, a sign-in or a key that the database refuses means no. */
async function isInClass(request: Request, classId: string): Promise<boolean> {
  const apikey = request.headers.get("apikey");
  const signIn = request.headers.get("Authorization");
  if (!apikey || !signIn) return false;
  const args = { p_class_id: classId };
  return callDatabase<boolean>("am_in_class", args, { apikey, Authorization: signIn }).catch(() => false);
}

async function callDatabase<T>(name: string, args: object, headers: Record<string, string>): Promise<T> {
  const response = await fetch(`${readSetting("SUPABASE_URL")}/rest/v1/rpc/${name}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify(args),
  });
  if (!response.ok) throw new Error(`${name} answered ${response.status}: ${await response.text()}`);
  return (await response.json()) as T;
}

/** Supabase gives every function its own project's keys. Nobody has to set them. */
function serverHeaders(): Record<string, string> {
  const secretKeys = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") ?? "{}") as { default?: string };
  if (secretKeys.default) return { apikey: secretKeys.default };
  // Projects from before the new keys have one that is itself a sign-in.
  const serviceRole = readSetting("SUPABASE_SERVICE_ROLE_KEY");
  return { apikey: serviceRole, Authorization: `Bearer ${serviceRole}` };
}

function readSetting(name: string): string {
  const value = Deno.env.get(name);
  if (!value) throw new Error(`${name} is not set`);
  return value;
}

/**
 * Any page may ask, because asking gets nobody anywhere without a student's
 * sign-in, and that travels in a header, never in a cookie. The headers are the
 * ones the browser asks about, so an update of the Supabase library can't break
 * this.
 */
function corsFor(request: Request): Record<string, string> {
  return {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "POST",
    "Access-Control-Allow-Headers":
      request.headers.get("Access-Control-Request-Headers") ?? "authorization, apikey, content-type",
    "Access-Control-Max-Age": "7200",
  };
}
