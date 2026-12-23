import type { Metadata } from "next";
import { ClassScreen } from "@/components/class/class-screen.tsx";

export const metadata: Metadata = { title: "Your class" };

/** A class opens in the browser, so there is no server-rendered page to check for. */
export const instant = false;

export default function ClassPage() {
  return <ClassScreen />;
}
