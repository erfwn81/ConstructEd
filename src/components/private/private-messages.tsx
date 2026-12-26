"use client";

import { useSearchParams } from "next/navigation";
import { PrivateScreen } from "./private-screen.tsx";

/** What the address says to open: a chat, someone to write to, or the list. */
export function PrivateMessages() {
  const params = useSearchParams();
  return <PrivateScreen chatId={params.get("chat")} personId={params.get("to")} />;
}
