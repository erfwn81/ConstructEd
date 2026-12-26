"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { Fragment, use, useEffect, useState, type ReactNode } from "react";
import { browser } from "react-dom";
import { ClassDataProvider } from "@/data/class-data-context.tsx";
import { DemoClassData } from "@/data/demo/demo-class-data.ts";
import type { ClassLinks } from "@/data/types.ts";
import { SeatsIcon, TopBar } from "../class/top-bar.tsx";

const LINKS: ClassLinks = {
  class: "/demo",
  // A plain page with the id after "?", so opening a group needs no server.
  group: (groupId) => `/demo/group?id=${encodeURIComponent(groupId)}`,
  privately: (which) =>
    "/demo/private" +
    (!which ? "" : "chat" in which ? `?chat=${encodeURIComponent(which.chat)}` : `?to=${encodeURIComponent(which.person)}`),
  settings: "/demo/settings",
};

/** Runs the simulated class in this tab and keeps its label on every demo screen. */
export function DemoFrame({ children }: { children: ReactNode }) {
  // The class is random and lives in the tab, so there is nothing to render on a server.
  use(browser("The demo class exists only in this tab."));
  const [data] = useState(() => new DemoClassData(tabStorage()));
  const [round, setRound] = useState(0);
  const router = useRouter();

  // Every screen is fetched up front. After that the demo needs no connection.
  useEffect(() => {
    for (const link of [LINKS.class, LINKS.group(""), LINKS.privately(), LINKS.settings]) router.prefetch(link);
  }, [router]);

  return (
    <div className="flex h-dvh flex-col">
      <DemoBar>
        <div className="flex shrink-0 items-center">
          <Link href={LINKS.settings} className="flex min-h-11 items-center rounded-full px-2.5 font-bold text-deep hover:underline">
            Settings
          </Link>
          <button
            type="button"
            onClick={() => {
              data.startOver();
              setRound(round + 1);
              router.push(LINKS.class);
            }}
            className="min-h-11 rounded-full px-2.5 font-bold text-deep hover:underline"
          >
            Start over
          </button>
        </div>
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
    <TopBar>
      <div className="flex min-w-0 items-center">
        <Link href="/" aria-label="Rowmate home" className="grid size-11 shrink-0 place-items-center rounded-full">
          <SeatsIcon />
        </Link>
        <p className="leading-tight font-bold">Demo with simulated classmates</p>
      </div>
      {children}
    </TopBar>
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
