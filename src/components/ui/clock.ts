const DAY = new Intl.DateTimeFormat("en-US", { weekday: "long", month: "long", day: "numeric" });
const TIME = new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit" });

/** "Tuesday, December 29", where the reader is. */
export function dayText(at: number): string {
  return DAY.format(at);
}

/** "3:45 pm", where the reader is. */
export function clockText(at: number): string {
  return TIME.format(at).replace(/\s/g, " ").toLowerCase();
}
