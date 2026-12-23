"use client";

import { DAY_NAMES, DAY_PARTS, DAYS, freeTimeName, type FreeTime } from "@/core/free-times.ts";
import { CheckIcon } from "../ui/icons.tsx";

export function FreeTimeGrid({
  chosen,
  onChange,
}: {
  chosen: readonly FreeTime[];
  onChange: (times: FreeTime[]) => void;
}) {
  const toggle = (time: FreeTime) =>
    onChange(chosen.includes(time) ? chosen.filter((other) => other !== time) : [...chosen, time]);

  return (
    <div role="group" aria-label="Times you are free" className="grid grid-cols-5 gap-1.5 sm:gap-2">
      {DAYS.map((day) => (
        <div key={day} aria-hidden="true" className="text-center text-[15px] font-bold">
          {DAY_NAMES[day].slice(0, 3)}
        </div>
      ))}
      {DAY_PARTS.flatMap((part) =>
        DAYS.map((day) => {
          const time: FreeTime = `${day}-${part}`;
          const isChosen = chosen.includes(time);
          return (
            <button
              key={time}
              type="button"
              aria-pressed={isChosen}
              aria-label={freeTimeName(time)}
              onClick={() => toggle(time)}
              className={`seat-shape flex h-16 flex-col items-center justify-center text-[13px] font-bold max-[22rem]:text-[12px] ${
                isChosen ? "bg-deep text-white" : "bg-pale text-deep hover:brightness-95"
              }`}
            >
              <span className="h-4">{isChosen && <CheckIcon size={16} />}</span>
              {part === "day" ? "Daytime" : "Evening"}
            </button>
          );
        }),
      )}
    </div>
  );
}
