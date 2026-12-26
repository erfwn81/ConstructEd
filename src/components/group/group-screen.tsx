"use client";

import Link from "next/link";
import { useEffect, useMemo } from "react";
import { useClassData, useClassLinks, useClassSnapshot } from "@/data/class-data-context.tsx";
import { ChatLog } from "../chat/chat-log.tsx";
import { WriteBox } from "../chat/write-box.tsx";
import { freeTogether, helpSentence, yourGroupTitle } from "../class/words.ts";
import { ButtonLink } from "../ui/button.tsx";
import { BackIcon } from "../ui/icons.tsx";
import { useKeepFocus } from "../ui/keep-focus.ts";
import { GroupSeats } from "./group-seats.tsx";
import { LeaveGroup } from "./leave-group.tsx";
import { MeetingCard } from "./meeting-card.tsx";
import { NamesPanel } from "./names-panel.tsx";

export function GroupScreen({ groupId }: { groupId: string | null }) {
  const data = useClassData();
  const links = useClassLinks();
  const { groups } = useClassSnapshot();
  const group = groups.find(({ id }) => id === groupId);
  const isOpen = group?.status === "open";
  const keepFocus = useKeepFocus<HTMLElement>();

  useEffect(() => {
    if (groupId && isOpen) data.openChat(groupId);
  }, [data, groupId, isOpen]);

  const names = useMemo(
    () => new Map(group?.seats.flatMap((seat) => (seat.realName ? [[seat.identity.id, seat.realName] as const] : []))),
    [group?.seats],
  );

  // The student may use another name in the class by now. In here it stays the one they came with.
  const mine = group?.seats.find((seat) => seat.isMe);

  if (!group) {
    return (
      <main className="surface-deep flex flex-1 flex-col items-center justify-center px-6 text-center">
        <div className="not-at-once flex flex-col items-center gap-4">
          <h1 className="text-2xl font-extrabold">This group isn&apos;t here</h1>
          <p className="max-w-sm">
            {data.mode === "demo"
              ? "It may be from before you started over."
              : "It may have closed because too few of you said yes, or you left it."}{" "}
            Tap a button in the class to get a new one.
          </p>
          <ButtonLink href={links.class} look="white">
            Back to the class
          </ButtonLink>
        </div>
      </main>
    );
  }

  return (
    <main className="surface-deep flex min-h-0 flex-1 flex-col stubby:overflow-y-auto lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(26rem,34rem)] lg:gap-6 lg:pr-6">
      <section
        {...keepFocus}
        aria-label="Your group"
        className="shrink-0 px-4 pt-1 pb-10 focus:outline-none sm:px-6 short:pt-0 short:pb-9 writing:hidden lg:flex lg:min-h-0 lg:flex-col lg:overflow-y-auto lg:px-10 lg:pt-6"
      >
        <div className="flex items-center justify-between">
          <Link
            href={links.class}
            className="-ml-2 inline-flex min-h-11 items-center gap-1 rounded-full pr-3 pl-1 text-[15px] font-bold hover:underline"
          >
            <BackIcon />
            Class
          </Link>
          {isOpen && <LeaveGroup groupId={group.id} />}
        </div>
        <div className="lg:my-auto lg:py-6">
          <h1 className="mb-3 text-center text-[1.35rem] leading-[1.2] font-extrabold short:pointer-events-none short:mx-18 short:-mt-11 short:mb-1 short:flex short:min-h-11 short:items-center short:justify-center short:text-lg short:leading-[1.15] lg:mb-8 lg:text-4xl">
            {yourGroupTitle(group.topic)}
          </h1>
          <GroupSeats seats={group.seats} />
          <div className="mt-1 lg:mt-6">
            {isOpen ? (
              <NamesPanel group={group} />
            ) : (
              <p className="text-center leading-snug text-balance">
                {helpSentence(group.topic, group.seats)} {freeTogether(group.sharedTimes)}
              </p>
            )}
          </div>
        </div>
      </section>
      <section
        aria-label="Group chat"
        className="surface-white z-10 -mt-6 flex min-h-0 flex-1 flex-col overflow-hidden rounded-t-sheet stubby:min-h-[min(100%,26rem)] stubby:shrink-0 writing:mt-0 lg:mt-6"
      >
        {isOpen ? (
          <>
            {group.meeting && <MeetingCard groupId={group.id} meeting={group.meeting} />}
            {group.messages ? (
              <ChatLog
                where="group"
                messages={group.messages}
                names={names}
                onLoadOlder={group.hasOlderMessages ? () => void data.loadOlderMessages(group.id) : undefined}
                empty="Only the people in these seats can read this chat."
              />
            ) : (
              <p role="status" className="m-auto px-6 py-8 text-center font-bold">
                Opening the chat
              </p>
            )}
            <div className="pb-safe px-4 pt-2 sm:px-6">
              <WriteBox
                writeAs={mine?.realName ?? mine?.identity.name ?? ""}
                onSend={(text) => data.sendMessage(group.id, text)}
              />
            </div>
          </>
        ) : (
          <div role="status" className="m-auto max-w-sm px-6 py-10 text-center">
            <h2 className="text-xl font-extrabold">You&apos;re in</h2>
            <p className="mt-1">The chat opens here when the others have answered.</p>
          </div>
        )}
      </section>
    </main>
  );
}
