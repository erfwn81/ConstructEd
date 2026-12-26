/**
 * The tags someone can pick to describe themselves. The database keeps the
 * same list in rowmate.tag_choices, and a test compares the two.
 *
 * None of them is about health, money, faith, family or where someone is from.
 * A nickname's tags stay hidden until three people in the class share them.
 */
export const YEARS = ["First year", "Second year", "Third year", "Fourth year", "Grad student"];

export const OTHER_TAGS = [
  "Commuter", "Lives on campus", "Transfer", "Works part time", "Early bird", "Night owl",
];

/** A major is typed, because every school names them differently. */
export const MAJOR_LENGTH = 40;

/** What someone's own list of tags means for the form that changes them. */
export function readTags(tags: readonly string[]): { year: string | null; others: string[]; major: string } {
  return {
    year: YEARS.find((year) => tags.includes(year)) ?? null,
    others: OTHER_TAGS.filter((tag) => tags.includes(tag)),
    major: tags.find((tag) => !YEARS.includes(tag) && !OTHER_TAGS.includes(tag)) ?? "",
  };
}
