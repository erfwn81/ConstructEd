"use client";

import type { ReactNode } from "react";
import type { Identity, Outcome } from "@/data/types.ts";
import { useAction } from "@/data/use-action.ts";
import { Button } from "../ui/button.tsx";
import { useKeepFocus } from "../ui/keep-focus.ts";
import { SeatMark } from "../ui/seat-mark.tsx";
import { Problem } from "../ui/sheet.tsx";

/** One thing that can be set, under its own heading. */
export function Part({ title, id, children }: { title: string; id?: string; children: ReactNode }) {
  return (
    <section {...useKeepFocus<HTMLElement>()} id={id} aria-label={title} className="scroll-mt-6 focus:outline-none">
      <h2 className="mb-2 text-2xl leading-tight font-extrabold">{title}</h2>
      {children}
    </section>
  );
}

/** Something that is either on or off: what it means right now, and a button for the other way. */
export function Switch({
  title,
  isOn,
  whenOn,
  whenOff,
  what,
  onSet,
}: {
  title: string;
  isOn: boolean;
  whenOn: string;
  whenOff: string;
  /** Goes between "Turn" and "on" or "off". */
  what: string;
  onSet: (isOn: boolean) => Promise<Outcome>;
}) {
  const { busy, problem, run } = useAction();
  return (
    <Part title={title}>
      <p role="status" className="mb-3">
        {isOn ? whenOn : whenOff}
      </p>
      <Problem>{problem}</Problem>
      <Button look={isOn ? "outline" : "deep"} disabled={busy} onClick={() => run(() => onSet(!isOn))}>
        Turn {what} {isOn ? "off" : "on"}
      </Button>
    </Part>
  );
}

/** Names with the same button behind each. */
export function People({
  people,
  undo,
  onUndo,
}: {
  people: readonly (Identity & { note?: string })[];
  undo: string;
  onUndo: (id: string) => Promise<Outcome>;
}) {
  const { busy, problem, run } = useAction();
  return (
    <>
      <Problem>{problem}</Problem>
      <ul className="divide-y-2 divide-pale">
        {people.map(({ id, name, kind, note }) => (
          <li key={id} className="flex items-center gap-2 py-2">
            <SeatMark kind={kind} />
            <span className="flex-1 leading-snug wrap-anywhere">
              <span className="block font-bold">{name}</span>
              {note && <span className="text-[15px]">{note}</span>}
            </span>
            <Button look="outline" disabled={busy} aria-label={`${undo} ${name}`} onClick={() => run(() => onUndo(id))}>
              {undo}
            </Button>
          </li>
        ))}
      </ul>
    </>
  );
}
