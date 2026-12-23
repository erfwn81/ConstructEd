import Link from "next/link";
import type { ReactNode } from "react";
import { SeatingChart } from "@/components/class/seating-chart.tsx";
import { ButtonLink } from "@/components/ui/button.tsx";
import { Wordmark } from "@/components/ui/seat-mark.tsx";
import { HAS_REAL_CLASSES } from "@/data/live/setup.ts";

export default function HomePage() {
  return (
    <div className="surface-deep flex min-h-dvh flex-col">
      <header className="mx-auto flex w-full max-w-6xl items-center justify-between px-5 pt-4 sm:px-8 lg:pt-7">
        <Wordmark />
        <nav aria-label="Rowmate" className="flex gap-2 sm:gap-5">
          {HAS_REAL_CLASSES && (
            <Link href="/classes" className="inline-flex min-h-11 items-center rounded-full px-2 font-bold hover:underline">
              Your classes
            </Link>
          )}
          <Link href="/privacy" className="inline-flex min-h-11 items-center rounded-full px-2 font-bold hover:underline">
            Privacy
          </Link>
        </nav>
      </header>

      <main className="flex flex-1 flex-col">
        <section className="mx-auto grid w-full max-w-6xl gap-8 px-5 pt-8 pb-16 sm:px-8 lg:grid-cols-[1.05fr_1fr] lg:items-center lg:gap-14 lg:pt-16 lg:pb-28">
          <div>
            <h1 className="text-[2.6rem] leading-[1.04] font-extrabold tracking-tight sm:text-6xl">
              You&apos;re not the only one lost in this room.
            </h1>
            <p className="mt-5 max-w-[34rem] text-lg leading-relaxed text-pale lg:text-xl">
              Walk into class knowing nobody. Tap one button. Leave with a study group of three or four, and names only
              when you all agree.
            </p>
            <div className="mt-7 flex flex-wrap items-center gap-x-5 gap-y-3">
              <ButtonLink href="/demo" look="white" className="min-h-14 px-8 text-lg">
                Try the demo class
              </ButtonLink>
              {HAS_REAL_CLASSES && (
                <ButtonLink href="/classes/new" look="outlineOnDeep" className="min-h-14 px-7 text-lg">
                  Make a class
                </ButtonLink>
              )}
            </div>
            <p className="mt-4 text-[15px] text-pale">The demo needs no account and takes about two minutes.</p>
          </div>
          <SeatingChart people={73} lost={9} lostOn="osmosis" imLost={false} seed="home" className="w-full" />
        </section>

        <section className="surface-white -mt-7 flex-1 rounded-t-sheet">
          <div className="mx-auto max-w-6xl px-5 pt-10 pb-12 sm:px-8 lg:pt-16 lg:pb-20">
            <h2 className="text-3xl leading-tight font-extrabold lg:text-4xl">From one tap to a table in the library</h2>
            <ol className="mt-8 grid grid-cols-1 gap-9 sm:grid-cols-2 lg:mt-12 lg:grid-cols-4 lg:gap-8">
              <Step
                title="Say what lost you"
                seats={["dark", "lit", "dark", "lit", "lit", "dark"]}
              >
                Seats light up once three people are lost on the same thing. The lit seats are random, so nobody can
                tell which one is you.
              </Step>
              <Step title="Get a group" seats={["nick", "nick", "me", "nick"]}>
                Rowmate suggests three or four of you who are free at the same time, with someone who gets it. Say yes
                or no.
              </Step>
              <Step title="Agree on a time and place" seats={["nick", "nick", "me", "nick"]} table>
                It offers a time you all have free and a public place on campus. The meeting is set when everyone says
                yes.
              </Step>
              <Step title="Show names together" seats={["Maya", "Omar", "You", "Lena"]}>
                You all start with nicknames. Real names appear only when everyone agrees, and only in your group.
              </Step>
            </ol>
          </div>
        </section>
      </main>

      <footer className="surface-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-x-8 gap-y-1 px-5 pb-8 text-[15px] sm:px-8">
          <p>
            {HAS_REAL_CLASSES
              ? "Got a link from a classmate? Open it and confirm your school email to join their class."
              : "Real classes aren't set up on this copy yet. The demo runs the same screens and the same matching."}
          </p>
          <Link href="/privacy" className="inline-flex min-h-11 items-center font-bold text-deep underline underline-offset-4">
            How privacy works
          </Link>
        </div>
      </footer>
    </div>
  );
}

const SEAT_LOOKS: Record<string, string> = {
  dark: "bg-pale",
  lit: "bg-amber",
  nick: "bg-light",
  me: "border-[3px] border-deep bg-white",
};

/** One step, drawn with the same seats as the app. */
function Step({ title, seats, table, children }: { title: string; seats: string[]; table?: boolean; children: ReactNode }) {
  return (
    <li>
      <div aria-hidden="true" className="mb-4 h-16">
        <div className="flex h-12 gap-1.5">
          {seats.map((seat, i) => (
            <span
              key={i}
              className={`seat-shape grid h-11 w-12 place-items-center text-[13px] font-extrabold ${SEAT_LOOKS[seat] ?? "bg-deep text-white"}`}
            >
              {seat in SEAT_LOOKS ? "" : seat}
            </span>
          ))}
        </div>
        {table && <div className="h-2.5 w-[13.1rem] rounded-full bg-deep" />}
      </div>
      <h3 className="text-xl leading-tight font-extrabold">{title}</h3>
      <p className="mt-1.5 max-w-[26rem]">{children}</p>
    </li>
  );
}
