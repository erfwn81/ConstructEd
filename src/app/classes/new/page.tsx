import type { Metadata } from "next";
import { MakeClass } from "@/components/account/make-class.tsx";
import { NeedsRealClasses } from "@/components/account/not-set-up.tsx";
import { SheetPage } from "@/components/ui/sheet-page.tsx";

export const metadata: Metadata = {
  title: "Make a class",
  description: "Make a class with your school email and share its link.",
};

export default function MakeClassPage() {
  return (
    <NeedsRealClasses>
      <SheetPage width="max-w-xl" title="Make a class" intro="You get a link and a QR code to share with everyone in it.">
        <MakeClass />
      </SheetPage>
    </NeedsRealClasses>
  );
}
