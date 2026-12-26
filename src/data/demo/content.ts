/** Everything the simulated classmates are and say. */
import type { FreeTime } from "@/core/free-times.ts";

export const COURSE = {
  id: "demo-biology",
  name: "Intro to biology",
  when: "Room 120, Monday and Wednesday at 10:10 am",
};

export const MEETING_PLACES = [
  "Library, first floor",
  "Student union, by the windows",
  "Science building lobby",
];

export const SAMPLE_REAL_NAME = "Sam Carter";

export const CLASSMATE_NAMES = [
  "Maya Thompson", "Diego Alvarez", "Priya Nair", "Owen Clarke", "Amina Yusuf",
  "Lucas Meyer", "Hannah Kim", "Jamal Brooks", "Sofia Rossi", "Ethan Park",
  "Leila Haddad", "Noah Bennett", "Grace Okafor", "Mateo Cruz", "Emily Zhang",
  "Tyler Reed", "Fatima Rahman", "Ben Sullivan", "Chloe Martin", "Arjun Patel",
  "Zoe Walker", "Marcus Hill", "Ines Moreau", "Daniel Cho", "Ruth Mensah",
  "Kyle Foster", "Yuki Tanaka", "Abby Nelson", "Omar Farouk", "Lena Novak",
  "Isaac Grant", "Tessa Doyle", "Victor Ramos", "Naomi Stein", "Caleb Hughes",
  "Mina Park", "Ross Turner", "Elena Popov", "Jonah Price", "Kavya Iyer",
];

export const MAJORS = ["Biology", "Nursing", "Psychology", "Undecided"];

export interface DemoTopic {
  id: string;
  label: string;
  alsoWritten: string[];
  /** Simulated classmates who tapped before the visitor arrived. */
  lost: number;
  helpers: number;
  /** What a lost classmate says in the group. */
  asks: string[];
  /** What the classmate who gets it says, in order. */
  explains: string[];
  /** What anyone says when it comes up in class chat. */
  chat: string[];
}

export const TOPICS: DemoTopic[] = [
  {
    id: "osmosis",
    label: "osmosis",
    alsoWritten: [
      "which way water moves across a membrane",
      "hypertonic and hypotonic solutions",
      "water potential",
      "diffusion in cells",
    ],
    lost: 4,
    helpers: 1,
    asks: [
      "I keep mixing up hypertonic and hypotonic",
      "the potato lab is what broke me",
      "so in pure water the cell would swell?",
    ],
    explains: [
      "Short version: water moves toward the side with more stuff dissolved in it.",
      "The membrane lets water through but not the salt, so the water does the moving.",
      "So a cell sitting in salty water shrinks, because water leaves it.",
      "And in pure water it swells. A plant cell stops when its wall pushes back.",
    ],
    chat: ["osmosis got me too. I tapped I'm lost on it", "the salt side pulls the water in, that's all I remember"],
  },
  {
    id: "mitosis-meiosis",
    label: "mitosis vs meiosis",
    alsoWritten: ["cell division", "crossing over", "the phases, prophase metaphase anaphase"],
    lost: 3,
    helpers: 1,
    asks: [
      "I can draw one of them but not both",
      "which one has crossing over again?",
      "why does meiosis need two divisions",
    ],
    explains: [
      "Mitosis gives you two cells that match the one you started with. Meiosis gives you four, each with half the chromosomes.",
      "Meiosis divides twice but only copies the DNA once. That's how you end up with half.",
      "Crossing over is a meiosis thing, in the first prophase.",
      "If it's for growing or healing, it's mitosis. If it's for eggs or sperm, it's meiosis.",
    ],
    chat: ["I made flashcards for the phases and I still mix them up", "mitosis is two cells, meiosis is four, right?"],
  },
  {
    id: "atp",
    label: "what ATP actually does",
    alsoWritten: ["cell energy", "ADP and phosphate", "cellular respiration", "mitochondria"],
    lost: 2,
    helpers: 1,
    asks: ["is ATP the energy or does it carry the energy", "where does the phosphate go", "I got lost when ADP showed up"],
    explains: [
      "Think of ATP as a charged battery. When it turns into ADP, the cell gets energy it can use.",
      "Then the mitochondria use energy from food to turn ADP back into ATP.",
      "Cells don't store much of it. They make it and spend it all day long.",
    ],
    chat: ["ATP is the battery one, right?", "the ADP to ATP loop needs its own lecture"],
  },
  {
    id: "light-reactions",
    label: "the light reactions",
    alsoWritten: ["photosynthesis", "the calvin cycle", "chloroplasts and thylakoids"],
    lost: 1,
    helpers: 1,
    asks: ["which half makes the oxygen", "is the Calvin cycle part of this or after it", "I lost the thread at NADPH"],
    explains: [
      "The light reactions happen in the thylakoid membrane. They make ATP and NADPH.",
      "Water gets split there too, and that's where the oxygen comes from.",
      "Then the Calvin cycle spends that ATP and NADPH to build sugar.",
    ],
    chat: ["photosynthesis was fine until NADPH showed up", "the oxygen comes from the water, that one surprised me"],
  },
  {
    id: "punnett",
    label: "reading a Punnett square",
    alsoWritten: ["dominant and recessive alleles", "genetics crosses", "genotype and phenotype"],
    lost: 2,
    helpers: 1,
    asks: ["do the parents go on the top or the side", "I never know when to write a lowercase letter", "is 3 to 1 always the answer"],
    explains: [
      "One parent goes across the top and the other down the side. Each box is one possible kid.",
      "Aa with Aa gives you one AA, two Aa and one aa.",
      "So a recessive trait shows up about one time in four for that cross.",
    ],
    chat: ["I always forget which letter goes on top", "Punnett squares are the only part I like"],
  },
  {
    id: "dna-copying",
    label: "how DNA copies itself",
    alsoWritten: ["DNA replication", "helicase and polymerase", "lagging strand"],
    lost: 1,
    helpers: 1,
    asks: ["why is one side made in pieces", "what does ligase even do", "leading and lagging, I can't keep them straight"],
    explains: [
      "Helicase unzips the two strands, and each one is the pattern for a new strand.",
      "Polymerase only builds in one direction, so one side has to be made in short pieces.",
      "Ligase joins those pieces together at the end.",
    ],
    chat: ["the lagging strand is the one in pieces", "replication would be easier with a video"],
  },
];

