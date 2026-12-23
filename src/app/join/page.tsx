import type { Metadata } from "next";
import { Suspense } from "react";
import { JoinClass, JoinLoading } from "@/components/account/join-class.tsx";
import { NeedsRealClasses } from "@/components/account/not-set-up.tsx";

export const metadata: Metadata = {
  title: "Join a class",
  description: "Confirm your school email, pick a nickname and take a seat.",
};

export default function JoinPage() {
  return (
    <NeedsRealClasses>
      <Suspense fallback={<JoinLoading />}>
        <JoinClass />
      </Suspense>
    </NeedsRealClasses>
  );
}
