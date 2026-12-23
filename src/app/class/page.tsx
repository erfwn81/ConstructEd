import type { Metadata } from "next";
import { ClassScreen } from "@/components/class/class-screen.tsx";

export const metadata: Metadata = { title: "Your class" };

export default function ClassPage() {
  return <ClassScreen />;
}
