"use client";

import Link from "next/link";
import { useCallback, useState, type ReactNode } from "react";
import { LONGEST_NAME } from "@/core/message-rules.ts";
import { ask, supabase, wordsFor } from "@/data/live/supabase.ts";
import { useLoad } from "@/data/live/use-load.ts";
import { Button } from "../ui/button.tsx";
import { CheckIcon } from "../ui/icons.tsx";
import { TextField } from "../ui/text-field.tsx";

type Kind = "nickname" | "real";

/** How a student wants to be known in one class, while they are still choosing. */
export function useNameChoice(link: string | null) {
  const [kind, setKind] = useState<Kind>("nickname");
  const [realName, setRealName] = useState("");
  const suggest = useCallback(() => ask<string>(supabase(), "suggest_nickname", { p_link: link }), [link]);
  const { result: nickname, error, reload: shuffle } = useLoad(suggest);
  return {
    kind,
    setKind,
    realName,
    setRealName,
    nickname,
    error,
    shuffle,
    /** What make_class and join_class expect. */
    asArguments: () => ({ p_kind: kind, p_shown_name: kind === "real" ? realName : (nickname ?? "") }),
  };
}

export function NamePicker({ names }: { names: ReturnType<typeof useNameChoice> }) {
  const { kind, setKind, nickname, error, shuffle, realName, setRealName } = names;
  return (
    <fieldset>
      <legend>
        <h2 className="text-2xl leading-tight font-extrabold">Pick your name in this class</h2>
      </legend>
      <p className="mt-1.5 mb-4">You can pick differently in every class.</p>
      <div className="-mx-2 space-y-2">
        <Choice
          kind="nickname"
          chosen={kind}
          onChoose={setKind}
          seat="bg-light text-ink"
          title={nickname ?? (error ? "No nickname yet" : "Finding a nickname")}
          note={error ? wordsFor(error) : "A nickname. Classmates can't look up who it is."}
          side={
            <Button look="outline" className="shrink-0 bg-white px-4" onClick={shuffle}>
              Shuffle
            </Button>
          }
        />
        <Choice
          kind="real"
          chosen={kind}
          onChoose={setKind}
          seat="bg-deep text-white"
          title="My real name"
          note="Everyone in the class sees it next to what you write."
        >
          <TextField
            label="Your name"
            autoComplete="name"
            maxLength={LONGEST_NAME}
            value={realName}
            onChange={(event) => setRealName(event.target.value)}
          />
        </Choice>
      </div>
      <p className="mt-4 text-[15px] leading-snug">
        A nickname isn&apos;t perfect anonymity: the server can link it to your school email.{" "}
        <Link href="/privacy" className="font-bold text-deep underline underline-offset-4">
          How privacy works
        </Link>
      </p>
    </fieldset>
  );
}

/** One way to sit in the class, drawn as the seat that classmates will see. */
function Choice({
  kind,
  chosen,
  onChoose,
  seat,
  title,
  note,
  side,
  children,
}: {
  kind: Kind;
  chosen: Kind;
  onChoose: (kind: Kind) => void;
  seat: string;
  title: string;
  note: string;
  side?: ReactNode;
  /** Shown once it is chosen. */
  children?: ReactNode;
}) {
  const isChosen = kind === chosen;
  return (
    <div className={`rounded-sheet px-3 py-3 ${isChosen ? "bg-pale" : ""}`}>
      <div className="flex items-center gap-3">
        <label className="flex min-h-14 flex-1 cursor-pointer items-center gap-3 rounded-2xl has-focus-visible:outline-3 has-focus-visible:outline-offset-4 has-focus-visible:outline-deep">
          <input
            type="radio"
            name="name-kind"
            className="sr-only"
            checked={isChosen}
            onChange={() => onChoose(kind)}
          />
          <span aria-hidden="true" className={`seat-shape grid h-13 w-14 shrink-0 place-items-center ${seat}`}>
            {isChosen && <CheckIcon size={24} />}
          </span>
          <span className="leading-snug">
            <span className="block text-lg leading-tight font-extrabold">{title}</span>
            <span className="text-[15px]">{note}</span>
          </span>
        </label>
        {side}
      </div>
      {isChosen && children && <div className="mt-3 pb-1">{children}</div>}
    </div>
  );
}
