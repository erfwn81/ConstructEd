"use client";

import { useCallback, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { useClassData } from "@/data/class-data-context.tsx";
import type { ChatMessage, Identity } from "@/data/types.ts";
import { useAction } from "@/data/use-action.ts";
import { Button } from "../ui/button.tsx";
import { clockText, dayText } from "../ui/clock.ts";
import { CloseIcon, DownIcon, MoreIcon } from "../ui/icons.tsx";
import { useKeepFocus } from "../ui/keep-focus.ts";
import { SeatMark, TeacherLabel } from "../ui/seat-mark.tsx";
import { MessageSheet } from "./message-sheet.tsx";

export type ChatPlace = "class" | "group" | "private";

const LABELS: Record<ChatPlace, string> = {
  class: "Class chat",
  group: "Group chat",
  private: "Private messages",
};

/** Messages from one person within this long share one name line. */
const SAME_BREATH_MS = 3 * 60_000;
/** How close to the end still counts as reading the newest message. */
const NEAR_PX = 80;

/**
 * A live chat. It stays at the newest message while the reader is there, and
 * leaves the page alone while they read further up.
 */
export function ChatLog({
  where,
  messages,
  names,
  onLoadOlder,
  onBlocked,
  empty,
}: {
  where: ChatPlace;
  messages: readonly ChatMessage[];
  /** Real names by identity id, inside a group where everyone agreed to show them. */
  names?: ReadonlyMap<string, string>;
  /** Left out when there is nothing older. */
  onLoadOlder?: () => void;
  /** For a chat that goes away with the person. Otherwise the undo shows right here. */
  onBlocked?: (person: Identity) => void;
  empty: ReactNode;
}) {
  const [actingOn, setActingOn] = useState<ChatMessage[] | null>(null);
  const [justBlocked, setJustBlocked] = useState<Identity | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const keepFocus = useKeepFocus<HTMLDivElement>("[role=log]");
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
    <div {...keepFocus} className="contents">
      <div className="relative min-h-0 flex-1">
        <div
          ref={scroller}
          tabIndex={0}
          role="log"
          aria-label={`${LABELS[where]}, newest last`}
          onScroll={(event) => {
            const { scrollTop, scrollHeight, clientHeight } = event.currentTarget;
            atEnd.current = scrollHeight - scrollTop - clientHeight < NEAR_PX;
            if (atEnd.current) setUnseen(false);
            if (scrollTop < NEAR_PX && !atEnd.current) onLoadOlder?.();
          }}
          className="h-full overflow-y-auto overscroll-contain px-4 pt-4 pb-2 [overflow-anchor:none] -outline-offset-4 sm:px-6"
        >
          {onLoadOlder && (
            <div className="mb-2 text-center">
              <Button look="pale" className="text-[15px]" onClick={onLoadOlder}>
                Show older messages
              </Button>
            </div>
          )}
          {messages.length === 0 && <div className="py-6 text-center text-balance">{empty}</div>}
          <ol className="flex flex-col">
            {messages.map((message, i) => (
              <Message
                key={message.id}
                message={message}
                previous={messages[i - 1]}
                realName={names?.get(message.author.id)}
                onMore={() => setActingOn(runFrom(messages, i))}
              />
            ))}
          </ol>
        </div>
        <JumpToNewest visible={unseen} isAtEnd={() => atEnd.current} onJump={goToEnd} />
      </div>
      {justBlocked && <Blocked key={justBlocked.id} person={justBlocked} onClose={() => setJustBlocked(null)} />}
      {actingOn && (
        <MessageSheet
          name={names?.get(actingOn[0]!.author.id) ?? actingOn[0]!.author.name}
          messages={actingOn}
          where={where}
          onClose={() => setActingOn(null)}
          onBlocked={onBlocked ?? setJustBlocked}
        />
      )}
    </div>
  );
}