export interface DemoOpenGroup {
  /** Null for a first-day group. */
  topicId: string | null;
  taken: number;
  someoneGetsIt: boolean;
  sharedTimes: readonly FreeTime[];
  hasMeeting: boolean;
}

/** Groups with a seat left. Between them they cover the whole week, so one fits whenever the visitor is free. */
export const OPEN_GROUPS: DemoOpenGroup[] = [
  { topicId: "osmosis", taken: 2, someoneGetsIt: true, sharedTimes: ["mon-day", "tue-eve", "thu-day"], hasMeeting: false },
  { topicId: "mitosis-meiosis", taken: 3, someoneGetsIt: true, sharedTimes: ["wed-eve"], hasMeeting: true },
  { topicId: null, taken: 3, someoneGetsIt: false, sharedTimes: ["mon-eve", "wed-day", "fri-day"], hasMeeting: false },
  { topicId: "dna-copying", taken: 3, someoneGetsIt: false, sharedTimes: ["tue-day", "thu-eve", "fri-eve"], hasMeeting: false },
];

/** For a topic that only the visitor knows. */
export const ANY_TOPIC = {
  asks: [
    "same here, I nodded along and understood none of it",
    "the reading didn't help me at all",
    "I got the first half and then lost the thread",
  ],
  explains: [
    "Let's find the last thing that did make sense and go from there.",
    "I have decent notes from that lecture. I'll bring them.",
    "The practice problems at the end of the chapter helped me more than the reading did.",
    "Try explaining it back to me when we meet. That's how I found the holes in mine.",
  ],
};

export const GROUP_HELLOS = {
  helper: ["Hey, I think I get this one. Which part is losing you?", "Hi all. I can help with this. Where did it stop making sense?"],
  lost: ["hi! so glad it's not just me", "hey, thanks for doing this"],
  noHelper: ["ok so none of us get it. at least we're in it together", "hi! maybe we each take one page of the reading?"],
  /** When the visitor is the one who gets it. */
  toHelper: ["hi! thank you for offering to help", "hey! ok I have so many questions"],
  firstDay: [
    "hi! I don't know a single person in this class either",
    "hey, same. I sit on the left near the back",
    "want to go over this week's notes when we meet?",
  ],
};

