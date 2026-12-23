"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { Fragment, use, useEffect, useState, type ReactNode } from "react";
import { browser } from "react-dom";
import { ClassDataProvider } from "@/data/class-data-context.tsx";
import { DemoClassData } from "@/data/demo/demo-class-data.ts";
import type { ClassLinks } from "@/data/types.ts";

const LINKS: ClassLinks = {
  class: "/demo",
  // A plain page with the id after "?", so opening a group needs no server.
  group: (groupId) => `/demo/group?id=${encodeURIComponent(groupId)}`,
};

/** Runs the simulated class in this tab and keeps its label on every demo screen. */
export function DemoFrame({ children }: { children: ReactNode }) {
  // The class is random and lives in the tab, so there is nothing to render on a server.
  use(browser("The demo class exists only in this tab."));
  const [data] = useState(() => new DemoClassData(tabStorage()));
  const [round, setRound] = useState(0);
  const router = useRouter();

  // Both screens are fetched up front. After that the demo needs no connection.
  useEffect(() => {
    router.prefetch(LINKS.class);
    router.prefetch(LINKS.group(""));
  }, [router]);

  return (
    <div className="flex h-dvh flex-col">
      <DemoBar>
        <button
          type="button"
          onClick={() => {
            data.startOver();
            setRound(round + 1);
            router.push(LINKS.class);
          }}
          className="min-h-11 shrink-0 rounded-full px-3 font-bold text-deep underline underline-offset-4 hover:no-underline"
        >
          Start over
        </button>
      </DemoBar>
      <ClassDataProvider data={data} links={LINKS}>
        {/* A new key clears half-typed messages and open sheets too. */}
        <Fragment key={round}>{children}</Fragment>
      </ClassDataProvider>
    </div>
  );
}

export function DemoLoading() {
  return (
    <div className="flex h-dvh flex-col">
      <DemoBar />
      <main className="surface-deep flex flex-1 items-center justify-center px-6 text-center">
        <p role="status" className="text-lg font-bold">
          Opening the demo class
        </p>
        <noscript>
          <p className="mt-2">The demo runs in your browser and needs JavaScript. Turn it on and reload.</p>
        </noscript>
      </main>
    </div>
  );
}

function DemoBar({ children }: { children?: ReactNode }) {
  return (
    <header className="surface-pale flex min-h-11 shrink-0 items-center justify-between gap-2 pr-1 pl-1 text-[15px] sm:px-3 lg:px-7">
      <div className="flex min-w-0 items-center">
        <Link href="/" aria-label="Rowmate home" className="grid size-11 shrink-0 place-items-center rounded-full">
          <span aria-hidden="true" className="flex gap-0.5">
            <span className="seat-shape h-3.5 w-4 bg-deep" />
            <span className="seat-shape h-3.5 w-4 bg-seat" />
          </span>
        </Link>
        <p className="leading-tight font-bold">Demo with simulated classmates</p>
      </div>
      {children}
    </header>
  );
}

/** Some browsers throw just for looking at storage when it is turned off. */
function tabStorage(): Storage | null {
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}
