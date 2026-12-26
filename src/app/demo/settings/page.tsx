import type { Metadata } from "next";
import { SettingsScreen } from "@/components/settings/settings-screen.tsx";

export const metadata: Metadata = { title: "Demo settings" };

export default function DemoSettingsPage() {
  return <SettingsScreen />;
}
