"use client";

import { useCallback, useRef } from "react";

/**
 * Many buttons here go away once they have done their job, and the browser then
 * drops keyboard focus to the top of the page. This hands it to the area around
 * them instead, or to `target` inside it, so the next Tab carries on from the
 * same place.
 *
 * Spread the result on the area whose buttons come and go.
 */
export function useKeepFocus<T extends HTMLElement>(target?: string) {
  const hasFocus = useRef(false);

  const ref = useCallback(
    (area: T | null) => {
      if (!area) return;
      // Watching the page itself, because a button can go away without the
      // component around it being drawn again.
      const observer = new MutationObserver(() => {
        if (!hasFocus.current || document.activeElement !== document.body) return;
        const next = (target && area.querySelector<HTMLElement>(target)) || area;
        if (!next.hasAttribute("tabindex")) {
          // Only while it has focus. Otherwise every click inside would land on it.
          next.tabIndex = -1;
          next.addEventListener("blur", () => next.removeAttribute("tabindex"), { once: true });
        }
        next.focus({ preventScroll: true });
      });
      observer.observe(area, { childList: true, subtree: true });
      return () => observer.disconnect();
    },
    [target],
  );

  return {
    ref,
    // React keeps quiet about focus that is lost because it removed something.
    onFocus: () => {
      hasFocus.current = true;
    },
    onBlur: () => {
      hasFocus.current = false;
    },
  };
}
