import type { Metadata } from "next";
import { Suspense } from "react";
import { EmailsOff } from "@/components/account/emails-off.tsx";
import { NeedsRealClasses } from "@/components/account/not-set-up.tsx";
import { Working } from "@/components/account/sign-in.tsx";
import { SheetPage } from "@/components/ui/sheet-page.tsx";

export const metadata: Metadata = {
  title: "Turn emails off",
  // The address holds a key that belongs to one person.
  robots: { index: false },
  referrer: "no-referrer",
};

export default function EmailsOffPage() {
  return (
    <NeedsRealClasses>
      <SheetPage width="max-w-xl" title="Turn emails off">
        <Suspense fallback={<Working>One moment</Working>}>
          <EmailsOff />
        </Suspense>
      </SheetPage>
    </NeedsRealClasses>
  );
}
