import type { Metadata } from "next";
import { DemoGroup } from "./demo-group.tsx";

export const metadata: Metadata = { title: "Your demo group" };

/** The demo lives in the browser, so there is no server-rendered page to check for. */
export const instant = false;

export default function DemoGroupPage() {
  return <DemoGroup />;
}
