/**
 * A first filter for the demo: strong swearing and telling people to hurt
 * themselves. Real classes check a longer list on the server, where students
 * can't read it or get around it.
 */
const WORDS = ["fuck", "fucker", "motherfucker", "shit", "bullshit", "bitch", "cunt", "asshole", "dickhead", "whore", "slut", "kys"];
const PHRASES = ["kill yourself", "kill your self", "go die"];
const ENDINGS = ["", "s", "es", "ed", "er", "ers", "ing", "in", "y"];

const BLOCKED = new Set(WORDS.flatMap((word) => ENDINGS.map((ending) => word + ending)));
const BLOCKED_SQUEEZED = new Set([...BLOCKED].map(squeeze));

const LOOKALIKES: Record<string, string> = {
  "0": "o", "1": "i", "3": "e", "4": "a", "5": "s", "7": "t", "@": "a", $: "s", "!": "i",
};

export function hasBlockedWord(text: string): boolean {
  const plain = text
    .normalize("NFKD")
    .replace(/[\u0300-\u036f\u200b-\u200d\ufeff]/g, "")
    .toLowerCase()
    // "sh!t" is a word with a lookalike in it. "sh!" at the end is just a shout.
    .replace(/[013457@$!](?=[013457@$!]*[a-z])/g, (mark) => LOOKALIKES[mark] ?? mark);

  const words = plain.split(/[^a-z]+/).filter(Boolean);
  if (words.some(isBlocked)) return true;

  const sentence = ` ${words.join(" ")} `;
  if (PHRASES.some((phrase) => sentence.includes(` ${phrase} `))) return true;

  // "s h i t": three or more single letters in a row, read as one word.
  const spelledOut = sentence.match(/(?<= )(?:[a-z] ){3,}/g) ?? [];
  return spelledOut.some((letters) => isBlocked(letters.replaceAll(" ", "")));
}

function isBlocked(word: string): boolean {
  if (BLOCKED.has(word)) return true;
  // "shiiiit". Only for three in a row, so ordinary double letters are safe.
  return /(.)\1\1/.test(word) && BLOCKED_SQUEEZED.has(squeeze(word));
}

function squeeze(word: string): string {
  return word.replace(/(.)\1+/g, "$1");
}
