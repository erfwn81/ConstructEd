"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ClassDataProvider, useClassData, useClassLinks, useClassSnapshot } from "@/data/class-data-context.tsx";
import { LiveClassData } from "@/data/live/live-class-data.ts";
import { useSession } from "@/data/live/session.ts";
import { Refusal, supabase, wordsFor } from "@/data/live/supabase.ts";
import { useLoad } from "@/data/use-load.ts";
import type { ClassLinks, Identity } from "@/data/types.ts";
import { useAction } from "@/data/use-action.ts";
import { SignInForm } from "../account/sign-in.tsx";
import { Button, ButtonLink } from "../ui/button.tsx";
import { Problem, Sheet } from "../ui/sheet.tsx";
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
  // Coming back to a class shows what was there, not a loading screen.
  const opened = useRef<Promise<LiveClassData>>(undefined);
  const open = useCallback(() => {
    opened.current ??= LiveClassData.open(supabase(), classId, userId).catch((error: unknown) => {
      opened.current = undefined;
      throw error;
    });
    return opened.current;
  }, [classId, userId]);
  const { result: data, error, reload } = useLoad(open);
  /** The class that this person was taken out of while it was open. */
  const [gone, setGone] = useState<LiveClassData>();
  const links = useMemo<ClassLinks>(() => {
    const query = `?id=${encodeURIComponent(classId)}`;
    return {
      class: `/class${query}`,
      group: (groupId) => `/class/group${query}&group=${encodeURIComponent(groupId)}`,
      privately: (which) =>
        `/class/private${query}` +
        (!which ? "" : "chat" in which ? `&chat=${encodeURIComponent(which.chat)}` : `&to=${encodeURIComponent(which.person)}`),
      settings: `/class/settings${query}`,
    };
  }, [classId]);

  useEffect(
    () =>
      data?.connect(() => {
        opened.current = undefined;
        setGone(data);
      }),
    [data],
  );

  if (data && data === gone) {
    return (
      <NoClass title="You're not in this class any more">
        Whoever made the class took you out of it. They can send you a new invitation.
      </NoClass>
    );
  }
  if (!data && error instanceof Refusal) {
    return (
      <NoClass title="This class isn't here">
        You may have joined with another school email. If not, open the link that a classmate shared.
      </NoClass>
    );
  }
  if (!data && error) {
    return (
      <NoClass title="The class didn't open" onRetry={reload}>
        {wordsFor(error)}
      </NoClass>
    );
  }
  if (!data) return <ClassLoading />;
  return (
    <ClassDataProvider data={data} links={links}>
      <div className="flex h-dvh flex-col">
        <ClassBar />
        {children}
      </div>
    </ClassDataProvider>
  );
}

function NoClass({ title, onRetry, children }: { title: string; onRetry?: () => void; children: ReactNode }) {
  return (
    <main className="surface-deep flex min-h-dvh flex-col items-center justify-center gap-4 px-6 text-center">
      <h1 className="text-3xl font-extrabold">{title}</h1>
      <p role="alert" className="max-w-sm">
        {children}
      </p>
      <div className="flex flex-wrap justify-center gap-3">
        {onRetry && (
          <Button look="white" onClick={onRetry}>
            Try again
          </Button>
        )}
        <ButtonLink look={onRetry ? "outlineOnDeep" : "white"} href="/classes">
          Your classes
        </ButtonLink>
      </div>
    </main>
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
          <Link href={settings} className="flex min-h-11 items-center rounded-full px-3 font-bold text-deep hover:underline">
            {reportsToReview ? (
              <span className="rounded-full bg-deep px-3 py-1 text-white">
                {reportsToReview === 1 ? "1 report" : `${reportsToReview} reports`}
              </span>
            ) : (
              "Settings"
            )}
          </Link>
        </div>
      </TopBar>
      <HelpRequest />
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

/** The owner asked this student to help look after the class. It stays until they answer. */
function HelpRequest() {
  const { helping } = useClassSnapshot();
  const [asking, setAsking] = useState<Identity | null>(null);
  const request = helping.find(({ accepted }) => !accepted);
  return (
    <>
      <div role="status">
        {request && (
          <p className="surface-white flex items-center justify-between gap-3 px-3 py-1.5 text-[15px] leading-snug font-bold sm:px-5 lg:px-9">
            Can you help look after this class?
            <Button look="deep" className="shrink-0" aria-haspopup="dialog" onClick={() => setAsking(request)}>
              Answer
            </Button>
          </p>
        )}
      </div>
      {asking && <HelpSheet as={asking} onClose={() => setAsking(null)} />}
    </>
  );
}

function HelpSheet({ as, onClose }: { as: Identity; onClose: () => void }) {
  const { answerHelpRequest } = useClassData();
  const { busy, problem, run } = useAction();
  const answer = async (accept: boolean) => {
    if (await run(() => answerHelpRequest!(as.id, accept))) onClose();
  };
  return (
    <Sheet title="Help look after this class?" onClose={onClose}>
      <p className="mb-3">
        Whoever made the class asks you, as <strong>{as.name}</strong>. You&apos;d see reported messages, and you could
        remove messages, mute people and pause the chat for an exam.
      </p>
      <p className="mb-5">
        It doesn&apos;t show you who is behind a nickname. What you do is written down under this name, for the owner and
        the other helpers. You can stop any time.
      </p>
      <Problem>{problem}</Problem>
      <div className="flex flex-wrap gap-2">
        <Button look="deep" className="min-h-12 flex-1" disabled={busy} onClick={() => answer(true)}>
          Yes, I&apos;ll help
        </Button>
        <Button look="outline" className="min-h-12 flex-1" disabled={busy} onClick={() => answer(false)}>
          No, thanks
        </Button>
      </div>
    </Sheet>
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
