"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { ask, outcomeOf, Refusal, supabase, wordsFor } from "@/data/live/supabase.ts";
import { signOut } from "@/data/live/session.ts";
import { useLoad } from "@/data/live/use-load.ts";
import { useAction } from "@/data/use-action.ts";
import { Button } from "../ui/button.tsx";
import { Problem } from "../ui/sheet.tsx";
import { ClassFields, fromDraft, type DetailsDraft } from "./class-fields.tsx";
import { NamePicker, useNameChoice } from "./name-picker.tsx";
import { SignedIn, Working } from "./sign-in.tsx";

const askMyEnding = () => ask<string>(supabase(), "my_school_ending");

export function MakeClass() {
  // The page stays in memory after it is left, so a new key empties the form.
  const [round, setRound] = useState(0);
  return (
    <SignedIn>
      {({ userId }) => <MakeClassForm key={`${userId} ${round}`} onMade={() => setRound(round + 1)} />}
    </SignedIn>
  );
}

function MakeClassForm({ onMade }: { onMade: () => void }) {
  const router = useRouter();
  const names = useNameChoice(null);
  const { result: myEnding, error, reload } = useLoad(askMyEnding);
  const [typed, setTyped] = useState<DetailsDraft | null>(null);
  const { busy, problem, run, clearProblem } = useAction();

  if (myEnding === undefined) {
    if (!error) return <Working>Looking up your school</Working>;
    return (
      <>
        <Problem>{wordsFor(error)}</Problem>
        {error instanceof Refusal ? (
          <Button look="deep" onClick={signOut}>
            Use another email
          </Button>
        ) : (
          <Button look="deep" onClick={reload}>
            Try again
          </Button>
        )}
      </>
    );
  }

  const draft = typed ?? { name: "", room: "", meets: "", endings: myEnding, places: "" };
  const make = async () => {
    const { name, room, meets, endings } = fromDraft(draft);
    const id = await ask<string>(supabase(), "make_class", {
      p_name: name,
      p_room: room,
      p_meets: meets,
      p_time_zone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      p_endings: endings,
      ...names.asArguments(),
    });
    router.replace(`/class?id=${id}`);
    onMade();
  };

  return (
    <form
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        if (!busy) void run(() => outcomeOf(make()));
      }}
    >
      <ClassFields
        draft={draft}
        onChange={(next) => {
          setTyped(next);
          clearProblem();
        }}
      />
      <div className="mt-9">
        <NamePicker names={names} />
      </div>
      <div className="mt-6">
        <Problem>{problem}</Problem>
        <Button type="submit" look="deep" className="min-h-13 w-full text-lg" disabled={busy}>
          {busy ? "Making the class" : "Make the class"}
        </Button>
      </div>
    </form>
  );
}
