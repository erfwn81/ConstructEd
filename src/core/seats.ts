/**
 * The seating chart. Seats are only a picture of how many people there are. No
 * seat stands for any particular classmate, and the lit ones are random.
 */
import { SMALLEST_SHOWN_COUNT } from "./counts.ts";
import { createRandom, randomInt, shuffle } from "./random.ts";

/** Above this, the chart shows a sample and the words give the real count. */
export const MOST_SEATS_DRAWN = 160;

/** Distance between neighbouring seats, and the size of one seat, in drawing units. */
export const SEAT_PITCH = 30;
export const SEAT_WIDTH = 23;
export const SEAT_HEIGHT = 21;
const ROW_GAP = 29;
/** Keeps the seats of a very small class from growing huge. */
const FEWEST_COLUMNS = 10;

export interface SeatSpot {
  x: number;
  y: number;
  /** Degrees, so that seats at the ends face the front. */
  turn: number;
}

export interface SeatingPlan {
  seats: SeatSpot[];
  width: number;
  height: number;
}

export function seatsDrawn(people: number): number {
  return Math.min(Math.max(people, 1), MOST_SEATS_DRAWN);
}

/** How many seats go in each row, front to back. Every row is at least as wide as the one before. */
export function rowSizes(seats: number): number[] {
  const rows = Math.max(1, Math.round(Math.sqrt(seats / 1.9)));
  const average = seats / rows;
  const sizes = Array.from({ length: rows }, (_, row) =>
    Math.floor(average * (rows === 1 ? 1 : 0.65 + (0.7 * row) / (rows - 1))),
  );
  let left = seats - sizes.reduce((sum, size) => sum + size, 0);
  for (let row = rows - 1; left > 0; row = row === 0 ? rows - 1 : row - 1) {
    sizes[row]! += 1;
    left -= 1;
  }
  return sizes;
}

export function planSeats(people: number): SeatingPlan {
  const rows = rowSizes(seatsDrawn(people));
  const columns = Math.max(...rows, FEWEST_COLUMNS);
  const width = columns * SEAT_PITCH;
  const half = width / 2;
  // The ends of each row curl toward the front, like rows around a stage.
  const depth = width * 0.075;
  const seats = rows.flatMap((size, row) =>
    Array.from({ length: size }, (_, column): SeatSpot => {
      const x = (column - (size - 1) / 2) * SEAT_PITCH;
      const curve = (x / half) ** 2;
      return {
        x: round(half + x),
        y: round(SEAT_HEIGHT / 2 + 2 + row * ROW_GAP + depth * (1 - curve)),
        turn: round((Math.atan((-2 * depth * x) / half ** 2) * 180) / Math.PI),
      };
    }),
  );
  return {
    seats,
    width,
    height: round(SEAT_HEIGHT + 4 + (rows.length - 1) * ROW_GAP + depth),
  };
}

/** Where the student's own white seat goes. */
export function chooseMySeat(people: number, seed: string | number): number {
  return randomInt(createRandom(`my seat ${seed}`), 0, seatsDrawn(people) - 1);
}

/**
 * Which seats to light for a topic. The order is random but fixed for a seed, so
 * when one more person is lost, one more seat lights up and the rest stay lit.
 * When the count includes the student, their own seat stands for them and one
 * seat fewer is lit.
 */
export function chooseLitSeats(input: {
  people: number;
  lost: number | null;
  includesMe: boolean;
  mySeat: number;
  seed: string | number;
}): Set<number> {
  const { people, lost, includesMe, mySeat, seed } = input;
  if (lost === null || lost < SMALLEST_SHOWN_COUNT) return new Set();
  const drawn = seatsDrawn(people);
  const toLight =
    drawn < people ? Math.max(SMALLEST_SHOWN_COUNT, Math.round((lost * drawn) / people)) : lost;
  const order = shuffle(
    createRandom(`lit seats ${seed}`),
    Array.from({ length: drawn }, (_, seat) => seat).filter((seat) => seat !== mySeat),
  );
  return new Set(order.slice(0, toLight - (includesMe ? 1 : 0)));
}

function round(value: number): number {
  return Math.round(value * 100) / 100;
}
