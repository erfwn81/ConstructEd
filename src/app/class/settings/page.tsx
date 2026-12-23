import type { Metadata } from "next";
import { SettingsScreen } from "@/components/class/settings-screen.tsx";

export const metadata: Metadata = { title: "Class settings" };

/** A class opens in the browser, so there is no server-rendered page to check for. */
export const instant = false;

export default function ClassSettingsPage() {
  return <SettingsScreen />;
}
