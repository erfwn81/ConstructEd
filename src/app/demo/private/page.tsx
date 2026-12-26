import type { Metadata } from "next";
import { PrivateMessages } from "@/components/private/private-messages.tsx";

export const metadata: Metadata = { title: "Demo private messages" };

export default function PrivateMessagesPage() {
  return <PrivateMessages />;
}
