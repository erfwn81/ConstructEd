"use client";

import Link from "next/link";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { useClassData, useClassLinks, useClassSnapshot } from "@/data/class-data-context.tsx";
import type { ClassSnapshot, Identity, PrivateChat } from "@/data/types.ts";
import { useAction } from "@/data/use-action.ts";
import { useLoad } from "@/data/use-load.ts";
import { ChatLog } from "../chat/chat-log.tsx";
import { WriteBox } from "../chat/write-box.tsx";
import { Button, ButtonLink } from "../ui/button.tsx";
import { clockText, dayText } from "../ui/clock.ts";
import { BackIcon } from "../ui/icons.tsx";
import { useKeepFocus } from "../ui/keep-focus.ts";
import { SeatMark } from "../ui/seat-mark.tsx";
import { Problem } from "../ui/sheet.tsx";

/**
 * Private messages: the list, one chat, or the first message to someone. Side
 * by side on a laptop, and one after the other on a phone.
 */
export function PrivateScreen({ chatId, personId }: { chatId: string | null; personId: string | null }) {
  const links = useClassLinks();
  const snapshot = useClassSnapshot();
  const { me, privateChats } = snapshot;
  const chat = privateChats.find((each) =>
    // Someone who changed their name may have an older chat with the same person.
    personId ? each.person.id === personId && each.as.id === me.id : each.id === chatId,
  );
  const isOnList = !chatId && !personId;
  const place = personId ?? chatId;

  return (
    <main className="surface-deep flex min-h-0 flex-1 flex-col stubby:overflow-y-auto lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(26rem,34rem)] lg:gap-6 lg:pr-6">
      <section
        aria-labelledby="private-title"
        className={`min-h-0 px-4 pt-1 pb-6 sm:px-6 lg:block lg:overflow-y-auto lg:px-10 lg:pt-6 ${isOnList ? "overflow-y-auto" : "hidden"}`}
      >
        <BackLink href={links.class}>Class</BackLink>
        <h1 id="private-title" className="mt-1 mb-3 text-3xl leading-tight font-extrabold lg:mb-5 lg:text-4xl">
          Private messages
        </h1>
        {!me.privateIsOn ? <TurnedOff /> : privateChats.length === 0 ? <NoneYet /> : <Chats current={chat?.id} />}
      </section>
      <div className={`min-h-0 flex-1 flex-col lg:flex lg:pt-6 ${isOnList ? "hidden" : "flex"}`}>
        {me.privateIsOn && place ? (
          <OneChat key={place} snapshot={snapshot} chat={chat} personId={personId} />
        ) : (
          <>
            <Strip />
            <Panel label="Private message">
              <Note title={me.privateIsOn ? "Nobody else can read these" : "Private messages are off"}>
                {me.privateIsOn
                  ? "Pick a chat to open it here. If you report a message, whoever looks after the class can read that one."
                  : "Turn them on first, then come back to this."}
              </Note>
            </Panel>
          </>
        )}
      </div>
    </main>
  );
}

function BackLink({ href, children }: { href: string; children: string }) {
  return (
    <Link
      href={href}
      className="-ml-2 inline-flex min-h-11 items-center gap-1 rounded-full pr-3 pl-1 text-[15px] font-bold hover:underline"
    >
      <BackIcon />
      {children}
    </Link>
  );
}

function TurnedOff() {
  const data = useClassData();
  const { busy, problem, run } = useAction();
  return (
    <>
      <p className="mb-4 max-w-md">
        They&apos;re off, so nobody can write to you, and nobody is told. Chats you already have come back when you turn
        them on.
      </p>
      <Problem>{problem}</Problem>
      <Button look="white" disabled={busy} onClick={() => run(() => data.setPrivateMessages(true))}>
        Turn private messages on
      </Button>
    </>
  );
}

function NoneYet() {
  return (
    <p className="max-w-md">
      None yet. To write to someone, tap the three dots next to their name in a chat. They get one message from you, and
      it goes on from there if they say yes.
    </p>
  );
}

