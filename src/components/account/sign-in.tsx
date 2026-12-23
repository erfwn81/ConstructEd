"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  CODE_LENGTH,
  findAddressProblem,
  NEXT_CODE_MS,
  sendCode,
  signInWithCode,
  useSession,
  type Session,
} from "@/data/live/session.ts";
import type { Outcome } from "@/data/types.ts";
import { useAction } from "@/data/use-action.ts";
import { Button } from "../ui/button.tsx";
import { Problem } from "../ui/sheet.tsx";
import { TextField } from "../ui/text-field.tsx";

/** The sign-in form until someone is signed in, then what is behind it. */
export function SignedIn({ children }: { children: (session: Session) => ReactNode }) {
  const session = useSession();
  if (session === undefined) return <Working>One moment</Working>;
  return session ? children(session) : <SignInForm link={null} />;
}

export function Working({ children }: { children: string }) {
  return (
    <p role="status" className="py-6 font-bold">
      {children}
    </p>
  );
}

/** A school email, then the code that was sent to it. The link says which class it is for. */
export function SignInForm({ link, hint }: { link: string | null; hint?: string }) {
  const [email, setEmail] = useState("");
  const [isSent, setIsSent] = useState(false);

  const send = async (): Promise<Outcome> => {
    const problem = await findAddressProblem(email, link);
    return problem ? { ok: false, message: problem } : sendCode(email);
  };
  return isSent ? (
    <CodeForm email={email.trim()} onSendAgain={send} onChangeEmail={() => setIsSent(false)} />
  ) : (
    <EmailForm email={email} hint={hint} onChange={setEmail} onSend={send} onSent={() => setIsSent(true)} />
  );
}

function EmailForm({
  email,
  hint,
  onChange,
  onSend,
  onSent,
}: {
  email: string;
  hint: string | undefined;
  onChange: (email: string) => void;
  onSend: () => Promise<Outcome>;
  onSent: () => void;
}) {
  const { busy, problem, run, clearProblem } = useAction();
  return (
    <form
      noValidate
      onSubmit={async (event) => {
        event.preventDefault();
        if (!busy && (await run(onSend))) onSent();
      }}
    >
      <h2 className="text-2xl leading-tight font-extrabold">Confirm your school email</h2>
      <p className="mt-1.5 mb-6">We&apos;ll send you a {CODE_LENGTH}-digit code. There&apos;s no password.</p>
      <TextField
        label="School email"
        hint={hint}
        type="email"
        name="email"
        autoComplete="email"
        value={email}
        onChange={(event) => {
          onChange(event.target.value);
          clearProblem();
        }}
      />
      <div className="mt-5">
        <Problem>{problem}</Problem>
        <Button type="submit" look="deep" className="min-h-12 w-full" disabled={busy || email.trim() === ""}>
          {busy ? "Sending" : "Send me a code"}
        </Button>
      </div>
      <p className="mt-5 text-[15px] leading-snug">
        Classmates never see your email. Rowmate&apos;s server can link it to your nickname.{" "}
        <Link href="/privacy" className="font-bold text-deep underline underline-offset-4">
          How privacy works
        </Link>
      </p>
    </form>
  );
}

function CodeForm({
  email,
  onSendAgain,
  onChangeEmail,
}: {
  email: string;
  onSendAgain: () => Promise<Outcome>;
  onChangeEmail: () => void;
}) {
  const [code, setCode] = useState("");
  const [sentCount, setSentCount] = useState(1);
  const [canSendAgain, setCanSendAgain] = useState(false);
  const { busy, problem, run, clearProblem } = useAction();
  const box = useRef<HTMLInputElement>(null);

  useEffect(() => box.current?.focus(), []);
  useEffect(() => {
    const timer = setTimeout(() => setCanSendAgain(true), NEXT_CODE_MS);
    return () => clearTimeout(timer);
  }, [sentCount]);

  return (
    <form
      noValidate
      onSubmit={async (event) => {
        event.preventDefault();
        // Signing in changes what is on the page, so there is nothing to do after it.
        if (!busy && !(await run(() => signInWithCode(email, code)))) box.current?.select();
      }}
    >
      <h2 className="text-2xl leading-tight font-extrabold">Enter your code</h2>
      <p role="status" className="mt-1.5 mb-6 wrap-anywhere">
        {sentCount > 1 ? "We sent a new one to " : "We sent it to "}
        <strong>{email}</strong>. If it isn&apos;t there in a minute, look in your spam folder.
      </p>
      <TextField
        ref={box}
        label={`${CODE_LENGTH}-digit code`}
        name="code"
        inputMode="numeric"
        autoComplete="one-time-code"
        value={code}
        onChange={(event) => {
          setCode(event.target.value.replace(/\D/g, "").slice(0, CODE_LENGTH));
          clearProblem();
        }}
      />
      <div className="mt-5">
        <Problem>{problem}</Problem>
        <Button type="submit" look="deep" className="min-h-12 w-full" disabled={busy || code.length < CODE_LENGTH}>
          Confirm
        </Button>
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        <Button
          look="outline"
          disabled={busy || !canSendAgain}
          onClick={async () => {
            if (!(await run(onSendAgain))) return;
            setCode("");
            setCanSendAgain(false);
            setSentCount(sentCount + 1);
          }}
        >
          Send a new code
        </Button>
        <Button look="outline" disabled={busy} onClick={onChangeEmail}>
          Use another email
        </Button>
      </div>
      {!canSendAgain && <p className="mt-2 text-[15px]">You can ask for a new code after a minute.</p>}
    </form>
  );
}
