import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { ButtonLink } from "@/components/ui/button.tsx";
import { Wordmark } from "@/components/ui/seat-mark.tsx";

export const metadata: Metadata = {
  title: "Privacy",
  description: "What Rowmate knows, what your classmates can see, and what it can't promise.",
};

export default function PrivacyPage() {
  return (
    <div className="surface-deep flex min-h-dvh flex-col">
      <header className="mx-auto flex w-full max-w-3xl items-center px-5 pt-4 pb-6 sm:px-8 lg:pt-7">
        <Link href="/" aria-label="Rowmate home" className="inline-flex min-h-11 items-center rounded-full">
          <Wordmark />
        </Link>
      </header>
      <main className="surface-white flex-1 rounded-t-sheet">
        <div className="mx-auto max-w-3xl space-y-8 px-5 pt-9 pb-14 text-[17px] leading-relaxed sm:px-8">
          <h1 className="text-4xl leading-tight font-extrabold">Privacy</h1>

          <Part title="The demo stays in your browser">
            <p>
              The demo class runs entirely in this tab. What you type, the times you pick and the name you show are kept
              in the tab&apos;s own storage and are gone when you close it. Nothing is sent to us or to anyone else. The
              classmates are simulated.
            </p>
          </Part>

          <Part title="A nickname is not perfect anonymity">
            <p>
              Real classes aren&apos;t open yet. When they are, you&apos;ll join with a school email and pick a nickname.
              <strong> Rowmate&apos;s server will be able to link that nickname to your school email.</strong> It has to,
              so that blocks, limits and reports work. Classmates, helpers, teachers and the person who made the class
              won&apos;t be able to.
            </p>
            <p>
              People may still recognize you from what you write. If something would tell the class who you are,
              don&apos;t post it.
            </p>
          </Part>

          <Part title="What classmates can see">
            <ul className="list-disc space-y-1.5 pl-5">
              <li>Your nickname, or your real name if you chose to use it, and the messages you write.</li>
              <li>
                That three or more people are lost on something, and how many. Never who. Below three, no number is
                shown.
              </li>
              <li>A picture of seats where the lit ones are picked at random. They match nobody.</li>
            </ul>
          </Part>

          <Part title="Real names in a group">
            <p>
              Names appear only when everyone in the group has said yes, and only in that group. Until then the app shows
              the same words to everyone. It doesn&apos;t say how many have agreed, who is waiting, or that someone would
              rather not.
            </p>
          </Part>

          <ButtonLink href="/demo" look="deep">
            Try the demo class
          </ButtonLink>
        </div>
      </main>
    </div>
  );
}

function Part({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-3">
      <h2 className="text-2xl leading-tight font-extrabold">{title}</h2>
      {children}
    </section>
  );
}
