export const DAYS = ["mon", "tue", "wed", "thu", "fri"] as const;
export const DAY_PARTS = ["day", "eve"] as const;

export type Day = (typeof DAYS)[number];
export type DayPart = (typeof DAY_PARTS)[number];
export type FreeTime = `${Day}-${DayPart}`;

/** The whole grid: Monday to Friday, daytime then evening. */
export const FREE_TIMES: readonly FreeTime[] = DAYS.flatMap((day) =>
  DAY_PARTS.map((part): FreeTime => `${day}-${part}`),
);

export const DAY_NAMES: Record<Day, string> = {
  mon: "Monday",
  tue: "Tuesday",
  wed: "Wednesday",
  thu: "Thursday",
  fri: "Friday",
};

export const DAY_PART_NAMES: Record<DayPart, string> = {
  day: "daytime",
  eve: "evening",
};

export function splitFreeTime(time: FreeTime): { day: Day; part: DayPart } {
  const [day, part] = time.split("-") as [Day, DayPart];
  return { day, part };
}

/** "Tuesday evening" */
export function freeTimeName(time: FreeTime): string {
  const { day, part } = splitFreeTime(time);
  return `${DAY_NAMES[day]} ${DAY_PART_NAMES[part]}`;
}

/** The times that everyone in the list has, in grid order. */
export function sharedFreeTimes(lists: readonly (readonly FreeTime[])[]): FreeTime[] {
  if (lists.length === 0) return [];
  return FREE_TIMES.filter((time) => lists.every((list) => list.includes(time)));
}

/** "Tuesday evening", "Monday daytime and Tuesday evening", "A, B and C" */
export function listFreeTimes(times: readonly FreeTime[]): string {
  return joinWords(times.map(freeTimeName));
}

export function joinWords(words: readonly string[]): string {
  if (words.length <= 1) return words[0] ?? "";
  return `${words.slice(0, -1).join(", ")} and ${words[words.length - 1]}`;
}
