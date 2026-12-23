import { describe, expect, it } from "vitest";
import { chooseLitSeats, chooseMySeat, MOST_SEATS_DRAWN, planSeats, rowSizes, SEAT_PITCH } from "./seats.ts";

describe("the seating chart", () => {
  it("has one seat for each person, in rows that never get narrower", () => {
    for (let people = 1; people <= MOST_SEATS_DRAWN; people++) {
      const rows = rowSizes(people);
      expect(rows.reduce((a, b) => a + b, 0)).toBe(people);
      expect([...rows].sort((a, b) => a - b)).toEqual(rows);
      expect(planSeats(people).seats).toHaveLength(people);
    }
    const rows = rowSizes(41);
    expect(new Set(rows).size, "each row is wider than the last").toBe(rows.length);
  });

  it("keeps every seat inside the drawing and off its neighbours", () => {
    for (const people of [1, 2, 15, 41, 60, 160]) {
      const plan = planSeats(people);
      for (const [i, seat] of plan.seats.entries()) {
        expect(seat.x).toBeGreaterThan(0);
        expect(seat.x).toBeLessThan(plan.width);
        expect(seat.y).toBeGreaterThan(0);
        expect(seat.y).toBeLessThan(plan.height);
        for (const other of plan.seats.slice(i + 1)) {
          expect(Math.hypot(seat.x - other.x, seat.y - other.y)).toBeGreaterThan(SEAT_PITCH * 0.8);
        }
      }
    }
  });

  it("shows a sample of a very large class", () => {
    expect(planSeats(400).seats).toHaveLength(MOST_SEATS_DRAWN);
    const lit = chooseLitSeats({ people: 400, lost: 40, includesMe: false, mySeat: 0, seed: "x" });
    expect(lit.size).toBe(16);
  });
});

describe("lit seats", () => {
  const base = { people: 41, mySeat: 7, includesMe: false, seed: "osmosis" };

  it("stay dark until three people are lost", () => {
    for (const lost of [null, 0, 1, 2]) expect(chooseLitSeats({ ...base, lost }).size).toBe(0);
    expect(chooseLitSeats({ ...base, lost: 3 }).size).toBe(3);
  });

  it("match the count, and never use the student's own seat", () => {
    for (let lost = 3; lost <= 40; lost++) {
      const lit = chooseLitSeats({ ...base, lost });
      expect(lit.size).toBe(lost);
      expect(lit.has(base.mySeat)).toBe(false);
    }
  });

  it("let the student's own seat stand for them when they are lost too", () => {
    expect(chooseLitSeats({ ...base, lost: 6, includesMe: true }).size).toBe(5);
  });

  it("stay lit as more join", () => {
    const four = chooseLitSeats({ ...base, lost: 4 });
    const five = chooseLitSeats({ ...base, lost: 5 });
    for (const seat of four) expect(five.has(seat)).toBe(true);
  });

  it("differ between topics", () => {
    const a = chooseLitSeats({ ...base, lost: 6 });
    const b = chooseLitSeats({ ...base, lost: 6, seed: "mitosis" });
    expect([...a].sort()).not.toEqual([...b].sort());
  });

  it("give the student a seat that is on the chart", () => {
    for (const people of [1, 5, 41, 400]) {
      const seat = chooseMySeat(people, "me");
      expect(seat).toBeGreaterThanOrEqual(0);
      expect(seat).toBeLessThan(planSeats(people).seats.length);
    }
  });
});
