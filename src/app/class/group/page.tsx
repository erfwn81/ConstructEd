import type { Metadata } from "next";
import { ClassGroup } from "./class-group.tsx";

export const metadata: Metadata = { title: "Your group" };

/** A class opens in the browser, so there is no server-rendered page to check for. */
export const instant = false;

export default function ClassGroupPage() {
  return <ClassGroup />;
}
