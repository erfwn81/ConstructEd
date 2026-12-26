"use client";

import { useMemo, useRef, useState, type ReactNode } from "react";
import { encode } from "uqr";
import { useClassSnapshot } from "@/data/class-data-context.tsx";
import { Button, type ButtonLook } from "../ui/button.tsx";
import { Sheet } from "../ui/sheet.tsx";

/** Opens the class link and its QR code. Not there in the demo, which nobody else can join. */
export function ShareButton({ look, className, children }: { look: ButtonLook; className?: string; children: ReactNode }) {
  const { shareLink, course } = useClassSnapshot();
  const [isOpen, setIsOpen] = useState(false);
  if (shareLink === null) return null;
  return (
    <>
      <Button look={look} className={className} aria-haspopup="dialog" onClick={() => setIsOpen(true)}>
        {children}
      </Button>
      {isOpen && (
        <Sheet title={`Share ${course.name}`} onClose={() => setIsOpen(false)}>
          <p className="mb-4">Classmates open this link, confirm their school email and pick a name.</p>
          <ClassLink link={shareLink} />
        </Sheet>
      )}
    </>
  );
}

export function ClassLink({ link }: { link: string }) {
  return (
    <div>
      <CopyLink link={link} label="Class link" copied="Copied. Paste it in your class group or an email." />
      <QrCode text={link} />
      <p className="mt-1 text-center text-[15px]">Or let them scan this with a phone camera.</p>
    </div>
  );
}

/** A link to look at, copy or hand to the phone's own share sheet. */
export function CopyLink({ link, label, copied }: { link: string; label: string; copied: string }) {
  const [note, setNote] = useState("");
  const box = useRef<HTMLInputElement>(null);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link);
      setNote(copied);
    } catch {
      // Some browsers only copy what is selected.
      box.current?.select();
      setNote("Copy the selected link.");
    }
  };

  return (
    <div>
      <div className="mt-2 flex gap-2">
        <input
          ref={box}
          readOnly
          aria-label={label}
          value={link}
          onFocus={(event) => event.target.select()}
          className="h-12 min-w-0 flex-1 rounded-full border-2 border-seat bg-white px-5 text-[15px] text-ink"
        />
        <Button look="deep" className="min-h-12" onClick={copy}>
          Copy
        </Button>
        {"share" in navigator && (
          <Button
            look="pale"
            className="min-h-12"
            // Closing the phone's own share sheet counts as an error, and isn't one.
            onClick={() => void navigator.share({ url: link }).catch(() => {})}
          >
            Send
          </Button>
        )}
      </div>
      <p role="status" className="mt-2 min-h-6 text-[15px]">
        {note}
      </p>
    </div>
  );
}

function QrCode({ text }: { text: string }) {
  const { size, path } = useMemo(() => {
    const { data, size } = encode(text);
    const dark = data.flatMap((row, y) => row.flatMap((isDark, x) => (isDark ? `M${x} ${y}h1v1h-1z` : [])));
    return { size, path: dark.join("") };
  }, [text]);
  return (
    <svg
      viewBox={`0 0 ${size} ${size}`}
      role="img"
      aria-label="QR code with the class link"
      shapeRendering="crispEdges"
      className="mx-auto block w-full max-w-60 bg-white"
    >
      <path d={path} className="fill-deep" />
    </svg>
  );
}
