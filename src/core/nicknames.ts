import { pickOne, shuffle, type Random } from "./random.ts";

/** Neutral or kind words only: nobody chooses their first nickname. */
export const FIRST_WORDS = [
  "Quiet", "Brave", "Early", "Gentle", "Bright", "Steady", "Curious", "Sunny",
  "Patient", "Swift", "Calm", "Clever", "Cheerful", "Daring", "Eager", "Friendly",
  "Golden", "Happy", "Honest", "Jolly", "Keen", "Kind", "Lively", "Loyal",
  "Lucky", "Mellow", "Merry", "Modest", "Neat", "Noble", "Plucky", "Polite",
  "Proud", "Ready", "Silver", "Sturdy", "Tidy", "Warm", "Wise", "Witty",
] as const;

export const SECOND_WORDS = [
  "Heron", "Otter", "Finch", "Badger", "Wren", "Fox", "Owl", "Robin",
  "Lynx", "Swallow", "Beaver", "Falcon", "Hare", "Ibis", "Kestrel", "Lark",
  "Marten", "Newt", "Osprey", "Puffin", "Quail", "Raven", "Seal", "Tern",
  "Vole", "Walrus", "Yak", "Bison", "Crane", "Dolphin", "Egret", "Ferret",
  "Gecko", "Grouse", "Jay", "Koala", "Magpie", "Moose", "Panda", "Stork",
] as const;

export function sameName(a: string, b: string): boolean {
  return a.trim().toLowerCase() === b.trim().toLowerCase();
}

/** A random nickname that nobody in the class has. */
export function pickNickname(random: Random, taken: Iterable<string>): string {
  const used = new Set([...taken].map((name) => name.trim().toLowerCase()));
  const isFree = (name: string) => !used.has(name.toLowerCase());

  for (let attempt = 0; attempt < 40; attempt++) {
    const name = `${pickOne(random, FIRST_WORDS)} ${pickOne(random, SECOND_WORDS)}`;
    if (isFree(name)) return name;
  }
  // A very full class: walk every pair, then start adding numbers.
  const pairs = shuffle(random, FIRST_WORDS).flatMap((first) => SECOND_WORDS.map((second) => `${first} ${second}`));
  const free = pairs.find(isFree);
  if (free) return free;
  for (let n = 2; ; n++) {
    const name = `${pairs[0]} ${n}`;
    if (isFree(name)) return name;
  }
}
