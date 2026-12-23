import Link from "next/link";
import type { ComponentProps } from "react";

const LOOKS = {
  /** Being lost and getting help. Nothing else. */
  amber: "bg-amber text-on-amber hover:brightness-95",
  deep: "bg-deep text-white hover:brightness-125",
  pale: "bg-pale text-deep hover:brightness-95",
  white: "bg-white text-deep hover:bg-pale",
  /** Quiet choices, on blue and on white. */
  outlineOnDeep: "border-2 border-light text-white hover:border-white",
  outline: "border-2 border-seat text-deep hover:border-deep",
} as const;

export type ButtonLook = keyof typeof LOOKS;

const SHAPE =
  "inline-flex min-h-11 items-center justify-center gap-2 rounded-full px-5 py-2 text-center font-bold leading-tight " +
  "aria-disabled:cursor-default aria-disabled:opacity-60";

/**
 * `disabled` ignores the click but keeps keyboard focus where it is. A truly
 * disabled button drops focus, and it only lasts while an answer is on its way.
 */
export function Button({
  look,
  className = "",
  type = "button",
  disabled = false,
  onClick,
  ...props
}: ComponentProps<"button"> & { look: ButtonLook }) {
  return (
    <button
      type={type}
      aria-disabled={disabled || undefined}
      onClick={disabled ? (event) => event.preventDefault() : onClick}
      className={`${SHAPE} ${LOOKS[look]} ${className}`}
      {...props}
    />
  );
}

export function ButtonLink({ look, className = "", ...props }: ComponentProps<typeof Link> & { look: ButtonLook }) {
  return <Link className={`${SHAPE} ${LOOKS[look]} ${className}`} {...props} />;
}
