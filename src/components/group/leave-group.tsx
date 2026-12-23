"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { useClassData, useClassLinks } from "@/data/class-data-context.tsx";
import { useAction } from "@/data/use-action.ts";
import { Button } from "../ui/button.tsx";
import { Problem, Sheet } from "../ui/sheet.tsx";

export function LeaveGroup({ groupId }: { groupId: string }) {
  const data = useClassData();
  const links = useClassLinks();
  const router = useRouter();
  const [isAsking, setIsAsking] = useState(false);
  const { busy, problem, run } = useAction();

  return (
    <>
      <button
        type="button"
        aria-haspopup="dialog"
        onClick={() => setIsAsking(true)}
        className="-mr-2 inline-flex min-h-11 items-center rounded-full px-3 text-[15px] font-bold hover:underline"
      >
        Leave
      </button>
      {isAsking && (
        <Sheet title="Leave this group?" onClose={() => setIsAsking(false)}>
          <p className="mb-5">
            The others keep the group and its chat. You won&apos;t be able to come back to this one, but you can always
            get a new group.
          </p>
          <Problem>{problem}</Problem>
          <div className="flex flex-wrap gap-2">
            <Button
              look="deep"
              className="min-h-12 flex-1"
              disabled={busy}
              onClick={async () => {
                if (await run(() => data.leaveGroup(groupId))) router.push(links.class);
              }}
            >
              Leave the group
            </Button>
            <Button look="outline" className="min-h-12 flex-1" disabled={busy} onClick={() => setIsAsking(false)}>
              Stay
            </Button>
          </div>
        </Sheet>
      )}
    </>
  );
}
