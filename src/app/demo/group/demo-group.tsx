"use client";

import { useSearchParams } from "next/navigation";
import { GroupScreen } from "@/components/group/group-screen.tsx";

export function DemoGroup() {
  return <GroupScreen groupId={useSearchParams().get("id")} />;
}
