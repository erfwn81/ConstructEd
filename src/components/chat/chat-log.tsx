"use client";

import { useCallback, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import type { ChatMessage } from "@/data/types.ts";
import { Button } from "../ui/button.tsx";
import { DownIcon } from "../ui/icons.tsx";
import { SeatMark } from "../ui/seat-mark.tsx";

const DAY = new Intl.DateTimeFormat("en-US", { weekday: "long", month: "long", day: "numeric" });
const TIME = new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit" });
/** Messages from one person within this long share one name line. */
const SAME_BREATH_MS = 3 * 60_000;
/** How close to the end still counts as reading the newest message. */
const NEAR_PX = 80;

/**
 * A live chat. It stays at the newest message while the reader is there, and
 * leaves the page alone while they read further up.
 */
export function ChatLog({
  label,
  messages,
  names,
  onLoadOlder,
  empty,
  children,
}: {
  label: string;
  messages: readonly ChatMessage[];
  /** Real names by identity id, inside a group where everyone agreed to show them. */
  names?: ReadonlyMap<string, string>;
  /** Left out when there is nothing older. */
  onLoadOlder?: () => void;
  empty: string;
  /** Scrolls along at the top of the chat. */
  children?: ReactNode;
}) {
  const scroller = useRef<HTMLDivElement>(null);
  const atEnd = useRef(true);
  const before = useRef<{ firstId: string | undefined; height: number }>({ firstId: undefined, height: 0 });
  const [unseen, setUnseen] = useState(false);
  const firstId = messages[0]?.id;
  const last = messages.at(-1);

  const goToEnd = useCallback(() => {
    const element = scroller.current;
    if (element) element.scrollTop = element.scrollHeight;
    atEnd.current = true;
    setUnseen(false);
  }, []);

  useLayoutEffect(() => {
    const element = scroller.current;
    if (!element) return;
    const previous = before.current;
    if (previous.firstId !== undefined && previous.firstId !== firstId) {
      // Older messages arrived above. Hold the reader's place.
      element.scrollTop += element.scrollHeight - previous.height;
    } else if (atEnd.current || last?.mine) {
      element.scrollTop = element.scrollHeight;
      atEnd.current = true;
    }
    before.current = { firstId, height: element.scrollHeight };
  }, [firstId, last?.id, last?.mine]);

  // The keyboard and the panels around the chat change its height.
  useLayoutEffect(() => {
    const element = scroller.current;
    if (!element) return;
    const observer = new ResizeObserver(() => {
      if (atEnd.current) element.scrollTop = element.scrollHeight;
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const [seenId, setSeenId] = useState(last?.id);
  if (last && last.id !== seenId) {
    setSeenId(last.id);
    setUnseen(!last.mine);
  }

  return (
    <div className="relative min-h-0 flex-1">
      <div
        ref={scroller}
        tabIndex={0}
        role="log"
        aria-label={`${label}, newest last`}
        onScroll={(event) => {
          const { scrollTop, scrollHeight, clientHeight } = event.currentTarget;
          atEnd.current = scrollHeight - scrollTop - clientHeight < NEAR_PX;
          if (atEnd.current) setUnseen(false);
          if (scrollTop < NEAR_PX && !atEnd.current) onLoadOlder?.();
        }}
        className="h-full overflow-y-auto overscroll-contain px-4 pt-4 pb-2 [overflow-anchor:none] -outline-offset-4 sm:px-6"
      >
        {children}
        {onLoadOlder && (
          <div className="mb-2 text-center">
            <Button look="pale" className="text-[15px]" onClick={onLoadOlder}>
              Show older messages
            </Button>
          </div>
        )}
        {messages.length === 0 && <p className="py-6 text-center">{empty}</p>}
        <ol className="flex flex-col">
          {messages.map((message, i) => (
            <Message key={message.id} message={message} previous={messages[i - 1]} realName={names?.get(message.author.id)} />
          ))}
        </ol>
      </div>
      <JumpToNewest visible={unseen} isAtEnd={() => atEnd.current} onJump={goToEnd} />
    </div>
  );
}

function JumpToNewest({ visible, isAtEnd, onJump }: { visible: boolean; isAtEnd: () => boolean; onJump: () => void }) {
  const button = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (button.current) button.current.hidden = !visible || isAtEnd();
  });
  return (
    <div ref={button} hidden className="absolute inset-x-0 bottom-2 text-center">
      <Button look="deep" className="text-[15px]" onClick={onJump}>
        <DownIcon />
        New messages
      </Button>
    </div>
  );
}

function Message({
  message,
  previous,
  realName,
}: {
  message: ChatMessage;
  previous: ChatMessage | undefined;
  realName: string | undefined;
}) {
  const day = DAY.format(message.sentAt);
  const isNewDay = !previous || DAY.format(previous.sentAt) !== day;
  const continues =
    !isNewDay && previous.author.id === message.author.id && message.sentAt - previous.sentAt < SAME_BREATH_MS;
  const name = realName ?? message.author.name;

  return (
    <li className={continues ? "" : "mt-3"}>
      {isNewDay && <p className="mt-2 mb-3 text-center text-[13px] font-bold text-ink/75">{day}</p>}
      <div className={message.mine ? "-mx-2.5 rounded-2xl bg-pale px-2.5 py-1" : ""}>
        {!continues && (
          <p className="flex items-center gap-2 leading-tight">
            <SeatMark kind={realName ? "real" : message.author.kind} />
            <span className="font-bold">{message.mine ? `You, as ${name}` : name}</span>
            <time dateTime={new Date(message.sentAt).toISOString()} className="text-[13px] text-ink/75">
              {TIME.format(message.sentAt).replace(/\s/g, " ").toLowerCase()}
            </time>
          </p>
        )}
        <p className="pl-6 wrap-anywhere whitespace-pre-wrap">{message.text}</p>
      </div>
    </li>
  );
}
