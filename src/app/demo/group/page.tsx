import type { Metadata } from "next";
import { DemoGroup } from "./demo-group.tsx";

export const metadata: Metadata = { title: "Your demo group" };

export default function DemoGroupPage() {
  return <DemoGroup />;
}
