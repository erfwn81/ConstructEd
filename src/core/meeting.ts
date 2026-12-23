/** Picks a time and place for a group to meet. Everything is wall-clock time where the class is. */
import { DAYS, splitFreeTime, type DayPart, type FreeTime } from "./free-times.ts";

export interface MeetingOption {
  freeTime: FreeTime;
  /** 2026-12-29 */
  date: string;
  /** 18:00 */
  time: string;
  place: string;
}

export interface WallClock {
  /** 2026-12-28 */
  date: string;
  /** Minutes since midnight. */
  minutes: number;
}

export const DEFAULT_MEETING_PLACES = ["Library, first floor", "Student union, main tables"];

/** The grid says "Tuesday evening". People need an hour, so the app offers one. */
const START_TIMES: Record<DayPart, readonly [string, string]> = {
  day: ["12:30", "15:00"],
  eve: ["18:00", "19:30"],
};

/** Nobody can drop everything, so a meeting is at least this far off. */
const NOTICE_MINUTES = 120;

/**
 * The next option for a group that has already asked for another one `askedAgain`
 * times: each shared time at its usual hour, then the later hour, then the next
 * place. After the last option it starts again from the first.
 */
export function suggestMeeting(input: {
  sharedTimes: readonly FreeTime[];
  places: readonly string[];
  now: WallClock;
  askedAgain?: number;
}): MeetingOption | null {
  const places = input.places.length > 0 ? input.places : DEFAULT_MEETING_PLACES;
  const starts = ([0, 1] as const).flatMap((choice) =>
    input.sharedTimes
      .map((freeTime) => {
        const time = START_TIMES[splitFreeTime(freeTime).part][choice];
        return { freeTime, time, date: nextDate(freeTime, time, input.now) };
      })
      .sort((a, b) => (`${a.date} ${a.time}` < `${b.date} ${b.time}` ? -1 : 1)),
  );
  if (starts.length === 0) return null;
  const options = places.flatMap((place) => starts.map((start) => ({ ...start, place })));
  return options[(input.askedAgain ?? 0) % options.length] ?? null;
}

function nextDate(freeTime: FreeTime, time: string, now: WallClock): string {
  const today = Date.parse(`${now.date}T00:00:00Z`);
  const weekday = DAYS.indexOf(splitFreeTime(freeTime).day) + 1;
  let days = (weekday - new Date(today).getUTCDay() + 7) % 7;
  if (days === 0 && toMinutes(time) < now.minutes + NOTICE_MINUTES) days = 7;
  return new Date(today + days * 86_400_000).toISOString().slice(0, 10);
}

function toMinutes(time: string): number {
  const [hours = 0, minutes = 0] = time.split(":").map(Number);
  return hours * 60 + minutes;
}

/** The date and time on the wall in a time zone, or on this device. */
export function wallClock(at: number, timeZone?: string): WallClock {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(at);
  const get = (type: Intl.DateTimeFormatPartTypes) => parts.find((part) => part.type === type)?.value ?? "0";
  return {
    date: `${get("year")}-${get("month")}-${get("day")}`,
    minutes: Number(get("hour")) * 60 + Number(get("minute")),
  };
}

/** A question is over as soon as its time has passed, a meeting that was set two hours later. */
export function meetingIsOver(option: MeetingOption, isSet: boolean, now: WallClock): boolean {
  const startsAt = Date.parse(`${option.date}T${option.time}:00Z`);
  const clock = Date.parse(`${now.date}T00:00:00Z`) + now.minutes * 60_000;
  return startsAt + (isSet ? 2 * 60 * 60_000 : 0) < clock;
}

/** "Tuesday, December 29 at 6:00 pm" */
export function meetingTimeText(option: Pick<MeetingOption, "date" | "time">): string {
  const day = new Intl.DateTimeFormat("en-US", {
    timeZone: "UTC",
    weekday: "long",
    month: "long",
    day: "numeric",
  }).format(Date.parse(`${option.date}T00:00:00Z`));
  const [hours = 0, minutes = 0] = option.time.split(":").map(Number);
  const hour = hours % 12 === 0 ? 12 : hours % 12;
  return `${day} at ${hour}:${String(minutes).padStart(2, "0")} ${hours < 12 ? "am" : "pm"}`;
}