/** A block hides things at once, so taking it back is right there too. */
function Blocked({ person, onClose }: { person: Identity; onClose: () => void }) {
  const data = useClassData();
  const { busy, problem, run } = useAction();
  return (
    <div role="status" className="mx-4 mt-1 flex items-center gap-1 rounded-3xl bg-pale py-1 pr-1 pl-5 text-[15px] sm:mx-6">
      <p className="flex-1 leading-snug font-bold">{problem ?? `You blocked ${person.name}.`}</p>
      <Button
        look="pale"
        className="px-3 underline underline-offset-4"
        disabled={busy}
        onClick={async () => {
          if (await run(() => data.unblockPerson(person.id))) onClose();
        }}
      >
        Undo
      </Button>
      <button type="button" aria-label="Close" onClick={onClose} className="grid size-11 shrink-0 place-items-center rounded-full text-deep">
        <CloseIcon />
      </button>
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

function isNewDay(message: ChatMessage, previous: ChatMessage | undefined): boolean {
  return !previous || dayText(previous.sentAt) !== dayText(message.sentAt);
}

/** Whether a message shares the name line of the one before it. */
function continues(message: ChatMessage, previous: ChatMessage | undefined): boolean {
  return (
    previous?.author.id === message.author.id &&
    previous.state !== "joined" &&
    message.state !== "joined" &&
    message.sentAt - previous.sentAt < SAME_BREATH_MS &&
    !isNewDay(message, previous)
  );
}

/** A message with a name line, and the ones after it that share the line. */
function runFrom(messages: readonly ChatMessage[], start: number): ChatMessage[] {
  let end = start + 1;
  while (end < messages.length && continues(messages[end]!, messages[end - 1])) end += 1;
  return messages.slice(start, end);
}

const NOT_SHOWN = {
  reported: "You reported this message.",
  hidden: "Hidden until someone reviews it.",
  removed: "This message was removed.",
};

function Message({
  message,
  previous,
  realName,
  onMore,
}: {
  message: ChatMessage;
  previous: ChatMessage | undefined;
  realName: string | undefined;
  onMore: () => void;
}) {
  const sharesNameLine = continues(message, previous);
  const name = realName ?? message.author.name;
  const day = isNewDay(message, previous) && (
    <p className="mt-2 mb-3 text-center text-[13px] font-bold text-ink/75">{dayText(message.sentAt)}</p>
  );

  if (message.state === "joined") {
    const isTeacher = message.author.kind === "teacher";
    return (
      <li className="mt-3">
        {day}
        <p className="mx-auto max-w-sm rounded-2xl bg-pale px-4 py-2 text-center text-[15px] leading-snug">
          <strong>{message.mine ? "You" : isTeacher ? `${name}, a teacher,` : name}</strong> joined
          {message.mine ? ". You can read what is written from here on." : " and can read what is written from here on."}
        </p>
      </li>
    );
  }
  return (
    <li className={sharesNameLine ? "" : "mt-3"}>
      {day}
      <div className={message.mine ? "-mx-2.5 rounded-2xl bg-pale px-2.5 py-1" : ""}>
        {!sharesNameLine && (
          <p className="flex items-center gap-2 leading-tight">
            <SeatMark kind={realName ? "real" : message.author.kind} />
            <span className="font-bold">{message.mine ? `You, as ${name}` : name}</span>
            {message.author.kind === "teacher" && <TeacherLabel />}
            <time dateTime={new Date(message.sentAt).toISOString()} className="text-[13px] text-ink/75">
              {clockText(message.sentAt)}
            </time>
            {!message.mine && (
              // Big enough for a thumb without pushing the lines apart.
              <button
                type="button"
                aria-haspopup="dialog"
                aria-label={`More about ${name}`}
                onClick={onMore}
                className="-my-3 -mr-2.5 ml-auto grid size-11 shrink-0 place-items-center rounded-full text-deep -outline-offset-4 hover:bg-pale"
              >
                <MoreIcon />
              </button>
            )}
          </p>
        )}
        {message.state === "shown" ? (
          <p className="pl-6 wrap-anywhere whitespace-pre-wrap">{message.text}</p>
        ) : (
          <p className="pl-6 text-ink/75">{NOT_SHOWN[message.state]}</p>
        )}
      </div>
    </li>
  );
}
