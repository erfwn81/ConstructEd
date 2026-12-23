"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useMemo, type ReactNode } from "react";
import { ClassDataProvider, useClassLinks, useClassSnapshot } from "@/data/class-data-context.tsx";
import { LiveClassData } from "@/data/live/live-class-data.ts";
import { useSession } from "@/data/live/session.ts";
import { Refusal, supabase, wordsFor } from "@/data/live/supabase.ts";
import { useLoad } from "@/data/live/use-load.ts";
import type { ClassLinks } from "@/data/types.ts";
import { SignInForm } from "../account/sign-in.tsx";
import { Button, ButtonLink } from "../ui/button.tsx";
import { SheetPage } from "../ui/sheet-page.tsx";
import { ShareButton } from "./share-link.tsx";
import { SeatsIcon, TopBar } from "./top-bar.tsx";

/** Opens a real class and keeps it up to date while any of its screens is showing. */
export function ClassFrame({ children }: { children: ReactNode }) {
  const classId = useSearchParams().get("id") ?? "";
  const session = useSession();
  if (session === undefined) return <ClassLoading />;
  if (session === null) {
    return (
      <SheetPage width="max-w-xl" title="Sign in to open your class">
        <SignInForm link={null} />
      </SheetPage>
    );
  }
  return (
    <OpenClass key={`${classId} ${session.userId}`} classId={classId} userId={session.userId}>
      {children}
    </OpenClass>
  );
}

function OpenClass({ classId, userId, children }: { classId: string; userId: string; children: ReactNode }) {
  const open = useMemo(() => {
    // Coming back to a class shows what was there, not a loading screen.
    let opened: Promise<LiveClassData> | null = null;
    return () => {
      opened ??= LiveClassData.open(supabase(), classId, userId).catch((error: unknown) => {
        opened = null;
        throw error;
      });
      return opened;
    };
  }, [classId, userId]);
  const { result: data, error, reload } = useLoad(open);
  const links = useMemo<ClassLinks>(() => {
    const query = `?id=${encodeURIComponent(classId)}`;
    return {
      class: `/class${query}`,
      group: (groupId) => `/class/group${query}&group=${encodeURIComponent(groupId)}`,
      settings: `/class/settings${query}`,
    };
  }, [classId]);

  useEffect(() => data?.connect(), [data]);

  if (!data) {
    if (!error) return <ClassLoading />;
    const isGone = error instanceof Refusal;
    return (
      <main className="surface-deep flex min-h-dvh flex-col items-center justify-center gap-4 px-6 text-center">
        <h1 className="text-3xl font-extrabold">{isGone ? "This class isn't here" : "The class didn't open"}</h1>
        <p role="alert" className="max-w-sm">
          {isGone
            ? "You may have joined with another school email. If not, open the link that a classmate shared."
            : wordsFor(error)}
        </p>
        <div className="flex flex-wrap justify-center gap-3">
          {!isGone && (
            <Button look="white" onClick={reload}>
              Try again
            </Button>
          )}
          <ButtonLink look={isGone ? "white" : "outlineOnDeep"} href="/classes">
            Your classes
          </ButtonLink>
        </div>
      </main>
    );
  }
  return (
    <ClassDataProvider data={data} links={links}>
      <div className="flex h-dvh flex-col">
        <ClassBar />
        {children}
      </div>
    </ClassDataProvider>
  );
}

function ClassBar() {
  const { isOnline, reportsToReview } = useClassSnapshot();
  const { settings } = useClassLinks();
  return (
    <>
      <TopBar>
        <Link href="/classes" className="flex min-h-11 items-center gap-2 rounded-full px-2 font-bold hover:underline">
          <SeatsIcon />
          Your classes
        </Link>
        <div className="flex items-center">
          <ShareButton look="pale" className="px-3">
            Share link
          </ShareButton>
          {settings && (
            <Link href={settings} className="flex min-h-11 items-center rounded-full px-3 font-bold text-deep hover:underline">
              {reportsToReview ? (
                <span className="rounded-full bg-deep px-3 py-1 text-white">
                  {reportsToReview === 1 ? "1 report" : `${reportsToReview} reports`}
                </span>
              ) : (
                "Settings"
              )}
            </Link>
          )}
        </div>
      </TopBar>
      <div role="status">
        {!isOnline && (
          <p className="surface-white px-4 py-1.5 text-center text-[15px] font-bold">
            Can&apos;t reach the class. This may be out of date. It catches up by itself.
          </p>
        )}
      </div>
    </>
  );
}

export function ClassLoading() {
  return (
    <div className="flex h-dvh flex-col">
      <TopBar>
        <Link href="/classes" className="flex min-h-11 items-center gap-2 rounded-full px-2 font-bold hover:underline">
          <SeatsIcon />
          Your classes
        </Link>
      </TopBar>
      <main className="surface-deep flex flex-1 items-center justify-center px-6 text-center">
        <p role="status" className="text-lg font-bold">
          Opening your class
        </p>
      </main>
    </div>
  );
}