export const GROUP_REPLIES = {
  thanks: ["any time", "of course"],
  hello: ["hey!", "hi hi"],
  helped: ["oh that actually helps", "wait, that makes so much more sense", "ok I think I get it now", "can you show us with a drawing when we meet?"],
  firstDay: ["haha same", "good to know I'm not the only one", "I was so nervous about this class", "we should sit together on Wednesday"],
  other: ["yeah, same", "ok let's start with that when we meet", "good point", "I'll bring my notes too"],
  meeting: ["the time up top works for me", "I can do that time"],
};

/** When the visitor sits down in a group that was already there. */
export const AFTER_JOINING = ["hi {name}, glad you found us", "welcome, {name}! we kept a seat for you"];
export const AFTER_NEW_TIME = ["that one's better for me too, honestly", "works for me"];
export const AFTER_MEETING_SET = ["great, see you {day}", "perfect. I'll save us a table"];
export const AFTER_NAMES = ["nice to meet you, {name}", "ha, I sit right behind you, {name}"];

/** Replies to the visitor in class chat, by what they said. */
export const CLASS_REPLIES = {
  hello: ["hey!", "hi, welcome", "hey hey"],
  thanks: ["no problem", "any time"],
  exam: ["I think the exam covers chapters 5 to 8", "she said the exam is mostly the lecture slides"],
  lab: ["lab is in the basement, room B12", "we need goggles for lab this week"],
  homework: ["the problem set is due Friday at midnight", "question 4 took me forever"],
  question: ["I was wondering the same thing", "good question, I'd ask that on Wednesday", "following, I don't know either"],
  lost: ["tap I'm lost, a few of us did", "you're not the only one"],
  other: ["same honestly", "yeah, fair", "I felt that", "agreed"],
};

/** How a classmate begins, and what they say once the visitor lets them. */
export const PRIVATE_REQUEST = "hi! do you have notes from Monday? I missed the first half";
export const AFTER_PRIVATE_YES = ["thank you! no rush, any time before Friday is great"];

export const PRIVATE_REPLIES = {
  /** A yes to the visitor's first message. */
  first: ["hey, sure! what's up", "hi! yes, happy to talk", "oh hey, of course"],
  hello: ["hey!", "hi hi"],
  thanks: ["any time", "of course", "no problem at all"],
  meeting: ["I'm usually in the library before class", "after class works for me", "sure, let's do that"],
  question: ["I think so, but check the slides", "let me look at my notes first", "not sure. want to ask on Wednesday?"],
  other: ["yeah, makes sense", "ok, good to know", "ha, same here", "sounds good"],
};

/** Said now and then while the visitor is in the class. */
export const CHATTER = [
  "is anyone else's textbook code not working",
  "ok the slides from today are up",
  "wait, she posted the slides already? nice",
  "did anyone get the thing about surface area and volume",
  "small cells, more surface for their size. I think that's it",
  "is there class on Wednesday or is it a reading day",
  "there's class. I checked the syllabus",
  "my lab partner dropped so I'm on my own now",
  "you can join us, we only have two at our table",
  "the practice quiz is harder than the real one, don't panic",
  "someone left a blue water bottle in the third row",
  "I have it! I'll bring it on Wednesday",
];

export interface HistoryLine {
  /** Which classmate, so that the same person can answer. */
  who: number;
  daysAgo: number;
  /** 24-hour clock. */
  at: string;
  text: string;
}

