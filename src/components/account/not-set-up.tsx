import type { ReactNode } from "react";
import { HAS_REAL_CLASSES } from "@/data/live/setup.ts";
import { ButtonLink } from "../ui/button.tsx";
import { SheetPage } from "../ui/sheet-page.tsx";

/** Everything behind this needs a Supabase project. Without one it says so and offers the demo. */
export function NeedsRealClasses({ children }: { children: ReactNode }) {
  if (HAS_REAL_CLASSES) return children;
  return (
    <SheetPage width="max-w-xl" title="Real classes aren't set up here">
      <p className="mb-6 text-lg leading-snug">
        This copy of Rowmate isn&apos;t connected to a Supabase project yet, so only the demo works. If you run it, the
        README says how to connect one.
      </p>
      <ButtonLink href="/demo" look="deep">
        Try the demo class
      </ButtonLink>
    </SheetPage>
  );
}
