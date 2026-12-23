import type { ReactNode } from "react";

/** The pale strip above a class: the way out on the left, everything else on the right. */
export function TopBar({ children }: { children: ReactNode }) {
  return (
    <header className="surface-pale flex min-h-11 shrink-0 items-center justify-between gap-2 px-1 text-[15px] leading-tight sm:px-3 lg:px-7">
      {children}
    </header>
  );
}

export function SeatsIcon() {
  return (
    <span aria-hidden="true" className="flex gap-0.5">
      <span className="seat-shape h-3.5 w-4 bg-deep" />
      <span className="seat-shape h-3.5 w-4 bg-seat" />
    </span>
  );
}
