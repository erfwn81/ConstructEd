/**
 * The smallest number of people that is ever shown. Below it the app says
 * nothing at all: no count, no author and no lit seats.
 */
export const SMALLEST_SHOWN_COUNT = 3;

export function shownCount(count: number): number | null {
  return count >= SMALLEST_SHOWN_COUNT ? count : null;
}

/** A tap lasts this long unless the student clears it first. */
export const TAP_LASTS_MS = 24 * 60 * 60 * 1000;

export function tapIsActive(tappedAt: number, now: number): boolean {
  return now - tappedAt < TAP_LASTS_MS;
}