/** Class chat from before the visitor arrived, oldest first. */
export const HISTORY: HistoryLine[] = [
  { who: 0, daysAgo: 16, at: "10:02", text: "is this the right chat for the 10:10 section" },
  { who: 1, daysAgo: 16, at: "10:04", text: "yes, room 120" },
  { who: 2, daysAgo: 16, at: "10:06", text: "I'm in the wrong building, walking fast" },
  { who: 1, daysAgo: 16, at: "10:07", text: "she hasn't started yet, you're good" },
  { who: 3, daysAgo: 16, at: "11:25", text: "so that was a lot for a first day" },
  { who: 4, daysAgo: 16, at: "11:27", text: "I wrote down four pages and I can't read any of it" },
  { who: 5, daysAgo: 15, at: "18:40", text: "do we need the paper textbook or is the online one fine" },
  { who: 6, daysAgo: 15, at: "18:52", text: "online is fine, she said so in the syllabus" },
  { who: 7, daysAgo: 14, at: "09:48", text: "does anyone know where lab meets" },
  { who: 8, daysAgo: 14, at: "09:51", text: "basement, B12. it's cold, bring a jacket" },
  { who: 9, daysAgo: 14, at: "16:15", text: "lab was fun actually" },
  { who: 10, daysAgo: 13, at: "20:31", text: "how are people taking notes, laptop or paper" },
  { who: 11, daysAgo: 13, at: "20:33", text: "paper. I need to draw the cells" },
  { who: 12, daysAgo: 13, at: "20:40", text: "I type and then redraw them later, it's slow but it works" },
  { who: 3, daysAgo: 12, at: "11:30", text: "the clicker questions count for points, right" },
  { who: 13, daysAgo: 12, at: "11:32", text: "just for showing up, not for being right" },
  { who: 3, daysAgo: 12, at: "11:32", text: "oh thank god" },
  { who: 14, daysAgo: 10, at: "19:05", text: "problem set 1 question 6, are we supposed to show the units" },
  { who: 6, daysAgo: 10, at: "19:11", text: "I'd show them. she took points off my friend last year for that" },
  { who: 15, daysAgo: 9, at: "10:58", text: "she's talking so fast today" },
  { who: 16, daysAgo: 9, at: "10:59", text: "I stopped writing ten minutes ago" },
  { who: 17, daysAgo: 9, at: "11:24", text: "the recording goes up tonight, I asked" },
  { who: 18, daysAgo: 8, at: "14:20", text: "is the reading for Wednesday all of chapter 5" },
  { who: 13, daysAgo: 8, at: "14:26", text: "5.1 to 5.3" },
  { who: 19, daysAgo: 7, at: "12:10", text: "I transferred this semester and I still don't know anyone in here" },
  { who: 20, daysAgo: 7, at: "12:12", text: "same, I commute so I leave right after" },
  { who: 21, daysAgo: 7, at: "12:15", text: "I'm in the second row most days, come say hi" },
  { who: 22, daysAgo: 6, at: "17:45", text: "quiz went ok? I ran out of time on the last one" },
  { who: 23, daysAgo: 6, at: "17:47", text: "everyone ran out of time on the last one" },
  { who: 24, daysAgo: 5, at: "10:20", text: "is it just me or is the projector really dim" },
  { who: 25, daysAgo: 5, at: "10:21", text: "it's dim. I'm copying off my neighbor" },
  { who: 26, daysAgo: 5, at: "11:28", text: "chapter 5 is where I stopped feeling smart" },
  { who: 27, daysAgo: 4, at: "21:02", text: "does anyone have the diagram of the membrane from today" },
  { who: 11, daysAgo: 4, at: "21:09", text: "it's slide 14 in the deck she posted" },
  { who: 27, daysAgo: 4, at: "21:10", text: "found it, thank you" },
  { who: 28, daysAgo: 3, at: "13:33", text: "lab report is one per table or one each" },
  { who: 8, daysAgo: 3, at: "13:36", text: "one per table" },
  { who: 29, daysAgo: 2, at: "11:22", text: "ok that lecture lost me completely" },
  { who: 30, daysAgo: 2, at: "11:23", text: "I was fine until the salt water thing" },
  { who: 4, daysAgo: 2, at: "11:24", text: "same, everyone was nodding so I nodded" },
  { who: 31, daysAgo: 2, at: "19:15", text: "exam 1 is in two weeks, just putting that out there" },
  { who: 32, daysAgo: 2, at: "19:16", text: "please don't" },
];

/** The last few minutes before the visitor arrived. */
export const JUST_NOW: { who: number; minutesAgo: number; text: string }[] = [
  { who: 33, minutesAgo: 14, text: "ok who else is lost on osmosis" },
  { who: 34, minutesAgo: 13, text: "me. I tapped the button" },
  { who: 12, minutesAgo: 11, text: "I looked around and nobody looks confused, how" },
  { who: 35, minutesAgo: 10, text: "four of us are, look at the seats" },
  { who: 19, minutesAgo: 6, text: "my roommate's first-day group met yesterday and it was actually nice" },
  { who: 26, minutesAgo: 5, text: "wait, how do you get one of those" },
  { who: 19, minutesAgo: 4, text: "tap I don't know anyone here and say when you're free" },
  { who: 36, minutesAgo: 2, text: "does she ever post the answers to the clicker questions" },
];
