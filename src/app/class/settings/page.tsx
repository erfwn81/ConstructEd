import type { Metadata } from "next";
import { SettingsScreen } from "@/components/class/settings-screen.tsx";

export const metadata: Metadata = { title: "Class settings" };

export default function ClassSettingsPage() {
  return <SettingsScreen />;
}
