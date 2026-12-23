"use client";

import Link from "next/link";
import { signOut } from "@/data/live/session.ts";
import { ask, supabase, wordsFor } from "@/data/live/supabase.ts";
import { useLoad } from "@/data/live/use-load.ts";
import { Button, ButtonLink } from "../ui/button.tsx";
import { Problem } from "../ui/sheet.tsx";
import { SignedIn, Working } from "./sign-in.tsx";

interface MyClass {
  id: string;
  name: string;
  room: string | null;
  meets: string | null;
  isMine: boolean;
}

const askMyClasses = () => ask<MyClass[]>(supabase(), "my_classes");

export function ClassList() {
  return (
    <SignedIn>
      {({ userId, email }) => (
        <>
          <MyClasses key={userId} />
          <div className="mt-10 flex flex-wrap items-center justify-between gap-x-6 gap-y-2 border-t-2 border-pale pt-4 text-[15px]">
            <p className="wrap-anywhere">Signed in as {email}</p>
            <Button look="outline" onClick={signOut}>
              Sign out
            </Button>
          </div>
        </>
      )}
    </SignedIn>
  );
}

function MyClasses() {
  const { result: classes, error, reload } = useLoad(askMyClasses);
  if (!classes) {
    if (!error) return <Working>Looking up your classes</Working>;
    return (
      <>
        <Problem>{wordsFor(error)}</Problem>
        <Button look="deep" onClick={reload}>
          Try again
        </Button>
      </>
    );
  }
  return (
    <>
      {classes.length === 0 ? (
        <p className="mb-6 text-lg leading-snug">
          You&apos;re not in a class yet. Open the link a classmate shared, or make the class yourself and share its
          link.
        </p>
      ) : (
        <ul className="-mx-3 mb-6">
          {classes.map(({ id, name, room, meets, isMine }) => (
            <li key={id}>
              <Link href={`/class?id=${id}`} className="flex min-h-18 items-center gap-4 rounded-sheet px-3 py-3 hover:bg-pale">
                <span aria-hidden="true" className="flex shrink-0 items-end gap-0.5">
                  <span className="seat-shape h-6 w-7 bg-light" />
                  <span className="seat-shape h-6 w-7 bg-deep" />
                </span>
                <span className="min-w-0 leading-snug">
                  <span className="block text-lg leading-tight font-extrabold wrap-anywhere">{name}</span>
                  <span className="text-[15px]">
                    {[room, meets, isMine ? "You look after this class" : null].filter(Boolean).join(", ") || "Open the class"}
                  </span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      <ButtonLink href="/classes/new" look="deep" className="min-h-13 px-7 text-lg">
        Make a class
      </ButtonLink>
    </>
  );
}
