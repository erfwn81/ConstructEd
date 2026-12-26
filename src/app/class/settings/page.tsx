import type { Metadata } from "next";
import { LookingAfterTheClass } from "@/components/settings/looking-after.tsx";
import { SettingsScreen } from "@/components/settings/settings-screen.tsx";

export const metadata: Metadata = { title: "Class settings" };

export default function ClassSettingsPage() {
  return (
    <SettingsScreen>
      <LookingAfterTheClass />
    </SettingsScreen>
  );
}