/** What a chat needs next, or when something was last said in it. */
function statusOf(chat: PrivateChat): string {
  if (chat.status === "request") return "Wants to write to you";
  if (chat.status === "waiting") return "Waiting for their yes";
  return chat.isNew ? "New message" : `${dayText(chat.lastAt)}, ${clockText(chat.lastAt)}`;
}

function Chats({ current }: { current: string | undefined }) {
  const { privateChats, me } = useClassSnapshot();
  const links = useClassLinks();
  return (
    <ul className="space-y-2">
      {privateChats.map((chat) => {
        const isCurrent = chat.id === current;
        const isUnread = chat.isNew && !isCurrent;
        return (
          <li key={chat.id}>
            <Link
              href={links.privately({ chat: chat.id })}
              aria-current={isCurrent ? "true" : undefined}
              className={`flex min-h-16 items-center gap-3 rounded-sheet px-5 py-2.5 leading-snug ${
                isCurrent || isUnread ? "surface-white" : "border-2 border-light hover:border-white"
              }`}
            >
              <span
                aria-hidden="true"
                className={`seat-shape h-8 w-9 shrink-0 bg-light ${chat.person.kind === "real" ? "border-2 border-light bg-deep" : ""}`}
              />
              <span className="min-w-0 flex-1">
                <span className="block text-lg leading-tight font-extrabold wrap-anywhere">{chat.person.name}</span>
                <span className={`text-[15px] ${isUnread ? "font-bold" : ""}`}>
                  {statusOf(chat)}
                  {chat.as.id !== me.id && `. You're ${chat.as.name} here`}
                </span>
              </span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

/** The blue strip above a chat on a phone, with the way back. */
function Strip({ children }: { children?: ReactNode }) {
  const links = useClassLinks();
  return (
    <div className="shrink-0 px-4 pt-1 pb-3 sm:px-6 lg:hidden">
      <BackLink href={links.privately()}>Private messages</BackLink>
      {children}
    </div>
  );
}

function Panel({ label, children }: { label: string; children: ReactNode }) {
  return (
    <section
      {...useKeepFocus<HTMLElement>()}
      aria-label={label}
      className="surface-white flex min-h-0 flex-1 flex-col overflow-hidden rounded-t-sheet focus:outline-none stubby:min-h-[min(100%,26rem)] stubby:shrink-0"
    >
      {children}
    </section>
  );
}

function Note({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="m-auto max-w-sm px-6 py-8 text-center">
      <h2 className="text-xl leading-tight font-extrabold">{title}</h2>
      <div className="mt-1.5">{children}</div>
    </div>
  );
}

/** A chat with one person, from the first message on. */
function OneChat({
  snapshot,
  chat,
  personId,
}: {
  snapshot: ClassSnapshot;
  chat: PrivateChat | undefined;
  personId: string | null;
}) {
  const data = useClassData();
  const links = useClassLinks();
  const { me, blocked } = snapshot;
  const [justBlocked, setJustBlocked] = useState<Identity | null>(null);
  const look = useCallback(async () => (personId ? data.lookAtPerson(personId) : null), [data, personId]);
  const { result: found, error, reload } = useLoad(look);
  const { busy, problem, run } = useAction();

  const chatId = chat?.id;
  const isNew = chat?.isNew ?? false;
  useEffect(() => {
    if (chatId) data.openChat(chatId);
  }, [data, chatId, isNew]);

  // The chat goes away with a block, so the way to take it back stands in its place.
  const hidden = chat ? undefined : (blocked.find(({ id }) => id === personId) ?? justBlocked ?? undefined);
  const isStillHidden = hidden && blocked.some(({ id }) => id === hidden.id);
  const person = chat?.person ?? found;

  if (hidden && isStillHidden) {
    return (
      <>
        <Strip />
        <Panel label={`Private messages with ${hidden.name}`}>
          <Note title={`You blocked ${hidden.name}`}>
            <p className="mb-5">You won&apos;t see what they write, and Rowmate won&apos;t seat you together. They aren&apos;t told.</p>
            <Problem>{problem}</Problem>
            <Button look="deep" disabled={busy} onClick={() => run(() => data.unblockPerson(hidden.id))}>
              Unblock {hidden.name}
            </Button>
          </Note>
        </Panel>
      </>
    );
  }

  if (!person || person.kind === "teacher" || person.id === me.id) {
    const isLooking = personId !== null && found === undefined;
    return (
      <>
        <Strip />
        <Panel label="Private message">
          {isLooking && !error ? (
            <p role="status" className="m-auto px-6 py-8 text-center font-bold">
              Opening the chat
            </p>
          ) : isLooking ? (
            <Note title="The chat didn't open">
              <p className="mb-5">Check your connection and try again.</p>
              <Button look="deep" onClick={reload}>
                Try again
              </Button>
            </Note>
          ) : (
            <Note title="This chat isn't here">
              <p className="mb-5">
                {data.mode === "demo"
                  ? "It may be from before you started over."
                  : "It may be from someone who isn't in the class any more, or whom you ignored or blocked."}
              </p>
              <ButtonLink look="deep" href={links.class}>
                Back to the class
              </ButtonLink>
            </Note>
          )}
        </Panel>
      </>
    );
  }

  return (
    <>
      <Strip>
        <h1 className="mt-0.5 flex items-center gap-2 text-2xl leading-tight font-extrabold wrap-anywhere writing:hidden">
          {person.name}
        </h1>
      </Strip>
      <Panel label={`Private messages with ${person.name}`}>
        <h2 className="mx-6 flex items-center gap-2 border-b-2 border-pale pt-5 pb-3 text-xl leading-tight font-extrabold max-lg:hidden">
          <SeatMark kind={person.kind} />
          {person.name}
        </h2>
        {chat ? (
          <>
            {chat.messages ? (
              <ChatLog
                where="private"
                messages={chat.messages}
                onLoadOlder={chat.hasOlderMessages ? () => void data.loadOlderMessages(chat.id) : undefined}
                onBlocked={setJustBlocked}
                empty="Nothing here yet."
              />
            ) : (
              <p role="status" className="m-auto px-6 py-8 text-center font-bold">
                Opening the chat
              </p>
            )}
            <div className="pb-safe px-4 pt-2 sm:px-6">
              {chat.status === "open" ? (
                <WriteBox writeAs={chat.as.name} onSend={(text) => data.sendMessage(chat.id, text)} />
              ) : chat.status === "waiting" ? (
                <p role="status" className="rounded-3xl bg-pale px-5 py-3 text-center leading-snug">
                  <strong>Sent as {chat.as.name}.</strong> You can write again once {person.name} says yes.
                </p>
              ) : (
                <Request chat={chat} />
              )}
            </div>
          </>
        ) : (
          <>
            <Note title={`Write to ${person.name}`}>
              <p>
                You can send one message. {person.name} then decides whether to talk. If they&apos;d rather not, you
                won&apos;t be told.
              </p>
            </Note>
            <div className="pb-safe px-4 pt-2 sm:px-6">
              <WriteBox writeAs={me.name} onSend={(text) => data.writePrivately(person.id, text)} />
            </div>
          </>
        )}
      </Panel>
    </>
  );
}

function Request({ chat }: { chat: PrivateChat }) {
  const data = useClassData();
  const { busy, problem, run } = useAction();
  const { name } = chat.person;
  const answer = (accept: boolean) => run(() => data.answerPrivateRequest(chat.id, accept));
  return (
    <div className="rounded-sheet bg-pale px-5 py-4">
      <Problem>{problem}</Problem>
      <p className="mb-3 leading-snug">
        <strong>{name} would like to write to you as {chat.as.name}.</strong> They can&apos;t send more until you say
        yes. If you ignore it, they aren&apos;t told.
      </p>
      <div className="flex flex-wrap gap-2">
        <Button look="deep" className="flex-1" disabled={busy} onClick={() => answer(true)}>
          Yes, let&apos;s talk
        </Button>
        <Button look="outline" className="flex-1 bg-white" disabled={busy} onClick={() => answer(false)}>
          Ignore
        </Button>
      </div>
    </div>
  );
}
