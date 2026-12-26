import type { GroupSeat } from "@/data/types.ts";

/**
 * Three or four seats side by side. The nickname is on the front of each seat
 * and the real name on the back, so all of them turn over together.
 */
export function GroupSeats({ seats }: { seats: readonly GroupSeat[] }) {
  return (
    <ul className="mx-auto flex max-w-[30rem] justify-center gap-2 sm:gap-3">
      {seats.map((seat) => {
        const notes = [seat.isMe ? "You" : null, seat.getsIt ? "Gets this" : null, ...seat.tags].filter(Boolean);
        const shown = seat.realName !== null;
        return (
          <li key={seat.identity.id} className="w-full max-w-27 min-w-0 text-center">
            <span className="sr-only">
              {[shown ? `${seat.realName}, known here as ${seat.identity.name}` : seat.identity.name, ...notes].join(", ")}
            </span>
            <div aria-hidden="true" className="relative h-19 [perspective:600px] sm:h-22 short:h-14">
              <div className="seat-turn absolute inset-0" data-shown={shown}>
                <SeatFace name={seat.identity.name} className={frontLook(seat)} />
                <SeatFace name={seat.realName ?? ""} className="bg-white text-deep" />
              </div>
            </div>
            <div aria-hidden="true" className="mt-1.5 min-h-10 text-[13px] short:min-h-5 leading-tight">
              {seat.isMe && <p className="font-bold">You</p>}
              {seat.getsIt && <p className="font-bold text-amber">Gets this</p>}
              {shown && seat.realName !== seat.identity.name && <p className="text-pale">{seat.identity.name}</p>}
              {/* Once they have names, the seats don't need more words. */}
              {!shown && <p className="line-clamp-2 text-pale short:hidden">{seat.tags.join(", ")}</p>}
            </div>
          </li>
        );
      })}
    </ul>
  );
}

function SeatFace({ name, className }: { name: string; className: string }) {
  const [first, ...rest] = name.split(" ");
  return (
    <span
      className={`seat-shape flex flex-col items-center justify-center overflow-hidden px-1 pt-1.5 leading-tight short:pt-0.5 font-extrabold wrap-anywhere ${className}`}
    >
      <span className="text-[15px]">{first}</span>
      <span className="text-[13px]">{rest.join(" ")}</span>
    </span>
  );
}

function frontLook(seat: GroupSeat): string {
  if (seat.isMe) return "bg-white text-deep";
  // Deep blue for someone who already uses their real name, light blue for a nickname.
  return seat.identity.kind === "real" ? "bg-deep text-white border-2 border-light" : "bg-light text-ink";
}
