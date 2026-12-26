import { sendEmails } from "../_shared/emails.ts";
import { forClassmates } from "../_shared/for-classmates.ts";

/**
 * Sends the emails of one class that are due. The app asks for this when a
 * group has agreed on a meeting. Who gets one is up to the database, and the
 * answer says nothing about it.
 *
 * Request:  {"classId": "6f1c..."}
 * Response: {}
 */
export default forClassmates(async ({ callAsServer }) => {
  await sendEmails(callAsServer);
  return {};
});
