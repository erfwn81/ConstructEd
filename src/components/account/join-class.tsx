"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { LONGEST_NAME } from "@/core/message-rules.ts";
import { signOut, useSession, type Session } from "@/data/live/session.ts";
import { ask, outcomeOf, supabase, wordsFor } from "@/data/live/supabase.ts";
import { useLoad } from "@/data/use-load.ts";
import { useAction } from "@/data/use-action.ts";
import { Button, ButtonLink } from "../ui/button.tsx";
import { Problem } from "../ui/sheet.tsx";
import { SheetPage } from "../ui/sheet-page.tsx";
import { TextField } from "../ui/text-field.tsx";
import { NamePicker, useNameChoice } from "./name-picker.tsx";
import { SignInForm, Working } from "./sign-in.tsx";

interface ClassAtTheDoor {
  name: string;
  room: string | null;
  meets: string | null;
  endings: string[];
  /** The link is a teacher's invitation. */
  asTeacher: boolean;
  /** Set when this person is in the class already. */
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
        <Working>You&apos;re in this class already. Opening it</Working>
      ) : !session ? (
        <SignInForm
          link={link}
          hint={
            course.asTeacher
              ? "Use the address that your invitation was sent to."
              : `This class is for ${course.endings.join(" or ")} addresses.`
          }
        />
      ) : result.addressProblem ? (
        <>
          <h2 className="text-2xl leading-tight font-extrabold">That email can&apos;t join</h2>
          <p className="mt-1.5 mb-6">{result.addressProblem}</p>
          <Button look="deep" onClick={signOut}>
            Use another email
          </Button>
        </>
      ) : (
        <>
          {course.asTeacher ? <JoinAsTeacher link={link} /> : <TakeASeat link={link} />}
          <p className="mt-6 flex flex-wrap items-center gap-x-3 text-[15px] wrap-anywhere">
            Signed in as {session.email}
            <button
              type="button"
              onClick={signOut}
              className="min-h-11 rounded-full font-bold text-deep underline underline-offset-4 hover:no-underline"
            >
              Use another email
            </button>
          </p>
        </>
      )}
    </JoinPage>
  );
}

/** Joins under a name, then opens the class. */
function useJoin(link: string) {
  const router = useRouter();
  const { run, ...rest } = useAction();
  const join = (name: { p_kind: string; p_shown_name: string }) =>
    run(() =>
      outcomeOf(
        ask<string>(supabase(), "join_class", { p_link: link, ...name }).then((id) => router.replace(`/class?id=${id}`)),
      ),
    );
  return { ...rest, join };
}

function TakeASeat({ link }: { link: string }) {
  const names = useNameChoice(link);
  const { busy, problem, join } = useJoin(link);
  return (
    <form
      noValidate
      onSubmit={async (event) => {
        event.preventDefault();
        if (busy || (await join(names.asArguments()))) return;
        // When a whole class joins at once, someone else may have this nickname by now.
        if (names.kind === "nickname") names.shuffle();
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

/** A teacher has no nickname to pick, but should know what they can see before they go in. */
function JoinAsTeacher({ link }: { link: string }) {
  const [name, setName] = useState("");
  const { busy, problem, join, clearProblem } = useJoin(link);
  return (
    <form
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        if (!busy) void join({ p_kind: "teacher", p_shown_name: name });
      }}
    >
      <h2 className="text-2xl leading-tight font-extrabold">You&apos;re invited as a teacher</h2>
      <p className="mt-1.5">
        You can read and write in the class chat from the moment you join. The chat says that you joined, so the class
        knows who is reading.
      </p>
      <p className="mt-3 mb-6">
        You won&apos;t see older messages, small groups, private messages or who is behind a nickname.
      </p>
      <TextField
        label="Your name, the way your class knows it"
        hint="It always stands next to a Teacher label."
        autoComplete="name"
        maxLength={LONGEST_NAME}
        value={name}
        onChange={(event) => {
          setName(event.target.value);
          clearProblem();
        }}
      />
      <div className="mt-6">
        <Problem>{problem}</Problem>
        <Button type="submit" look="deep" className="min-h-13 w-full text-lg" disabled={busy || name.trim() === ""}>
          {busy ? "Joining" : "Join as a teacher"}
        </Button>
      </div>
    </form>
  );
}
