import type { Identity } from "@/data/types.ts";

/** The small seat beside a name: light blue for nicknames, deep blue for real names. */
export function SeatMark({ kind }: { kind: Identity["kind"] }) {
  return (
    <span
      aria-hidden="true"
      className={`seat-shape inline-block h-[15px] w-4 shrink-0 ${kind === "nickname" ? "bg-light" : "bg-deep"}`}
    />
  );
}

/** Teachers always carry it, so nobody takes one for a classmate. */
export function TeacherLabel() {
  return <span className="rounded-full bg-deep px-2 py-0.5 text-[13px] leading-tight font-bold text-white">Teacher</span>;
}

/** Two seats side by side. The app's own mark. */
export function Wordmark() {
  return (
    <span className="inline-flex items-center gap-2 text-xl font-extrabold tracking-tight">
      <span aria-hidden="true" className="flex gap-1">
        <span className="seat-shape h-[18px] w-5 bg-white" />
        <span className="seat-shape h-[18px] w-5 bg-light" />
      </span>
      Rowmate
    </span>
  );
}
