/**
 * Finds things classmates already wrote that sound like what someone is typing.
 * Plain word matching: the demo always uses it, and real classes fall back to it
 * when the embedding model is slow or down. It only ever suggests. Two topics
 * become one only when a student says they mean the same.
 */
export interface Wording {
  id: string;
  /** The topic as the first person wrote it. */
  label: string;
  /** Other ways that classmates have put the same thing. Never shown. */
  alsoWritten?: readonly string[];
}

export const MOST_SUGGESTIONS = 3;
const GOOD_ENOUGH = 0.5;

const FILLER = new Set(
  (
    "a about all am an and any are as at be been but by can cannot confused confusing did do does doing dont " +
    "even for from get gets got had has have help her him how i idea if im in is it its just know like lost " +
    "make makes me my no not of on or out really second first so some stuck than that the their them then " +
    "there these thing things this those through to too understand up was we were what whats when where which " +
    "while who why will with work works would you your"
  ).split(" "),
);

export function findSimilar<T extends Wording>(
  text: string,
  wordings: readonly T[],
  limit: number = MOST_SUGGESTIONS,
): T[] {
  return wordings
    .map((wording) => ({
      wording,
      score: Math.max(...[wording.label, ...(wording.alsoWritten ?? [])].map((w) => similarity(text, w))),
    }))
    .filter(({ score }) => score >= GOOD_ENOUGH)
    .sort((a, b) => b.score - a.score || (a.wording.label < b.wording.label ? -1 : 1))
    .slice(0, limit)
    .map(({ wording }) => wording);
}

/**
 * How alike two texts have to be in the gte-small model's numbers. Everything
 * scores high there: unrelated topics of one class still reach 0.8. Both limits
 * come from 80 made-up phrases for 7 classes. They find 34 of the 48 that mean
 * the same as a topic, where words alone find 2, and suggest something for 3 of
 * the 32 that mean something else.
 */
const ALIKE = 0.825;
const CLOSE_TO_THE_BEST = 0.03;

/** The same list, topped up with topics that mean the same in other words. */
export function findAlike<T extends Wording & { likeness: number | null }>(
  text: string,
  topics: readonly T[],
  limit: number = MOST_SUGGESTIONS,
): T[] {
  const byWords = findSimilar(text, topics, limit);
  const enough = Math.max(ALIKE, ...topics.map((topic) => (topic.likeness ?? 0) - CLOSE_TO_THE_BEST));
  const byMeaning = topics
    .filter((topic) => !byWords.includes(topic) && topic.likeness !== null && topic.likeness >= enough)
    .sort((a, b) => b.likeness! - a.likeness!);
  return [...byWords, ...byMeaning].slice(0, limit);
}

/** From 0 (nothing in common) to 1 (the same words). */
export function similarity(a: string, b: string): number {
  const left = words(a);
  const right = words(b);
  if (left.length === 0 || right.length === 0) return 0;
  const forward = coverage(left, right);
  const backward = coverage(right, left);
  // One side may be a single word of a longer sentence, so the better-covered
  // side counts for most of the score.
  return 0.7 * Math.max(forward, backward) + 0.3 * Math.min(forward, backward);
}

/** How much of `from` can be found in `to`. Longer words say more. */
function coverage(from: readonly string[], to: readonly string[]): number {
  let found = 0;
  let total = 0;
  for (const word of from) {
    const weight = Math.min(word.length, 8);
    total += weight;
    found += weight * Math.max(...to.map((other) => wordLikeness(word, other)));
  }
  return found / total;
}

function wordLikeness(a: string, b: string): number {
  if (a === b) return 1;
  const [short, long] = a.length <= b.length ? [a, b] : [b, a];
  // Half-typed words: "osm" already finds "osmosis".
  if (short.length >= 3 && long.startsWith(short)) return 0.75 + 0.25 * (short.length / long.length);
  const typosAllowed = short.length >= 8 ? 2 : short.length >= 5 ? 1 : 0;
  return typosAllowed > 0 && editDistance(short, long, typosAllowed) <= typosAllowed ? 0.8 : 0;
}

function words(text: string): string[] {
  const all = text
    .normalize("NFKD")
    .replace(/[\u0300-\u036f'’]/g, "")
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
  return all.filter((word) => !FILLER.has(word)).map(stem);
}

/** Just enough to match plurals and verb endings. */
function stem(word: string): string {
  if (word.length <= 4 || /(ss|is|us)$/.test(word)) return word;
  return word
    .replace(/ies$/, "y")
    .replace(/(?<=[^aeiou]{2}|[aeiou][^aeiou])(ing|ed)$/, "")
    .replace(/s$/, "");
}

/** Levenshtein distance with swaps, giving up once it passes `limit`. */
function editDistance(a: string, b: string, limit: number): number {
  if (Math.abs(a.length - b.length) > limit) return limit + 1;
  let beforeLast: number[] = [];
  let last = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) {
      const same = a[i - 1] === b[j - 1];
      let cost = Math.min(last[j]! + 1, row[j - 1]! + 1, last[j - 1]! + (same ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        cost = Math.min(cost, beforeLast[j - 2]! + 1);
      }
      row.push(cost);
    }
    if (Math.min(...row) > limit) return limit + 1;
    beforeLast = last;
    last = row;
  }
  return last[b.length]!;
}
