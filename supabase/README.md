# The server side of Rowmate

Everything a real class needs runs in one Supabase project: a PostgreSQL database, email codes, live events and three small server functions. The [main README](../README.md#turn-on-real-classes) says how to set it up. This page is for whoever changes it.

## Four rules

1. **Tables are closed.** They live in the private schema `rowmate`, which the Data API doesn't serve. Row Level Security is on for each of them with no policies, and every grant is revoked. One mistake alone opens nothing.
2. **Functions are the only way in.** Each one finds the caller's own seat in the class first. A class that doesn't exist and a class you're not in give the same answer.
3. **An account never leaves the server.** Classmates get an identity: a name with a random id. The row that links it to an account has no way out, for the owner of the class either.
4. **Live events carry no content.** They say "something changed", with at most the id of a message or a chat. The app then asks a function, which checks the caller again.

## What stops whom

The tests in `tests/db/` try every row but the one about codes. Supabase itself guards those, with the settings in `config.jsonc`.

| Someone tries to | What stops it |
| --- | --- |
| Read a class from outside, or another group's chat or private chat | The caller has no seat there, so every function refuses. Live channels do too. |
| Read older messages as a teacher, or as someone who joined an open group | Each of them has a first message they may read, and every way to a message checks it. |
| Use groups, taps, tags or private messages as a teacher | A trigger on those tables refuses any row for a teacher, whatever function asks. |
| Read raw taps, votes or reports | No function returns them. Counts start at three. Votes come back only to the person who cast them. |
| Notice the first or second person who is lost | The class gets a live event only when what it can see has changed. |
| Find out who hasn't agreed to show names | A yes gets the same answer whatever the others said. If someone leaves, everyone's yes is cleared. |
| Find out that two names are one person | A block or a mute applies to the person, but only ever talks about the name it was put on. Someone who switches to a real name leaves groups, chats, tags and messages with the nickname. |
| Find out who sits in an open group | The list has no names. A block doesn't change it either, or someone could block one name after the other and watch. |
| Learn that a private message was ignored or blocked | The sender's chat says "waiting" in every case. |
| Recognize a nickname by its tags | A tag shows once three people in the class share it, in the spelling that most of them use. Teachers get none. |
| Act as a helper without saying yes, or beyond what helpers may do | Each function checks for the owner, or for the owner or a helper who accepted. |
| Join with a look-alike address | The ending must be the exact domain or a true subdomain, and Supabase must have confirmed the address. |
| Put a password on a classmate's address and wait | Only a session that began with an emailed code or link counts. |
| Guess a code | It has eight digits, works for ten minutes and only once, and tries are limited. |
| Fake a live event | Browsers may listen but not send. |

## Tables

`classes` is at the top, and deleting a row takes everything under it along.

| Table | What it holds |
| --- | --- |
| `classes` | Name, room, meeting times, time zone, the secret part of the link, chat on or off, a pause |
| `class_domains` | Email endings that may join |
| `meeting_places` | Public places where groups can meet |
| `accounts_in_class` | Who is in a class, as its owner, a student or a teacher. One row per person and class |
| `identities` | The names classmates see. `account_id` in here is the biggest secret in the app |
| `tags`, `tag_choices` | What someone says about themselves under one name, and the tags to pick from |
| `helpers` | The names that were asked to help look after the class, and whether they said yes |
| `teacher_invitations` | One link per invited address. Deleted when the teacher joins |
| `topics` | What students said lost them, and what that means as 384 numbers |
| `signals` | Taps: one per person and button. They count for 24 hours |
| `free_times` | When someone is free, such as `tue-eve` |
| `groups`, `group_members` | Suggested, open and closed groups, and each person's answer |
| `meetings`, `meeting_answers` | Each time and place a group was offered, and who said yes |
| `reveal_votes` | A yes to showing names, with the name to show |
| `turned_away` | Who tried to join a group with someone they blocked, or who blocked them |
| `private_chats`, `private_members` | Private chats and the two people in each, under one of their names |
| `messages` | All chats. `chat_id` is the group, the private chat, or else the class. A removed message has an empty `body` |
| `blocks`, `reports`, `topic_reports`, `mutes` | Safety |
| `action_log` | What was done to look after a class, and by whom |
| `emails`, `email_settings` | Emails to send, without an address or any words, and who turned them off |
| `nickname_words`, `blocked_words`, `blocked_phrases`, `public_email_providers` | Word lists, which can be edited without touching the app |

## Database functions

The app calls them with `client.rpc(name, args)`, which is `POST /rest/v1/rpc/<name>`. Times are milliseconds since 1970. Leaving out an argument marked `?` is the same as `null`.

**For anyone**, so that a link can say what it is for:

| Function | Answer |
| --- | --- |
| `look_up_class(p_link)` | `{name, room, meets, endings, asTeacher, joinedId}`, or `null` for a link that doesn't work |
| `check_address(p_email, p_link?)` | What is wrong with an address, or `null` when it's fine |
| `turn_emails_off(p_code)` | Turns off the two emails for whoever got the link with this code |

**For anyone signed in:**

| Function | What it does |
| --- | --- |
| `my_school_ending()` | The caller's own school, such as `unc.edu` |
| `suggest_nickname(p_link?)` | A nickname that nobody in the class has |
| `make_class(p_name, p_room, p_meets, p_time_zone, p_endings, p_kind, p_shown_name)` | Makes a class and joins it. Answers with its id. `p_kind` is `nickname` or `real` |
| `join_class(p_link, p_kind, p_shown_name)` | Joins and answers with the id. Joining twice changes nothing. `p_kind` is `teacher` for a teacher's invitation |
| `my_classes()` | The caller's classes |
| `set_emails(p_on)` | The two emails, for all of the caller's classes |

**For people in the class:**

| Function | What it does |
| --- | --- |
| `get_class(p_class_id)` | Everything on the class screen except messages |
| `get_messages(p_class_id, p_chat_id?, p_before?, p_after?, p_limit?)` | `{messages, hasMore}`: the newest ones, or those before or after a message. `hasMore` with no messages means that message is gone, so start over. The chat is a group or a private chat, or else the class chat |
| `get_message(p_message_id)` | One message again, after it changed |
| `send_message(p_class_id, p_text, p_chat_id?)` | Sends and answers with the message |
| `report_message(p_message_id, p_reason)` | `mean`, `identity`, `spam` or `other` |
| `get_person(p_class_id, p_identity_id)` | A name with the tags that others may see: `{id, kind, name, tags, helping}`. `helping` is for the owner alone |
| `block_person(p_class_id, p_identity_id)`, `unblock_person(...)` | |
| `answer_help_request(p_class_id, p_identity_id, p_accept)` | Says yes or no to helping under that name, or stops later on |

**For students only**, so not for teachers:

| Function | What it does |
| --- | --- |
| `switch_to_real_name(p_class_id, p_name)` | From a nickname to a real name, once |
| `save_tags(p_class_id, p_tags, p_major)` | Replaces them all |
| `tap(p_class_id, p_kind, p_topic_id?, p_new_topic?)` | `lost`, `gets` or `first-day` |
| `clear_tap(p_class_id, p_kind)` | |
| `report_topic(p_topic_id)` | |
| `save_free_times(p_class_id, p_times)` | Replaces them all |
| `answer_suggestion(p_group_id, p_accept)` | |
| `join_open_group(p_group_id)` | `true`, or `false` when it isn't possible. It never says why |
| `leave_group(p_group_id)` | |
| `answer_meeting(p_group_id, p_meeting_id, p_answer)` | `yes` or `another` |
| `agree_to_names(p_group_id, p_real_name)` | `null` takes a yes back while names are still hidden |
| `write_privately(p_class_id, p_identity_id, p_text)` | The first message to someone. Answers with the id of the chat |
| `answer_private_request(p_chat_id, p_accept)` | `false` ignores it, and nobody is told |
| `saw_private_chat(p_chat_id)` | Takes the "new message" mark off the caller's own screen |
| `set_private_messages(p_class_id, p_on)` | |
| `can_listen(p_channel)`, `am_student_in(p_class_id)` | Asked by Realtime and by the server functions, as the caller |

**For the owner and the helpers who said yes:**

| Function | What it does |
| --- | --- |
| `get_class_settings(p_class_id)` | `{reports, muted, log, forOwner}`. A helper gets `null` for the last one |
| `delete_message(p_message_id)` | Erases the words |
| `review_message(p_message_id, p_keep)` | Settles the reports. Nobody can review a report about their own message |
| `mute_person(p_class_id, p_identity_id)`, `unmute_person(...)` | Helpers can't lift their own mute |
| `pause_chat(p_class_id, p_minutes)` | 1 to 480 minutes, or `null` to end it |

**For the owner alone:**

| Function | What it does |
| --- | --- |
| `ask_to_help(p_class_id, p_identity_id)`, `remove_helper(...)` | |
| `invite_teacher(p_class_id, p_email)` | Makes a link that works for that mailbox only. `get_class_settings` has it |
| `cancel_invitation(p_class_id, p_invitation_id)` | |
| `remove_teacher(p_class_id, p_identity_id)` | Takes their messages out too |
| `set_class_chat(p_class_id, p_on)` | |
| `replace_link(p_class_id)` | Answers with the new link |
| `save_class_details(p_class_id, p_name, p_room, p_meets, p_endings, p_places)` | |

**For the server functions alone**, with the secret key: `matching_input`, `save_groups`, `current_topics`, `save_meanings`, `take_emails` and `emails_sent`.

### When a function says no

| Code | Meaning |
| --- | --- |
| `RM400` | Against the rules. The message is written for the student, so the app shows it |
| `RM401` | Sign in with a school email first |
| `RM404` | Not here, or not yours to see |
| Any other | A mistake in the setup. The app shows a general message and logs the rest |

### Limits

| What | Limit |
| --- | --- |
| Messages | One every 3 seconds, 500 characters |
| New topics | 10 an hour for each person, 80 characters |
| Names | 40 characters. Nobody can post a link under a nickname |
| Private messages | One until the other person says yes, and 10 new people a day. The 3 seconds count across all chats of a class |
| Helpers and teachers | 3 helpers and 5 teachers, invitations included |
| Tags | One year, any of the other six, and a major of up to 40 characters |
| Emails | 6 a day for each person and class. Each one gets 3 tries within 2 hours |
| New classes | 5 a day for each person |
| Class details | 80 characters for the name, 60 for the room, the times and each place, up to 10 endings and 10 places |
| Reports that hide a message | 3 in the class chat. In a group, everyone but the author, and at least 2. In a private chat, a report doesn't hide it: blocking does |

## Server functions

Each takes a `POST` from a student in the class, checks that with the caller's own sign-in, and only then uses the secret key. They run the same code as the demo, from `src/core/`.

| Function | Takes | Answers |
| --- | --- | --- |
| `find-groups` | `{"classId": "467032a8-..."}` | `{"lookAgainInMs": 119934}`, or `null` when there is nothing to wait for |
| `similar-topics` | `{"classId": "467032a8-...", "text": "how does osmosis even work"}` | `{"topics": [{"id": "a2041ab9-...", "label": "osmosis", "lost": 3}]}`. `lost` is `null` below three |
| `send-emails` | `{"classId": "467032a8-..."}` | `{}`, whether there was something to send or not |

`find-groups` gets everyone who is waiting, runs the matching function, and hands the groups to `save_groups`. That one checks every hard rule again, because someone may have tapped or left in the meantime.

`similar-topics` turns the typed words into 384 numbers with gte-small, a language model that runs inside the function, and PostgreSQL compares them with the numbers of each topic (pgvector). A topic comes up if its likeness is at least 0.825 and at most 0.03 below the best one, or if it shares words. The model gets 0.9 seconds. After that, or if it fails, words alone decide.

`send-emails` sends the emails that are due in one class, and `find-groups` does the same after it made groups. The settings are in the [main README](../README.md#environment-variables). On your computer, with no settings, they are printed instead. In the cloud, with no settings, they stay where they are and nothing else changes.

## Live events

| Channel | Who may listen | Events |
| --- | --- | --- |
| `class:<class id>` | People in the class | `class`, `messages`, `message` with a message id |
| `person:<user id>` | That person | `class`, `group` with a group id, `private` with a chat id, `message` with a message id |

## Example

Ana made Biology 101. Ben isn't signed in yet and opens the link. The key is the publishable one.

```bash
curl -s "$NEXT_PUBLIC_SUPABASE_URL/rest/v1/rpc/look_up_class" -H "apikey: $NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY" -H "Content-Type: application/json" -d '{"p_link": "0a4667dc7e239e3948cc"}'
```

```json
{
  "name": "Biology 101",
  "room": "Room 110",
  "meets": "Tue and Thu, 9:30 am",
  "endings": ["unc.edu"],
  "asTeacher": false,
  "joinedId": null
}
```

He joins as "Bright Lark" and taps "I'm lost" on osmosis, like two others. This is part of what `get_class` tells him. No email, no account, and nothing about who the other two are.

```json
{
  "me": { "id": "9340beb2-...", "kind": "nickname", "name": "Bright Lark", "realName": "", "freeTimes": ["tue-eve", "thu-day"], "tags": ["Commuter"] },
  "topics": [{ "id": "a2041ab9-...", "label": "osmosis", "lost": 3 }],
  "openGroups": [
    { "id": "0c7d1a52-...", "topic": "punnett squares", "taken": 3, "sharedTimes": ["tue-eve"], "someoneGetsIt": true, "meets": { "date": "2026-12-29", "time": "18:00" } }
  ],
  "suggestion": {
    "id": "6e6fcaca-...",
    "topic": "osmosis",
    "sharedTimes": ["tue-eve", "thu-day"],
    "seats": [
      { "identity": { "id": "6c40c07b-...", "kind": "nickname", "name": "Steady Raven" }, "isMe": false, "getsIt": false, "tags": ["Commuter"], "realName": null },
      { "identity": { "id": "79034dd0-...", "kind": "nickname", "name": "Modest Otter" }, "isMe": false, "getsIt": true, "tags": [], "realName": null },
      { "identity": { "id": "9340beb2-...", "kind": "nickname", "name": "Bright Lark" }, "isMe": true, "getsIt": false, "tags": ["Commuter"], "realName": null },
      { "identity": { "id": "a512ad64-...", "kind": "nickname", "name": "Neat Lark" }, "isMe": false, "getsIt": false, "tags": [], "realName": null }
    ]
  }
}
```

## Changing it

1. Add a file with `npx supabase migration new <what-it-does>`. Never edit one that a project online already has, because it won't run there again.
2. Close every new function, then open it to the callers it is for, as in `migrations/20261226100900_who_may_call_what.sql`. The tests fail for a function that isn't on their list.
3. Run `npm test`, then `npx supabase db reset` to try it on your computer. That empties your local database.
4. Send it with `npm run supabase:push`.

To delete a person, use **Authentication, Users** in the Supabase dashboard. Their names, messages, taps and votes go with the account. To delete a class, run `delete from rowmate.classes where id = '...'` in the SQL editor.
