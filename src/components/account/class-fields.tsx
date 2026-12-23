import type { ClassDetails } from "@/data/types.ts";
import { LinesField, TextField } from "../ui/text-field.tsx";

/** A class's details while someone edits them. The lists are text with one thing on each line. */
export type DetailsDraft = Record<keyof ClassDetails, string>;

export function toDraft(details: ClassDetails): DetailsDraft {
  return { ...details, endings: details.endings.join("\n"), places: details.places.join("\n") };
}

export function fromDraft(draft: DetailsDraft): ClassDetails {
  return { ...draft, endings: draft.endings.split("\n"), places: draft.places.split("\n") };
}

export function ClassFields({ draft, onChange }: { draft: DetailsDraft; onChange: (draft: DetailsDraft) => void }) {
  const change = (key: keyof DetailsDraft) => (value: string) => onChange({ ...draft, [key]: value });
  return (
    <div className="space-y-5">
      <TextField
        label="Class name"
        hint='Such as "Biology 101, section 2".'
        autoComplete="off"
        maxLength={80}
        value={draft.name}
        onChange={(event) => change("name")(event.target.value)}
      />
      <TextField
        label="Room (optional)"
        autoComplete="off"
        maxLength={60}
        value={draft.room}
        onChange={(event) => change("room")(event.target.value)}
      />
      <TextField
        label="When it meets (optional)"
        hint='Such as "Tue and Thu, 9:30 am".'
        autoComplete="off"
        maxLength={60}
        value={draft.meets}
        onChange={(event) => change("meets")(event.target.value)}
      />
      <LinesField
        label="Email endings that can join"
        hint="Put each one on its own line. Addresses anyone can get, such as gmail.com, won't work."
        lines={draft.endings}
        onChange={change("endings")}
      />
    </div>
  );
}
