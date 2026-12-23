import Link from "next/link";
import type { ReactNode } from "react";
import { Wordmark } from "./seat-mark.tsx";

/** Every page that isn't a class: the blue hall above, and a white sheet to read or fill in. */
export function SheetPage({
  title,
  intro,
  side,
  width = "max-w-3xl",
  children,
}: {
  /** Shown on the blue. A page can put its heading on the sheet instead. */
  title?: ReactNode;
  intro?: ReactNode;
  /** Opposite the wordmark. */
  side?: ReactNode;
  width?: string;
  children: ReactNode;
}) {
  return (
    <div className="surface-deep flex min-h-dvh flex-col">
      <header className={`mx-auto w-full ${width} px-5 pt-4 pb-6 sm:px-8 lg:pt-7`}>
        <div className="flex items-center justify-between gap-4">
          <Link href="/" aria-label="Rowmate home" className="inline-flex min-h-11 items-center rounded-full">
            <Wordmark />
          </Link>
          {side}
        </div>
        {title && <h1 className="mt-5 text-4xl leading-[1.08] font-extrabold tracking-tight lg:mt-9 lg:text-5xl">{title}</h1>}
        {intro && <div className="mt-2 text-lg leading-snug text-pale">{intro}</div>}
      </header>
      <main className="surface-white flex-1 rounded-t-sheet">
        <div className={`mx-auto ${width} px-5 pt-8 pb-14 sm:px-8 lg:pt-10`}>{children}</div>
      </main>
    </div>
  );
}
