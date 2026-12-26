import { matchGroups, type MatchInput } from "../../../src/core/matching.ts";
import { sendEmails } from "../_shared/emails.ts";
import { forClassmates, type ClassRequest } from "../_shared/for-classmates.ts";

/** Someone may tap or leave while a match is running. Then it looks again. */
const MOST_TRIES = 3;

interface ClassToMatch extends MatchInput {
  /** When it is worth asking again, because a topic is holding out for a helper. */
  lookAgainInMs: number | null;
}

/**
 * Looks for groups in one class. The app asks for this after a tap. The database
 * picks out who is waiting, src/core decides who sits together, and the database
 * checks every group once more before it saves it. Then everyone in a new group
 * gets an email.
 *
 * Request:  {"classId": "6f1c..."}
 * Response: {"lookAgainInMs": 87000}
 */
export default forClassmates(async ({ callAsServer }) => {
  const answer = await match(callAsServer);
  // The groups are saved by now, whatever becomes of the emails.
  await sendEmails(callAsServer).catch((error: unknown) => console.error(error));
  return answer;
});

async function match(callAsServer: ClassRequest["callAsServer"]): Promise<{ lookAgainInMs: number | null }> {
  for (let tries = 1; ; tries++) {
    const input = await callAsServer<ClassToMatch>("matching_input");
    const { groups } = matchGroups(input);
    const isSettled =
      groups.length === 0 ||
      (await callAsServer<{ skipped: number }>("save_groups", { p_groups: groups })).skipped === 0;
    if (isSettled || tries === MOST_TRIES) return { lookAgainInMs: input.lookAgainInMs };
  }
}
