import type { Metadata } from "next";
import { ClassGroup } from "./class-group.tsx";

export const metadata: Metadata = { title: "Your group" };

export default function ClassGroupPage() {
  return <ClassGroup />;
}
