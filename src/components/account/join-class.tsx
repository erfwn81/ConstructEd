"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, type ReactNode } from "react";
import { signOut, useSession, type Session } from "@/data/live/session.ts";
import { ask, outcomeOf, supabase, wordsFor } from "@/data/live/supabase.ts";
import { useLoad } from "@/data/live/use-load.ts";
import { useAction } from "@/data/use-action.ts";
import { Button, ButtonLink } from "../ui/button.tsx";
import { Problem } from "../ui/sheet.tsx";
import { SheetPage } from "../ui/sheet-page.tsx";
import { NamePicker, useNameChoice } from "./name-picker.tsx";
import { SignInForm, Working } from "./sign-in.tsx";

interface ClassAtTheDoor {
  name: string;
  room: string | null;
  meets: string | null;
  endings: string[];
  /** Set when this student already has a seat. */
  joinedId: string | null;
}

export function JoinClass() {
  const link = useSearchParams().get("class") ?? "";
  const session = useSession();
  if (session === undefined) return <JoinLoading />;
  // Someone who just signed in may already have a seat, so look again.
  return <Door key={`${link} ${session?.userId}`} link={link} session={session} />;
}

export function JoinLoading() {
  return (
    <JoinPage>
      <Working>Looking up the class</Working>
    </JoinPage>
  );
}

function JoinPage({ course, children }: { course?: ClassAtTheDoor; children: ReactNode }) {
  return (
    <SheetPage
      width="max-w-xl"
      title={course ? course.name : "Join a class"}
      intro={
        course && (
          <>
            {course.room && <p>{course.room}</p>}
            {course.meets && <p>{course.meets}</p>}
            <SeatsWithOneFree />
          </>
        )
      }
    >
      {children}
    </SheetPage>
  );
}

function SeatsWithOneFree() {
  return (
    <div aria-hidden="true" className="mt-5 flex gap-2">
      {[0, 1, 2, 3, 4, 5].map((seat) => (
        <span key={seat} className={`seat-shape h-9 w-10 ${seat === 2 ? "bg-white" : "bg-seat"}`} />
      ))}
    </div>
  );
}

function Door({ link, session }: { link: string; session: Session | null }) {
  const router = useRouter();
  const lookUp = useCallback(async () => {
    const [course, addressProblem] = await Promise.all([
      ask<ClassAtTheDoor | null>(supabase(), "look_up_class", { p_link: link }),
      session && ask<string | null>(supabase(), "check_address", { p_email: session.email, p_link: link }),
    ]);
    return { course, addressProblem };
  }, [link, session]);
  const { result, error, reload } = useLoad(lookUp);
  const course = result?.course;
  const joinedId = course?.joinedId;

  useEffect(() => {
    if (joinedId) router.replace(`/class?id=${joinedId}`);
  }, [joinedId, router]);

  if (!result) {
    if (!error) return <JoinLoading />;
    return (
      <JoinPage>
        <Problem>{wordsFor(error)}</Problem>
        <Button look="deep" onClick={reload}>
          Try again
        </Button>
      </JoinPage>
    );
  }
  if (!course) {
    return (
      <JoinPage>
        <h2 className="text-2xl leading-tight font-extrabold">This link doesn&apos;t work any more</h2>
        <p className="mt-1.5 mb-6">Ask a classmate for the new one, or check that you copied all of it.</p>
        <ButtonLink href="/" look="deep">
          Go to the home page
        </ButtonLink>
      </JoinPage>
    );
  }
  return (
    <JoinPage course={course}>
      {joinedId ? (
        <Working>You already have a seat. Opening the class</Working>
      ) : !session ? (
        <SignInForm link={link} hint={`This class is for ${course.endings.join(" or ")} addresses.`} />
      ) : result.addressProblem ? (
        <>
          <h2 className="text-2xl leading-tight font-extrabold">That email can&apos;t join</h2>
          <p className="mt-1.5 mb-6">{result.addressProblem}</p>
          <Button look="deep" onClick={signOut}>
            Use another email
          </Button>
        </>
      ) : (
        <TakeASeat link={link} />
      )}
    </JoinPage>
  );
}

function TakeASeat({ link }: { link: string }) {
  const router = useRouter();
  const names = useNameChoice(link);
  const { busy, problem, run } = useAction();
  const join = async () => {
    const id = await ask<string>(supabase(), "join_class", { p_link: link, ...names.asArguments() });
    router.replace(`/class?id=${id}`);
  };
  return (
    <form
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        if (!busy) void run(() => outcomeOf(join()));
      }}
    >
      <NamePicker names={names} />
      <div className="mt-6">
        <Problem>{problem}</Problem>
        <Button type="submit" look="deep" className="min-h-13 w-full text-lg" disabled={busy}>
          {busy ? "Taking your seat" : "Join the class"}
        </Button>
      </div>
    </form>
  );
}
