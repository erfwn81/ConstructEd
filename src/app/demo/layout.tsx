import { Suspense, type ReactNode } from "react";
import { DemoFrame, DemoLoading } from "@/components/demo/demo-frame.tsx";

export default function DemoLayout({ children }: { children: ReactNode }) {
  return (
    <Suspense fallback={<DemoLoading />}>
      <DemoFrame>{children}</DemoFrame>
    </Suspense>
  );
}
