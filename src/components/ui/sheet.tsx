"use client";

import { useEffect, useId, useLayoutEffect, useRef, type ReactNode } from "react";
import { CloseIcon } from "./icons.tsx";

/**
 * A native dialog: the browser keeps focus inside, closes it on Escape and puts
 * focus back where it was. Rises from the bottom on a phone, centered on a laptop.
 * Focus starts on the element marked `data-first-focus`, or on the close button.
 */
export function Sheet({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  // A layout effect, because its cleanup runs while the dialog is still on the
  // page. Closing it any later would not give focus back.
  useLayoutEffect(() => {
    const element = dialog.current;
    if (!element) return;
    if (!element.open) element.showModal();
    // React's autoFocus runs before the dialog is open, so it can't work here.
    element.querySelector<HTMLElement>("[data-first-focus]")?.focus();
    return () => element.close();
  }, []);

  // An iPhone's keyboard covers the page instead of shrinking it. Lift the
  // sheet by the part that is covered, so what is under the text box shows.
  useEffect(() => {
    const element = dialog.current;
    const viewport = window.visualViewport;
    if (!element || !viewport) return;
    const lift = () => {
      const covered = document.documentElement.clientHeight - viewport.height - viewport.offsetTop;
      const isKeyboard = viewport.scale === 1 && covered > 100;
      element.style.bottom = isKeyboard ? `${covered}px` : "";
      element.style.maxHeight = isKeyboard ? `${viewport.height}px` : "";
    };
    lift();
    viewport.addEventListener("resize", lift);
    viewport.addEventListener("scroll", lift);
    return () => {
      viewport.removeEventListener("resize", lift);
      viewport.removeEventListener("scroll", lift);
    };
  }, []);

  return (
    <dialog
      ref={dialog}
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => {
        if (event.target === dialog.current) onClose();
      }}
      className="surface-white m-0 mt-auto max-h-[88dvh] w-full max-w-none overflow-y-auto overscroll-contain rounded-t-sheet p-0 sm:m-auto sm:max-w-[30rem] sm:rounded-sheet"
    >
      <div className="pb-safe px-5 pt-4 sm:px-6 sm:pt-5 sm:pb-6">
        <div className="mb-3 flex items-start justify-between gap-3">
          <h2 id={titleId} className="pt-2 text-2xl leading-tight font-extrabold">
            {title}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="-mr-2 grid size-11 shrink-0 place-items-center rounded-full text-deep hover:bg-pale"
          >
            <CloseIcon />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
}

/** A refusal, in words that say what to do next. Announced as soon as it appears. */
export function Problem({ children }: { children: string | null }) {
  return (
    <div role="alert">
      {children && (
        <p className="mb-2 rounded-2xl bg-pale px-4 py-2.5 text-[15px] font-bold text-ink">{children}</p>
      )}
    </div>
  );
}
