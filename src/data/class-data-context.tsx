"use client";

import { createContext, use, useState, useSyncExternalStore, type ReactNode } from "react";
import type { ClassData, ClassLinks, ClassSnapshot } from "./types.ts";

const ClassDataContext = createContext<{ data: ClassData; links: ClassLinks } | null>(null);

export function ClassDataProvider(props: { data: ClassData; links: ClassLinks; children: ReactNode }) {
  const { data, links, children } = props;
  const [value] = useState({ data, links });
  return <ClassDataContext value={value}>{children}</ClassDataContext>;
}

function useClassContext() {
  const value = use(ClassDataContext);
  if (!value) throw new Error("This screen needs a ClassDataProvider around it");
  return value;
}

export function useClassData(): ClassData {
  return useClassContext().data;
}

export function useClassLinks(): ClassLinks {
  return useClassContext().links;
}

export function useClassSnapshot(): ClassSnapshot {
  const data = useClassData();
  return useSyncExternalStore(data.subscribe, data.getSnapshot, data.getSnapshot);
}
