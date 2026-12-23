"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { useClassData, useClassLinks, useClassSnapshot } from "@/data/class-data-context.tsx";
import type { TapKind } from "@/data/types.ts";
import { ChatLog } from "../chat/chat-log.tsx";
import { WriteBox } from "../chat/write-box.tsx";
import { GetsSheet } from "./gets-sheet.tsx";
import { Hall } from "./hall.tsx";
import { LostSheet } from "./lost-sheet.tsx";
import { TapButtons } from "./tap-buttons.tsx";
import { FirstDaySheet, TimesSheet } from "./times-sheet.tsx";

export function ClassScreen() {
  const data = useClassData();
  const links = useClassLinks();
  const router = useRouter();
  const { me, messages, hasOlderMessages, chatIsOn } = useClassSnapshot();
  const [open, setOpen] = useState<TapKind | "times" | null>(null);

  const close = () => setOpen(null);
  // Straight on to the last question, or straight to waiting if it is answered.
  const afterPick = () => setOpen(me.freeTimes.length === 0 ? "times" : null);

  return (
    <main className="surface-deep flex min-h-0 flex-1 flex-col stubby:overflow-y-auto lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(26rem,34rem)] lg:gap-6 lg:pr-6">
      <Hall onNeedTimes={() => setOpen("times")} onJoined={(groupId) => router.push(links.group(groupId))} />
      <section
        aria-label="Class chat"
        className="surface-white z-10 -mt-7 flex min-h-0 flex-1 flex-col overflow-hidden rounded-t-sheet stubby:min-h-[min(100%,26rem)] stubby:shrink-0 writing:mt-0 lg:mt-6"
      >
        {chatIsOn ? (
          <ChatLog
            label="Class chat"
            messages={messages}
            onLoadOlder={hasOlderMessages ? () => void data.loadOlderMessages(null) : undefined}
            empty="No messages yet. Say hi, someone has to go first."
          />
        ) : (
          <div className="m-auto max-w-sm px-6 py-8 text-center">
            <h2 className="text-xl font-extrabold">Class chat is off</h2>
            <p className="mt-1">You can still say what lost you and get a group. Groups have their own chat.</p>
          </div>
        )}
        <div className="pb-safe space-y-2 px-4 pt-2 sm:px-6">
          <TapButtons onTap={setOpen} />
          {chatIsOn && <WriteBox writeAs={me.name} onSend={data.sendMessage} />}
        </div>
      </section>
      {open === "lost" && <LostSheet onClose={close} onPicked={afterPick} />}
      {open === "gets" && <GetsSheet onClose={close} onPicked={afterPick} />}
      {open === "first-day" && <FirstDaySheet onClose={close} />}
      {open === "times" && <TimesSheet onClose={close} />}
    </main>
  );
}
