"use client";

import Link from "next/link";
import { useState, type ReactNode } from "react";
import { LONGEST_NAME } from "@/core/message-rules.ts";
import { MAJOR_LENGTH, OTHER_TAGS, readTags, YEARS } from "@/core/tags.ts";
import { useClassData, useClassLinks, useClassSnapshot } from "@/data/class-data-context.tsx";
import { useAction } from "@/data/use-action.ts";
import { peopleCount } from "../class/words.ts";
import { Button, ButtonLink } from "../ui/button.tsx";
import { BackIcon, CheckIcon } from "../ui/icons.tsx";
import { SeatMark } from "../ui/seat-mark.tsx";
import { Problem, Sheet } from "../ui/sheet.tsx";
import { TextField } from "../ui/text-field.tsx";
import { Part, People, Switch } from "./parts.tsx";

/** What everyone can set about themselves in one class. Whoever looks after it gets more above that. */
export function SettingsScreen({ children }: { children?: ReactNode }) {
  const links = useClassLinks();
  const { course, role, me, reportsToReview } = useClassSnapshot();

  return (
    <main className="surface-deep min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto w-full max-w-2xl px-5 pt-1 pb-6 sm:px-8 lg:pt-6">
        <Link
          href={links.class}
          className="-ml-2 inline-flex min-h-11 items-center gap-1 rounded-full pr-3 pl-1 text-[15px] font-bold hover:underline"
        >
          <BackIcon />
          Class
        </Link>
        <h1 className="mt-1 text-3xl leading-tight font-extrabold lg:text-4xl">{course.name}</h1>
        <p className="mt-1 text-pale">
          {peopleCount(course.people)}. You&apos;re here as {me.name}.
        </p>
        {reportsToReview !== null && (
          <ButtonLink look="outlineOnDeep" href="#you" className="mt-3">
            Go to your own settings
          </ButtonLink>
        )}
      </div>
      <div className="surface-white min-h-full rounded-t-sheet">
        <div className="mx-auto max-w-2xl space-y-10 px-5 pt-8 pb-14 sm:px-8">
          {children}
          {role !== "teacher" && (
            <>
              <NameHere />
              <Tags />
              <PrivateMessages />
              <Emails />
              <Helping />
            </>
          )}
          <BlockedPeople />
        </div>
      </div>
    </main>
  );
}

function NameHere() {
  const { me } = useClassSnapshot();
  const [isAsking, setIsAsking] = useState(false);
  return (
    <Part title="Your name here" id="you">
      <p role="status" className="flex items-center gap-2 text-lg font-bold">
        <SeatMark kind={me.kind} />
        {me.name}
      </p>
      {me.kind === "nickname" ? (
        <>
          <p className="mt-1 mb-3">A nickname. Classmates can&apos;t look up who it is.</p>
          <Button look="outline" aria-haspopup="dialog" onClick={() => setIsAsking(true)}>
            Use my real name
          </Button>
        </>
      ) : (
        <p className="mt-1">Your real name. Everyone in the class sees it next to what you write.</p>
      )}
      {isAsking && <RealNameSheet onClose={() => setIsAsking(false)} />}
    </Part>
  );
}

function RealNameSheet({ onClose }: { onClose: () => void }) {
  const data = useClassData();
  const { me } = useClassSnapshot();
  const [name, setName] = useState(me.realName);
  const { busy, problem, run, clearProblem } = useAction();
  return (
    <Sheet title="Use my real name" onClose={onClose}>
      <form
        onSubmit={async (event) => {
          event.preventDefault();
          if (await run(() => data.switchToRealName(name))) onClose();
        }}
      >
        <p className="mb-3">
          From now on the whole class sees your real name next to what you write. You can&apos;t go back to a nickname
          here.
        </p>
        <p className="mb-5">
          Your messages, groups, private chats and tags so far stay with {me.name}, and nothing in Rowmate shows that it
          was you. People can still guess, for example from how you write.
        </p>
        <TextField
          label="Your real name"
          hint={data.mode === "demo" && "This is a sample name. Type yours if you like. It stays in this tab."}
          data-first-focus
          autoComplete="name"
          maxLength={LONGEST_NAME}
          value={name}
          onFocus={(event) => event.target.select()}
          onChange={(event) => {
            setName(event.target.value);
            clearProblem();
          }}
        />
        <div className="mt-5">
          <Problem>{problem}</Problem>
          <Button type="submit" look="deep" className="min-h-12 w-full" disabled={busy}>
            Use my real name
          </Button>
        </div>
      </form>
    </Sheet>
  );
}

