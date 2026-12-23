import type { Metadata } from "next";
import { ClassScreen } from "@/components/class/class-screen.tsx";

export const metadata: Metadata = {
  title: "Demo class",
  description: "Try Rowmate in a biology class with 40 simulated classmates. No account needed.",
};

/** The demo lives in the browser, so there is no server-rendered page to check for. */
export const instant = false;

export default function DemoClassPage() {
  return <ClassScreen />;
}
