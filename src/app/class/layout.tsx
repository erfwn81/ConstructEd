import { Suspense, type ReactNode } from "react";
import { NeedsRealClasses } from "@/components/account/not-set-up.tsx";
import { ClassFrame, ClassLoading } from "@/components/class/class-frame.tsx";

export default function ClassLayout({ children }: { children: ReactNode }) {
  return (
    <NeedsRealClasses>
      <Suspense fallback={<ClassLoading />}>
        <ClassFrame>{children}</ClassFrame>
      </Suspense>
    </NeedsRealClasses>
  );
}
