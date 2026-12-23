import { useId, type ComponentProps, type ReactNode } from "react";

const BOX = "w-full border-2 border-seat bg-white px-5 text-ink";

type FieldProps = { label: string; hint?: ReactNode };

/** A label, one line to type in, and a hint when the label isn't enough. */
export function TextField({ label, hint, className = "", ...props }: ComponentProps<"input"> & FieldProps) {
  const id = useId();
  return (
    <Field id={id} label={label} hint={hint} className={className}>
      <input id={id} type="text" aria-describedby={hint ? `${id}-hint` : undefined} className={`h-13 rounded-full ${BOX}`} {...props} />
    </Field>
  );
}

/** The same for a short list, with one thing on each line. */
export function LinesField({
  label,
  hint,
  lines,
  onChange,
  className = "",
}: FieldProps & { lines: string; onChange: (lines: string) => void; className?: string }) {
  const id = useId();
  return (
    <Field id={id} label={label} hint={hint} className={className}>
      <textarea
        id={id}
        rows={2}
        autoCapitalize="none"
        aria-describedby={hint ? `${id}-hint` : undefined}
        value={lines}
        onChange={(event) => onChange(event.target.value)}
        className={`resize-none rounded-[26px] py-3 [field-sizing:content] ${BOX}`}
      />
    </Field>
  );
}

function Field({ id, label, hint, className, children }: FieldProps & { id: string; className: string; children: ReactNode }) {
  return (
    <div className={className}>
      <label htmlFor={id} className="mb-1.5 block font-bold">
        {label}
      </label>
      {children}
      {hint && (
        <p id={`${id}-hint`} className="mt-1.5 text-[15px] leading-snug">
          {hint}
        </p>
      )}
    </div>
  );
}
