"use client";

import { renderMarkdown } from "@/lib/markdown";

export function MarkdownView({ text }: { text: string }) {
  return <div className="md" dangerouslySetInnerHTML={{ __html: renderMarkdown(text || "_Sin notas todavía._") }} />;
}
