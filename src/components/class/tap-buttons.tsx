"use client";

import { useClassSnapshot } from "@/data/class-data-context.tsx";
import type { TapKind } from "@/data/types.ts";
import { CheckIcon } from "../ui/icons.tsx";

/** The three buttons. A check mark means the tap is on. */
export function TapButtons({ onTap }: { onTap: (kind: TapKind) => void }) {
  const { taps } = useClassSnapshot();
  return (
    <div role="group" aria-label="Find people" className="grid grid-cols-[1fr_1fr_1.35fr] gap-2">
      <TapButton label="I'm lost" on={taps.lost !== null} look="bg-amber text-on-amber" onClick={() => onTap("lost")} />
      <TapButton label="I get this" on={taps.gets !== null} look="bg-deep text-white" onClick={() => onTap("gets")} />
      <TapButton
        label="I don't know anyone here"
        on={taps.firstDay}
        look="bg-pale text-deep"
        onClick={() => onTap("first-day")}
      />
    </div>
  );
}

function TapButton({ label, on, look, onClick }: { label: string; on: boolean; look: string; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-haspopup="dialog"
      aria-label={on ? `${label}, on` : label}
      onClick={onClick}
      className={`flex min-h-13 items-center justify-center gap-1.5 rounded-full px-2 text-[15px] leading-[1.15] font-bold text-balance hover:brightness-95 ${look}`}
    >
      {on && <CheckIcon size={16} />}
      <span>{label}</span>
    </button>
  );
}