function Tags() {
  const data = useClassData();
  const { me } = useClassSnapshot();
  const [typed, setTyped] = useState<ReturnType<typeof readTags> | null>(null);
  const [isSaved, setIsSaved] = useState(false);
  const { busy, problem, run } = useAction();
  const draft = typed ?? readTags(me.tags);
  const change = (next: Partial<typeof draft>) => {
    setTyped({ ...draft, ...next });
    setIsSaved(false);
  };

  return (
    <Part title="Your tags">
      <p className="mb-4">
        {me.kind === "nickname"
          ? "A bit about you, for people in your groups and anyone who taps your name. With a nickname, each tag stays hidden until three people in the class share it. The more you pick, the easier you are to recognize."
          : "A bit about you, for people in your groups and anyone who taps your name."}
      </p>
      <form
        onSubmit={async (event) => {
          event.preventDefault();
          const tags = [...(draft.year ? [draft.year] : []), ...draft.others];
          if (busy || !(await run(() => data.saveTags(tags, draft.major)))) return;
          setTyped(null);
          setIsSaved(true);
        }}
      >
        <Choices
          label="Year"
          options={YEARS}
          chosen={draft.year ? [draft.year] : []}
          onToggle={(year) => change({ year: year === draft.year ? null : year })}
        />
        <Choices
          label="More about you"
          options={OTHER_TAGS}
          chosen={draft.others}
          onToggle={(tag) =>
            change({
              others: draft.others.includes(tag) ? draft.others.filter((other) => other !== tag) : [...draft.others, tag],
            })
          }
        />
        <TextField
          label="Major"
          autoComplete="off"
          maxLength={MAJOR_LENGTH}
          value={draft.major}
          onChange={(event) => change({ major: event.target.value })}
        />
        <div className="mt-4">
          <Problem>{problem}</Problem>
          <div className="flex items-center gap-3">
            <Button type="submit" look="deep" className="min-h-12" disabled={busy || typed === null}>
              Save my tags
            </Button>
            <p role="status">{isSaved && "Saved"}</p>
          </div>
        </div>
      </form>
    </Part>
  );
}

function Choices({
  label,
  options,
  chosen,
  onToggle,
}: {
  label: string;
  options: readonly string[];
  chosen: readonly string[];
  onToggle: (option: string) => void;
}) {
  return (
    <div role="group" aria-label={label} className="mb-5">
      <h3 aria-hidden="true" className="mb-1.5 font-bold">
        {label}
      </h3>
      <div className="flex flex-wrap gap-2">
        {options.map((option) => {
          const isChosen = chosen.includes(option);
          return (
            <Button
              key={option}
              look={isChosen ? "deep" : "pale"}
              aria-pressed={isChosen}
              className="px-4 text-[15px]"
              onClick={() => onToggle(option)}
            >
              {isChosen && <CheckIcon size={16} />}
              {option}
            </Button>
          );
        })}
      </div>
    </div>
  );
}

function PrivateMessages() {
  const data = useClassData();
  const { me } = useClassSnapshot();
  return (
    <Switch
      title="Private messages"
      isOn={me.privateIsOn}
      whenOn="Anyone in the class can send you one message. Nothing more gets through until you say yes."
      whenOff="They're off. Nobody can write to you, and nobody is told. The chats you had come back when you turn them on."
      what="private messages"
      onSet={(isOn) => data.setPrivateMessages(isOn)}
    />
  );
}

function Emails() {
  const { setEmails } = useClassData();
  const { me } = useClassSnapshot();
  if (me.emailsOn === null || !setEmails) return null;
  return (
    <Switch
      title="Emails"
      isOn={me.emailsOn}
      whenOn="You get an email when a group forms for you, and when a meeting is set. They have no names, no messages and no topic in them. This counts for all your classes."
      whenOff="They're off in all your classes. Look in here to see if there's a group for you."
      what="emails"
      onSet={setEmails}
    />
  );
}

function Helping() {
  const { answerHelpRequest } = useClassData();
  const helping = useClassSnapshot().helping.filter(({ accepted }) => accepted);
  if (helping.length === 0 || !answerHelpRequest) return null;
  return (
    <Part title="Helping">
      <p className="mb-1">You help look after this class. You can stop any time.</p>
      <People people={helping} undo="Stop helping" onUndo={(id) => answerHelpRequest(id, false)} />
    </Part>
  );
}

function BlockedPeople() {
  const data = useClassData();
  const { blocked } = useClassSnapshot();
  return (
    <Part title="People you blocked">
      {blocked.length === 0 ? (
        <p>Nobody. To block someone, tap the three dots next to their name in a chat.</p>
      ) : (
        <People people={blocked} undo="Unblock" onUndo={(id) => data.unblockPerson(id)} />
      )}
    </Part>
  );
}
