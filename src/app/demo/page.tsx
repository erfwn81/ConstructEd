import type { Metadata } from "next";
import { ClassScreen } from "@/components/class/class-screen.tsx";

export const metadata: Metadata = {
  title: "Demo class",
  description: "Try Rowmate in a biology class with 40 simulated classmates. No account needed.",
};

export default function DemoClassPage() {
  return <ClassScreen />;
}
