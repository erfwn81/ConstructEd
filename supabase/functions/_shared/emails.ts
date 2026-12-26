import { meetingTimeText } from "../../../src/core/meeting.ts";
import type { ClassRequest } from "./for-classmates.ts";
import { readSetting } from "./settings.ts";

/** An email that the database wants sent. It knows no name, no topic and no message. */
export interface DueEmail {
  id: string;
  to: string;
  classId: string;
  groupId: string;
  /** Null when the email is about a new group. */
  meeting: { date: string; time: string; place: string } | null;
  /** The secret part of the link that turns emails off. */
  offCode: string;
}

/** Resend's address for many emails in one request. Each still has one reader. */
const EMAIL_API = "https://api.resend.com/emails/batch";
/** A slow email service must not keep a student waiting. */
const LONGEST_WAIT_MS = 5_000;

let hasSaidWhatIsMissing = false;

/**
 * Sends the emails of one class that are due. Nothing depends on it: an email
 * that doesn't go out is tried again after the next tap in the class, and
 * forgotten after three tries or two hours.
 */
export async function sendEmails(callAsServer: ClassRequest["callAsServer"]): Promise<void> {
  // Supabase sets SB_REGION for functions in the cloud and not on a computer.
  const isLocal = readSetting("SB_REGION") === undefined;
  const key = readSetting("EMAIL_API_KEY");
  const from = readSetting("EMAIL_FROM");
  const appUrl = readSetting("APP_URL") ?? (isLocal ? "http://localhost:3000" : "");
  const isSetUp = Boolean(key && from && appUrl);
  if (!isSetUp && !isLocal) {
    if (!hasSaidWhatIsMissing) console.warn("No emails go out until EMAIL_API_KEY, EMAIL_FROM and APP_URL are set.");
    hasSaidWhatIsMissing = true;
    return;
  }

  const due = await callAsServer<DueEmail[]>("take_emails");
  if (due.length === 0) return;
  const emails = due.map((email) => ({ from: from ?? "Rowmate", to: [email.to], ...writeEmail(email, appUrl) }));
  if (isSetUp) {
    const response = await fetch(readSetting("EMAIL_API_URL") ?? EMAIL_API, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${key}`,
        // The same emails tried twice still arrive once.
        "Idempotency-Key": await fingerprint(due.map(({ id }) => id)),
      },
      body: JSON.stringify(emails),
      signal: AbortSignal.timeout(LONGEST_WAIT_MS),
    });
    // Without the answer's words, because those can have an address in them.
    if (!response.ok) throw new Error(`The email service answered ${response.status}`);
  } else {
    // Only ever on someone's own computer, so addresses don't end up in a log.
    for (const { to, subject, text } of emails) console.log(`Email to ${to.join()}\n${subject}\n\n${text}`);
  }
  await callAsServer("emails_sent", { p_ids: due.map(({ id }) => id) });
}

export function writeEmail(email: DueEmail, appUrl: string) {
  const page = (path: string, query: Record<string, string>) =>
    `${new URL(path, appUrl).href}?${new URLSearchParams(query).toString()}`;
  const off = page("/emails-off", { key: email.offCode });
  const { subject, lines, button, link } = email.meeting
    ? {
        subject: "Your group has a time to meet",
        lines: [`${meetingTimeText(email.meeting)}.`, `Place: ${email.meeting.place}`],
        button: "Open your group",
        link: page("/class/group", { id: email.classId, group: email.groupId }),
      }
    : {
        subject: "A small group is ready for you",
        lines: ["Open Rowmate and say if you want to join.", "Your seat is kept for 12 hours."],
        button: "See the group",
        link: page("/class", { id: email.classId }),
      };
  return {
    subject,
    text: `${lines.join("\n")}\n\n${button}:\n${link}\n\nDon't want emails like this? Turn them off:\n${off}\n`,
    html: `<!doctype html>
<html lang="en">
  <body style="margin: 0; padding: 32px 20px; background: #ffffff; color: #15224d; font-family: -apple-system, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; font-size: 17px; line-height: 1.5">
    <p style="margin: 0 0 12px; font-size: 24px; font-weight: 800; color: #16307a">${escape(subject)}</p>
${lines.map((line) => `    <p style="margin: 0 0 4px">${escape(line)}</p>`).join("\n")}
    <p style="margin: 24px 0"><a href="${escape(link)}" style="display: inline-block; padding: 12px 24px; border-radius: 999px; background: #16307a; color: #ffffff; font-weight: 700; text-decoration: none">${escape(button)}</a></p>
    <p style="margin: 0; font-size: 15px">Don't want emails like this? <a href="${escape(off)}" style="color: #16307a">Turn them off</a></p>
  </body>
</html>
`,
    headers: { "List-Unsubscribe": `<${off}>` },
  };
}

/** The owner of a class types the places, so they may hold anything. */
function escape(text: string): string {
  return text.replace(/[&<>"']/g, (character) => `&#${character.charCodeAt(0)};`);
}

async function fingerprint(ids: readonly string[]): Promise<string> {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode([...ids].sort().join()));
  return Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, "0")).join("");
}
