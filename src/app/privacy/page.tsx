import type { Metadata } from "next";
import type { ReactNode } from "react";
import { ButtonLink } from "@/components/ui/button.tsx";
import { SheetPage } from "@/components/ui/sheet-page.tsx";

export const metadata: Metadata = {
  title: "Privacy",
  description: "What Rowmate knows, what your classmates can see, and what it can't promise.",
};

export default function PrivacyPage() {
  return (
    <SheetPage>
      <div className="space-y-8 text-[17px] leading-relaxed">
        <h1 className="text-4xl leading-tight font-extrabold">Privacy</h1>

        <Part title="A nickname is not perfect anonymity">
          <p>
            You join a real class with a school email and pick a nickname or your real name.{" "}
            <strong>Rowmate&apos;s server can link that nickname to your school email.</strong> It has to, so that
            blocks, limits and reports work. Whoever runs the server could look it up. Your classmates can&apos;t, and
            neither can the person who made the class.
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
              That three or more people are lost on something, and how many. Never who. Below three, the words can come
              up as a suggestion while someone types, with no number and no name.
            </li>
            <li>A picture of seats where the lit ones are picked at random. They match nobody.</li>
          </ul>
          <p>
            Nobody sees your email, or that you blocked or reported someone. Whoever looks after the class sees how many
            people reported a message and why, never who. A group sees only the free times that all of you have in
            common.
          </p>
        </Part>

        <Part title="Real names in a group">
          <p>
            Names appear only when everyone in the group has said yes, and only in that group. Until then the app shows
            the same words to everyone. It doesn&apos;t say how many have agreed, who is waiting, or that someone would
            rather not.
          </p>
        </Part>

        <Part title="What the server keeps">
          <ul className="list-disc space-y-1.5 pl-5">
            <li>
              Your school email, the classes you&apos;re in, your names there, the times you&apos;re free, and your
              groups.
            </li>
            <li>
              Messages in class and group chats. Whoever looks after a class can read the class chat like everyone else.
              They can read a message from a small group only after someone in it reported that message.
            </li>
            <li>What lost you, linked to you, so you can take it back. It stops counting after 24 hours.</li>
            <li>Blocks, reports, and what was done to look after the class.</li>
          </ul>
          <p>
            All of this is stored with Supabase, a hosting service, and an email service delivers your codes. A message
            that is removed has its words erased, not just hidden.
          </p>
          <p>
            The rest stays until the class or your account is deleted. There&apos;s no button for that yet, so ask
            whoever runs this copy of Rowmate. Deleting your account takes your names, messages and answers with it. A
            topic you added stays, with nothing that links it to you. Supabase&apos;s own log of sign-ins can keep your
            email address for longer.
          </p>
        </Part>

        <Part title="The demo stays in your browser">
          <p>
            The demo class runs entirely in this tab. What you type, the times you pick and the name you show are kept in
            the tab&apos;s own storage and are gone when you close it. Nothing is sent to us or to anyone else. The
            classmates are simulated.
          </p>
        </Part>

        <ButtonLink href="/demo" look="deep">
          Try the demo class
        </ButtonLink>
      </div>
    </SheetPage>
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
