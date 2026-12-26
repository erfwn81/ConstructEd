"use client";

import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { ask, outcomeOf, supabase } from "@/data/live/supabase.ts";
import { useAction } from "@/data/use-action.ts";
import { Button, ButtonLink } from "../ui/button.tsx";
import { Problem } from "../ui/sheet.tsx";

/**
 * Behind the link in every email. It asks first, because some mail programs
 * open each link to check it.
 */
export function EmailsOff() {
  const code = useSearchParams().get("key") ?? "";
  const [isOff, setIsOff] = useState(false);
  const { busy, problem, run } = useAction();

  if (isOff) {
    return (
      <div role="status">
        <h2 className="text-2xl leading-tight font-extrabold">Emails are off</h2>
        <p className="mt-1.5 mb-6">
          You won&apos;t get any more about groups and meetings, in all your classes. To turn them on again, open the
          settings of any class.
        </p>
        <ButtonLink look="deep" href="/classes">
          Your classes
        </ButtonLink>
      </div>
    );
  }
  return (
    <>
      <p className="mb-6">
        Rowmate sends one email when a group forms for you, and one when a meeting is set. This turns off both, in all
        your classes. You still get codes to sign in.
      </p>
      <Problem>{problem}</Problem>
      <Button
        look="deep"
        className="min-h-12"
        disabled={busy}
        onClick={async () => {
          if (await run(() => outcomeOf(ask(supabase(), "turn_emails_off", { p_code: code })))) setIsOff(true);
        }}
      >
        Turn emails off
      </Button>
    </>
  );
}
