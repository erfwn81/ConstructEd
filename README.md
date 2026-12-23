# Rowmate

You walk into class knowing nobody, tap one button, and leave with a study group.

Rowmate is a web app for college classes, built for the ConstructEd 2026 education hackathon. A student taps "I'm lost" and says on what. Once three people are lost on the same thing, seats in a drawing of the lecture hall light up. Rowmate then suggests a group of three or four who are free at the same time, with someone who gets the topic. The group chats, agrees on a time and a public place, and sees each other's real names only when everyone has said yes.

**Try it:** open the app and choose "Try the demo class". It needs no account and takes about two minutes.

## What works today

Milestone 1 of 4 is done: the whole path from "I'm lost" to names, in a demo class that runs in the browser with 40 simulated classmates.

| Milestone | What it adds | Status |
| --- | --- | --- |
| 1. The core in the demo | Class screen, chat, three buttons, matching, group chat, meeting, names | Done |
| 2. Real classes | Supabase, school email codes, making and joining a class, live chat, safety rules | Not started |
| 3. The rest | Open groups, tags, teachers, helpers, emails, better similar wording, private messages | Not started |
| 4. Ready to submit | Simulation script, accessibility pass, fixes from testing with friends | Not started |

## Set it up on a MacBook

1. Install Node 24, from [nodejs.org](https://nodejs.org) or with Homebrew. Node 22.13 or newer also works.

   ```bash
   brew install node@24
   ```

2. Get the code and install the dependencies. npm prints some "peer dependency" warnings about ESLint plugins. They are harmless.

   ```bash
   git clone https://github.com/erfwn81/constructed.git
   ```

   ```bash
   cd constructed
   ```

   ```bash
   npm ci
   ```

3. Start it and open <http://localhost:3000>.

   ```bash
   npm run dev
   ```

There is nothing else to set up. The demo needs no account, key or database.

## Environment variables

None yet. The demo uses no variables at all, and `.env.example` says so. The Supabase and email settings arrive with milestones 2 and 3, and their names will be listed there and here. `.env.local` is ignored by git.

## Put it on Vercel

1. In Vercel, choose **Add New > Project** and import this repo.
2. Keep every setting as it is. Vercel finds Next.js by itself, and there are no variables to add.
3. Choose **Deploy**.

## Set up Supabase

Not needed yet. The steps, the SQL migrations and the access rules come with milestone 2.

## Tests

| Command | What it does |
| --- | --- |
| `npm test` | Unit tests: matching, similar wording, message rules, meeting times, seats, color contrast, and the simulated class |
| `npm run test:e2e` | Builds the app and plays the demo in a real browser at 390 px and 1366 px, with an accessibility scan |
| `npm run typecheck` | TypeScript in strict mode |
| `npm run lint` | ESLint, with no warnings allowed |
| `npm run check` | Type check, lint, unit tests and production build in one go |

The browser tests need Chromium once:

```bash
npx playwright install chromium
```

The simulation (`npm run simulate`) comes with milestone 4.

## How it is built

- **Next.js, React, TypeScript and Tailwind CSS.** Every page is static. The font is served by the app, and the demo makes no request to any other site.
- **One data interface.** Screens only talk to `ClassData` in `src/data/types.ts`. The demo implements it in the browser. Supabase will implement it for real classes, with the same screens.
- **Secrets have no field.** What a screen receives has no place for a count under three, for who agreed to show names, or for who is behind a nickname. So no screen can show them by mistake.
- **Pure rules.** `src/core/` holds the matching function and the other rules. It uses no React, browser, clock or network, so the demo, the server and the simulation can all run the same code.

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
  components/
    class/               Hall, seating chart, three buttons, sheets
    chat/                Message list and message box
    group/               Seats with names, meeting, showing names
    demo/                The "simulated classmates" bar and "Start over"
    ui/                  Button, dialog, icons, seat shape
  app/                   Pages: home, demo, demo/group, privacy, errors
tests/e2e/               The demo, played in a real browser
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

### A meeting

A group shares Tuesday evening. Asked on Wednesday, December 23, 2026 at 5:00 pm, Rowmate suggests "Tuesday, December 29 at 6:00 pm" and "Library, first floor".

## Assumptions

These fill gaps in the plan. Each is the simplest choice that fits.

**Being lost and getting help**

- A student has one active tap of each kind. A new "I'm lost" replaces the last one.
- Posting the very same words as a classmate is not allowed. The app asks the student to tap the classmate's instead, so nothing is merged or doubled on its own.
- Topics are tidied: "I don't get how X works?" becomes "how X works".
- "I get this" lists topics that three or more people are lost on. Others are found by typing.
- A student can be in one group per topic at a time.

**The lecture hall**

- When you are lost too, your white seat gets an amber edge and counts as one of the lit seats.
- Up to 160 seats are drawn one per person. A bigger class shows a sample, with the real count in words.
- On a short screen the blue half makes room for the chat while you write.

**Groups and meetings**

- "Daytime" and "evening" become real hours: 12:30 or 3:00 pm, and 6:00 or 7:30 pm. A meeting is at least two hours away.
- "Ask for another" goes through the other shared times, then a later hour, then the next place.
- You type your real name when you agree to show it, and can take that back until names appear.

**The demo**

- It always waits for someone who can help. Real classes also form groups without one, and say so.
- It is kept in the tab's own storage. A reload keeps it, and closing the tab clears it.
- The blocked word list is short. The full list will be on the server in milestone 2.

**Tools**

- TypeScript 6 is used because the linter doesn't support TypeScript 7 yet.
- Playwright 1.63 is used in place of the newest version, to match the browser on the machine this was built on.

## Known limits

- Real classes don't exist yet. Everything today is the simulated class.
- The simulated classmates answer by spotting words. They are not an AI and can miss the point.
- Similar wording compares words, so it misses topics that mean the same but share no words. Milestone 3 adds a language model for that, in English only.
- Meeting times don't know about holidays or exams.
- It has been tested in Chromium at phone and laptop sizes, but not yet on a real iPhone or in Safari or Firefox.
- A nickname is not perfect anonymity. In real classes the server will be able to link it to a school email. The privacy page says so.

## Credits

AI tools helped build this project, including the code, tests and text. The font is [Rethink Sans](https://github.com/hans-thiessen/Rethink-Sans), under the SIL Open Font License in `src/app/fonts/OFL.txt`.
