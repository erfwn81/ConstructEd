import { describe, expect, it } from "vitest";
import { meetingIsOver, meetingTimeText, suggestMeeting, wallClock, type MeetingOption } from "./meeting.ts";

const places = ["Library, first floor", "Student union"];
// 2026-12-28 is a Monday.
const mondayMorning = { date: "2026-12-28", minutes: 9 * 60 };

describe("suggesting a meeting", () => {
  it("starts with the next time everyone is free", () => {
    const option = suggestMeeting({ sharedTimes: ["thu-day", "tue-eve"], places, now: mondayMorning });
    expect(option).toEqual({ freeTime: "tue-eve", date: "2026-12-29", time: "18:00", place: places[0] });
  });

  it("can be later the same day, but not within two hours", () => {
    const sharedTimes = ["mon-day"] as const;
    expect(suggestMeeting({ sharedTimes, places, now: mondayMorning })?.date).toBe("2026-12-28");
    const eleven = { date: "2026-12-28", minutes: 11 * 60 };
    expect(suggestMeeting({ sharedTimes, places, now: eleven })?.date).toBe("2027-01-04");
  });

  it("offers something different every time until it has offered everything", () => {
    const seen = new Set<string>();
    const ask = (askedAgain: number): MeetingOption | null =>
      suggestMeeting({ sharedTimes: ["tue-eve", "thu-day"], places, now: mondayMorning, askedAgain });
    for (let n = 0; n < 8; n++) seen.add(JSON.stringify(ask(n)));
    expect(seen.size).toBe(8);
    expect(ask(8)).toEqual(ask(0));
  });

  it("only uses shared times and listed places", () => {
    for (let askedAgain = 0; askedAgain < 20; askedAgain++) {
      const option = suggestMeeting({ sharedTimes: ["fri-eve"], places, now: mondayMorning, askedAgain });
      expect(option?.freeTime).toBe("fri-eve");
      expect(places).toContain(option?.place);
      expect(new Date(`${option?.date}T00:00:00Z`).getUTCDay()).toBe(5);
    }
  });

  it("has nothing to offer without a shared time", () => {
    expect(suggestMeeting({ sharedTimes: [], places, now: mondayMorning })).toBeNull();
  });

  it("reads the clock in the class's own time zone", () => {
    const at = Date.parse("2026-12-29T03:30:00Z");
    expect(wallClock(at, "America/Chicago")).toEqual({ date: "2026-12-28", minutes: 21 * 60 + 30 });
    expect(wallClock(at, "UTC")).toEqual({ date: "2026-12-29", minutes: 3 * 60 + 30 });
  });

  it("is over once its time has passed, or two hours later when it was set", () => {
    const option = { freeTime: "mon-day", date: "2026-12-28", time: "15:00", place: places[0]! } as const;
    const at = (hour: number, minute: number, date = "2026-12-28") => ({ date, minutes: hour * 60 + minute });
    expect(meetingIsOver(option, false, at(14, 59))).toBe(false);
    expect(meetingIsOver(option, false, at(15, 1))).toBe(true);
    expect(meetingIsOver(option, true, at(16, 59))).toBe(false);
    expect(meetingIsOver(option, true, at(17, 1))).toBe(true);
    // Another day decides before the hour does.
    expect(meetingIsOver(option, true, at(8, 0, "2026-12-29"))).toBe(true);
    expect(meetingIsOver(option, false, at(23, 0, "2026-12-27"))).toBe(false);
  });

  it("writes the time in plain words", () => {
    expect(meetingTimeText({ date: "2026-12-29", time: "18:00" })).toBe("Tuesday, December 29 at 6:00 pm");
    expect(meetingTimeText({ date: "2026-12-30", time: "12:30" })).toBe("Wednesday, December 30 at 12:30 pm");
  });
});
