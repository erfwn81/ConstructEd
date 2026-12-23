import type { Metadata } from "next";
import { ClassList } from "@/components/account/class-list.tsx";
import { NeedsRealClasses } from "@/components/account/not-set-up.tsx";
import { SheetPage } from "@/components/ui/sheet-page.tsx";

export const metadata: Metadata = { title: "Your classes" };

export default function ClassesPage() {
  return (
    <NeedsRealClasses>
      <SheetPage width="max-w-xl" title="Your classes">
        <ClassList />
      </SheetPage>
    </NeedsRealClasses>
  );
}
