# Rowmate

You walk into class knowing nobody, tap one button, and leave with a study group.

Rowmate is a web app for college classes, built for the ConstructEd 2026 education hackathon. A student taps "I'm lost" and says on what. Once three people are lost on the same thing, seats in a drawing of the lecture hall light up. Rowmate then suggests a group of three or four who are free at the same time, with someone who gets the topic. The group chats, agrees on a time and a public place, and sees each other's real names only when everyone has said yes.

**Try it:** open the app and choose "Try the demo class". It needs no account and takes about two minutes.

## What works today

Milestones 1 and 2 of 4 are done. The demo class runs in the browser with 40 simulated classmates. Real classes work from a shared link to a group with names. They have been tested with several students at once against Supabase on a computer, but not yet on a hosted Supabase project.

| Milestone | What it adds | Status |
| --- | --- | --- |
| 1. The core in the demo | Class screen, chat, three buttons, matching, group chat, meeting, names | Done |
| 2. Real classes | Supabase, school email codes, making and joining a class, live chat, buttons, groups, safety rules | Done, needs [your own Supabase project](#turn-on-real-classes) |
| 3. The rest | Open groups, tags, teachers, helpers, emails, better similar wording, private messages | Not started |
| 4. Ready to submit | Simulation script, accessibility pass, fixes from testing with friends | Not started |

## Set it up on a MacBook

1. Install Node 24 from [nodejs.org](https://nodejs.org), or with these two Homebrew commands. The newest Node 22 also works.

   ```bash
   brew install node@24
   ```

   ```bash
   brew link --force node@24
   ```

2. Get the code and install the dependencies. npm prints some "peer dependency" warnings about ESLint plugins. They are harmless.

   ```bash
   git clone https://github.com/erfwn81/ConstructEd.git
   ```

   ```bash
   cd ConstructEd
   ```

   ```bash
   npm ci
   ```

3. Start it and open <http://localhost:3000>.

   ```bash
   npm run dev
   ```

The demo works right away. It needs no account, key or database.

## Turn on real classes

Real classes need Supabase, which holds the accounts, the messages and the rules. Try it on your Mac first, or go straight to a hosted project.

### On your Mac, without an account

This needs [Docker Desktop](https://www.docker.com/products/docker-desktop/), up and running.

1. Start Supabase. The first time, it downloads for a few minutes.

   ```bash
   npm run supabase
   ```

2. Copy `.env.example` to `.env.local`, and fill in the "Project URL" and the "Publishable" key that it printed. To see them again, run `npx supabase status`.

   ```bash
   cp .env.example .env.local
   ```

3. Run `npm run dev` again and choose "Make a class". Any made-up school address works, such as `sam@unc.edu`. Every email lands in a mailbox on your Mac, at <http://127.0.0.1:54324>, so that's where the codes are.

To be two students at once, open the class link in a private window. `npx supabase stop` turns it all off again.

### Online, for real students

1. **Make a project** at [supabase.com](https://supabase.com/dashboard). The free plan is enough to start.

2. **Connect an email service**, under [Authentication, SMTP settings](https://supabase.com/dashboard/project/_/auth/smtp). Do this before step 3. Supabase's own email service writes only to your project's team, twice an hour, and a new free project can't use Rowmate's email text with it. Two services that cost nothing:

   | | Without a domain | With a domain of your own |
   | --- | --- | --- |
   | Service | A Gmail account made just for this | [Resend](https://resend.com) |
   | Emails a day | 500 | 100 |
   | Sender email | The Gmail address | Such as `no-reply@your-domain.com` |
   | Host | `smtp.gmail.com` | `smtp.resend.com` |
   | Port | `465` | `465` |
   | Username | The Gmail address | `resend` |
   | Password | An [app password](https://support.google.com/accounts/answer/185833) | An API key |

   An app password opens the whole mailbox, so don't use your personal Gmail account. Ask someone at the school to try it before the first class, because some schools hold back mail from new senders.

3. **Send the database, the functions and the settings** to your project. Sign in and pick the project once:

   ```bash
   npx supabase login
   ```

   ```bash
   npx supabase link
   ```

   Then push. It shows the changes to the database and to the settings, and asks before each. Run this one again after every update that touches the `supabase` folder.

   ```bash
   npm run supabase:push
   ```

4. **Close public channels.** Under [Realtime, Settings](https://supabase.com/dashboard/project/_/realtime/settings), turn off "Allow public access to channels". Rowmate only uses private ones.

5. **Connect the app.** Put the two values below in `.env.local` for your Mac, and in Cloudflare for everyone else.

A free project pauses after a week without use. You can wake it up in the Supabase dashboard.

## Environment variables

| Name | What it is | Example |
| --- | --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | The address of your Supabase project | `https://abcdefghijklmnop.supabase.co` |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | The project's publishable key | Starts with `sb_publishable_` |

Both are in the Supabase dashboard, behind **Connect** at the top of your project. Without them the app still runs, with the demo only.

Neither is a secret. They end up in the browser, and all they open is a set of functions that check who is asking. **Never put the secret key (`sb_secret_...`) or the `service_role` key anywhere in this app.** The two server functions get it from Supabase itself. Git ignores `.env.local`.

The email settings for milestone 3 will be listed here too.

## Put it on Cloudflare

Every page is a finished file, so Cloudflare serves them without running any code. Those requests are free.

1. In the [Cloudflare dashboard](https://dash.cloudflare.com/?to=/:account/workers-and-pages/create), choose **Connect GitHub** and pick this repo.
2. Keep the name `rowmate`. It has to match the one in `wrangler.jsonc`.
3. Set the build command to `npm run build` and the deploy command to `npx wrangler deploy`.
4. For real classes, add the two variables from above as **build** variables. For the demo alone, skip this.
5. Choose **Deploy**. From then on, every push to `main` puts the new version online. If you change a variable, deploy again, because the values are built into the pages.

To send a version from your Mac instead, run `npx wrangler login` once and then `npm run deploy`. It uses the values in your `.env.local`.

## Tests

| Command | What it does | Needs |
| --- | --- | --- |
| `npm test` | More than 500 tests: matching and the other rules, the demo class, the database, the server functions, and what reaches each student's browser | |
| `npm run typecheck` | TypeScript in strict mode | |
| `npm run lint` | ESLint, with no warnings allowed | |
| `npm run check` | All of the above and a production build | |
| `npm run test:e2e` | Plays the demo in a real browser at 390 px and 1366 px, with an accessibility scan | Chromium |
| `npm run test:live` | Up to four students in one real class, each in their own browser, at both widths | Chromium, and `npm run supabase` first |

The browser tests need Chromium once:

```bash
npx playwright install chromium
```

The database tests run the real migrations in a PostgreSQL that starts inside the test, so they need no Docker. Many of them attack the rules: an outsider reading a class, a member reading another group's chat, someone reading raw taps or votes, and someone trying to link a nickname to an account.

GitHub runs the same steps as `npm run check` on every pull request. The simulation (`npm run simulate`) comes with milestone 4.

## How it is built

- **Next.js, React, TypeScript and Tailwind CSS.** Every page is static. The font is served by the app. The demo makes no request to any other site, a real class talks only to its Supabase project, and the browser enforces both.
- **One data interface.** Screens only talk to `ClassData` in `src/data/types.ts`. The demo implements it in the browser, and Supabase implements it for real classes. Both use the same screens.
- **Secrets have no field.** What a screen receives has no place for a count under three, for who agreed to show names, or for who is behind a nickname. So no screen can show them by mistake.
- **Pure rules.** `src/core/` holds the matching function and the other rules. It uses no React, browser, clock or network, so the demo and the server run the same code.
- **The database decides.** Every table is closed to every browser. The only way in is through functions that check who is asking, each time. [supabase/README.md](supabase/README.md) lists the functions, the tables and the reasons.

### File map

```text
src/
  core/                  The rules, with a unit test beside them
    matching.ts          Turns taps into groups. One pure function with a seed
    similar.ts           Finds similar topics by comparing words
    counts.ts            "Three or more", and how long a tap lasts
    meeting.ts           Picks a time and a public place
    seats.ts             Lays out the hall and picks which seats light up
    message-rules.ts     Links, length, blocked words, one message every few seconds
    free-times.ts        Monday to Friday, daytime or evening
    nicknames.ts         "Quiet Heron" and friends
    random.ts            Random numbers from a seed
  data/
    types.ts             The one interface between screens and a class
    class-data-context.tsx  Gives the screens their class
    demo/                The simulated class
      world.ts           What the server would do, plus classmates who react
      snapshot.ts        Decides what the browser screen may know
      content.ts         The course, the people and what they say
      replies.ts         Picks an answer to what you write
      state.ts           The private state of the class
      demo-class-data.ts Timers and saving in the tab
    live/                Real classes
      live-class-data.ts Asks the database, and asks again when something changes
      live-chat.ts       One chat: newest messages, older ones, and gaps
      listen.ts          Live events
      session.ts         Signing in with a code
      supabase.ts        Calls a database function, and turns its answer into words
  components/
    account/             Signing in, making, joining and listing classes
    class/               Hall, seating chart, three buttons, sheets, settings
    chat/                Message list, message box, reporting and blocking
    group/               Seats with names, meeting, showing names, leaving
    demo/                The "simulated classmates" bar and "Start over"
    ui/                  Button, dialog, icons, seat shape
  app/                   Pages: home, demo, make, join, class, group, settings, privacy
supabase/
  README.md              Every table, function, limit and rule on the server
  migrations/            The database, in the order it is built
  functions/             The two server functions: find groups, similar topics
  templates/code.html    The email with the code
  config.jsonc           Supabase settings, for your Mac and for the hosted project
tests/
  db/                    The database rules, and attacks on them
  functions/             The server functions
  class-data/            Real classes without a browser, on the real database code
  e2e/                   The demo, played in a real browser
  live/                  Real classes, with several students in real browsers
scripts/                 The security headers, and the file that tells Cloudflare to send them
wrangler.jsonc           Cloudflare settings
.github/workflows/       Runs the checks on every pull request
```

## Examples

### Matching

Four people are lost on osmosis. Cy gets it. Dee is only free on Monday, when nobody else is.

```ts
matchGroups({
  seed: "monday",
  people: [
    { id: "ana", freeTimes: ["tue-eve", "thu-day"] },
    { id: "ben", freeTimes: ["tue-eve"] },
    { id: "cy", freeTimes: ["tue-eve", "fri-day"] },
    { id: "dee", freeTimes: ["mon-day"] },
    { id: "eli", freeTimes: ["tue-eve", "wed-eve"] },
  ],
  lost: ["ana", "ben", "dee", "eli"].map((personId) => ({ personId, topicId: "osmosis" })),
  helpers: [{ personId: "cy", topicId: "osmosis" }],
  firstDay: [],
  blocks: [],
});
```

```json
{
  "groups": [
    {
      "topicId": "osmosis",
      "memberIds": ["ana", "ben", "cy", "eli"],
      "helperIds": ["cy"],
      "sharedTimes": ["tue-eve"]
    }
  ],
  "waiting": ["dee"]
}
```

The same input and seed always give the same groups. The function first makes sure lost students get someone who can help, then places as many people as it can, then puts shared tags together. In the tests, it scores the same as a search through every possible answer on small random classes.

### Similar wording

The topics so far are "osmosis", "mitosis vs meiosis" and "the krebs cycle".

| Typed | Suggested |
| --- | --- |
| how does osmosis even work | osmosis |
| krebs | the krebs cycle |
| exam dates | nothing |

### School emails

A class is open to `unc.edu`.

| Address | Answer |
| --- | --- |
| `sam@unc.edu`, `sam@live.unc.edu` | A code is on its way |
| `sam@notunc.edu` | This class is for unc.edu addresses, and yours is at notunc.edu. |
| `sam@gmail.com` | Use your school email. An address at gmail.com can't make or join a class. |

### A meeting

A group shares Tuesday evening. Asked on Wednesday, December 23, 2026 at 5:00 pm, Rowmate suggests "Tuesday, December 29 at 6:00 pm" and "Library, first floor".

## Assumptions

These fill gaps in the plan. Each is the simplest choice that fits.

**Being lost and getting help**

- A student has one active tap of each kind. A new "I'm lost" replaces the last one.
- Posting the very same words as a classmate is not allowed. The app asks the student to tap the classmate's instead, so nothing is merged or doubled on its own.
- Topics are tidied: "I don't get how X works?" becomes "how X works".
- "I get this" lists topics that three or more people are lost on. Others are found by typing.
- The whole class can read a topic, so it can be reported like a message. Three reports take it down.

**The lecture hall**

- When you are lost too, your white seat gets an amber edge and counts as one of the lit seats.
- Up to 160 seats are drawn one per person. A bigger class shows a sample, with the real count in words.
- On a short screen the blue half makes room for the chat while you write.

**Making and joining a class**

- A school email is any address that isn't from a public provider such as Gmail. There is no complete list of schools to check against.
- The emailed code has eight digits and works for ten minutes.
- One mailbox is one person. `sam+2@unc.edu` can't join a class that `sam@unc.edu` is in.
- Endings that many schools share, such as `ac.uk`, are refused. A class needs the school's own part, such as `gla.ac.uk`.
- Everyone in a class can share its link. Only the owner can replace it.
- A student can make five classes a day. A class can have ten email endings and ten meeting places.

**Groups and meetings**

- Rowmate waits two minutes for someone who gets the topic. After that, it forms the group without one and says so.
- Everyone who is asked has 12 hours to answer. The group opens at three yeses. A fourth person can still join until the 12 hours are up or names are shown.
- Groups are found while someone in the class has the app open.
- A student can be in one group per topic at a time, and can leave a group. If someone leaves before names are shown, everyone is asked about names again. Otherwise the group could tell who hadn't agreed.
- "Daytime" and "evening" become real hours: 12:30 or 3:00 pm, and 6:00 or 7:30 pm. A meeting is at least two hours away.
- "Ask for another" goes through the other shared times, then a later hour, then the next place. Two hours after a meeting, the group can find a new time.
- You type your real name when you agree to show it, and can take that back until names appear.

**Safety**

- A block hides the name you blocked and keeps the person behind it out of your groups. It doesn't hide their messages under another name, because that would tell you who it is.
- A small group has only two or three other people, so a message there is hidden once all of them have reported it.
- Whoever looks after a class can read a message from a small group only after someone in that group reported it.
- A mute and a pause stop all writing, group chats and new topics included. A pause lasts up to eight hours.
- While class chat is off, its old messages are hidden too. They come back with it.

**The demo**

- It always waits for someone who can help. Real classes also form groups without one.
- It is kept in the tab's own storage. A reload keeps it, and closing the tab clears it.

**Tools**

- TypeScript 6 is used because the linter doesn't support TypeScript 7 yet.
- Playwright 1.63 is used in place of the newest version, to match the browser on the machine this was built on.

## Known limits

- Real classes were tested with the copy of Supabase that runs on a computer, and not yet by several students on the hosted one.
- A nickname is not perfect anonymity. The server can link it to a school email, and the app's privacy page says so.
- A student with two different school mailboxes can join a class twice.
- There's no button yet to leave a class, or to delete a class or an account. Whoever runs the Supabase project can do both, as described [at the end of the server page](supabase/README.md#changing-it).
- Supabase's free plan carries 200 people at once, and 100 live updates a second. One message to 100 open apps is 100 updates. When a big class goes over that, the app checks for news every ten seconds until live updates return.
- The simulated classmates answer by spotting words. They are not an AI and can miss the point.
- Similar wording compares words, so it misses topics that mean the same but share no words. Milestone 3 adds a language model for that, in English only.
- The blocked word list is short and in English.
- Meeting times don't know about holidays or exams.
- It has been tested in Chromium at phone and laptop sizes, but not yet on a real iPhone or in Safari or Firefox.

## Credits

AI tools helped build this project, including the code, tests and text. The font is [Rethink Sans](https://github.com/hans-thiessen/Rethink-Sans), under the SIL Open Font License in `src/app/fonts/OFL.txt`.
