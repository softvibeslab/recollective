function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** Render mínimo y seguro: escapa HTML y solo admite títulos, listas y párrafos. */
export function renderMarkdown(source: string): string {
  const lines = source.replace(/\r\n/g, "\n").split("\n");
  const out: string[] = [];
  let list: string[] | null = null;
  const flush = () => {
    if (!list) return;
    out.push(`<ul>${list.join("")}</ul>`);
    list = null;
  };
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) {
      flush();
      continue;
    }
    const item = /^[-*]\s+(.+)$/.exec(trimmed);
    if (item) {
      list ??= [];
      list.push(`<li>${inline(item[1])}</li>`);
      continue;
    }
    flush();
    const h3 = /^###\s+(.+)$/.exec(trimmed);
    const h2 = /^##\s+(.+)$/.exec(trimmed);
    const h1 = /^#\s+(.+)$/.exec(trimmed);
    if (h1) out.push(`<h2>${inline(h1[1])}</h2>`);
    else if (h2) out.push(`<h3>${inline(h2[1])}</h3>`);
    else if (h3) out.push(`<h4>${inline(h3[1])}</h4>`);
    else out.push(`<p>${inline(trimmed)}</p>`);
  }
  flush();
  return out.join("");
}

function inline(text: string): string {
  return escapeHtml(text)
    .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
    .replace(/`(.+?)`/g, "<code>$1</code>");
}
