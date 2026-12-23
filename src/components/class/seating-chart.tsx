import { chooseLitSeats, chooseMySeat, planSeats, SEAT_HEIGHT, SEAT_WIDTH, seatsDrawn } from "@/core/seats.ts";

const W = SEAT_WIDTH;
const H = SEAT_HEIGHT;
/** The seat outline as one path: a soft top (radius 9) and a squarer base (radius 4). */
const SEAT_PATH =
  `M${-W / 2} ${-H / 2 + 9}a9 9 0 0 1 9 -9h${W - 18}a9 9 0 0 1 9 9v${H - 13}` +
  `a4 4 0 0 1 -4 4h${-(W - 8)}a4 4 0 0 1 -4 -4z`;

/**
 * The lecture hall. It only knows how many people there are and how many are
 * lost, so no seat can stand for a particular classmate.
 */
export function SeatingChart({
  people,
  lost,
  lostOn,
  imLost,
  seed,
  className = "",
}: {
  people: number;
  /** Null when fewer than three are lost: every seat stays dark. */
  lost: number | null;
  lostOn: string | null;
  imLost: boolean;
  seed: string;
  className?: string;
}) {
  const plan = planSeats(people);
  const mySeat = chooseMySeat(people, seed);
  const lit = chooseLitSeats({ people, lost, includesMe: imLost, mySeat, seed: `${seed} ${lostOn}` });
  const imLit = imLost && lit.size > 0;
  const drawn = seatsDrawn(people);

  return (
    <svg
      viewBox={`0 0 ${plan.width} ${plan.height}`}
      role="img"
      aria-label={
        (drawn < people ? `Seating chart showing ${drawn} of ${people} seats. ` : `Seating chart with ${people} seats. `) +
        (lost !== null && lostOn !== null ? `${lost} are lit because people are lost on ${lostOn}. ` : "None are lit. ") +
        "The white seat is yours. Which seats light up is random."
      }
      className={className}
    >
      {plan.seats.map((seat, i) => (
        <path
          key={i}
          d={SEAT_PATH}
          transform={`translate(${seat.x} ${seat.y}) rotate(${seat.turn})`}
          className={i === mySeat ? "fill-white" : lit.has(i) ? "fill-amber" : "fill-seat"}
          {...(i === mySeat && imLit ? { stroke: "var(--color-amber)", strokeWidth: 4, paintOrder: "stroke" } : {})}
        />
      ))}
    </svg>
  );
}
