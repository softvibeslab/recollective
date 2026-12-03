"use client";

import { RadioProvider } from "@/components/RadioProvider";

export default function RadioLayout({ children }: { children: React.ReactNode }) {
  return <RadioProvider>{children}</RadioProvider>;
}
