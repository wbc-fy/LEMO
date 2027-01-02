import type { Row } from "@lemo/api-client/records";

export function aggregateDesignerCounts(rows: { authorId?: unknown }[]): Map<string, number> {
  const map = new Map<string, number>();
  for (const row of rows) {
    const id = typeof row.authorId === "string" ? row.authorId : "";
    if (!id) continue;
    map.set(id, (map.get(id) ?? 0) + 1);
  }
  return map;
}

export function matchDesignerKeyword(designer: { name: string; handle: string }, keyword: string): boolean {
  const kw = keyword.trim().toLowerCase();
  if (!kw) return true;
  return designer.name.toLowerCase().includes(kw) || designer.handle.toLowerCase().includes(kw);
}

/** 远端 published 行 → 按作者分组（作品按创建时间倒序，便于取代表作与最近时间） */
export function groupWorksByAuthor(rows: Row[]): Map<string, { count: number; lastAt: string; rows: Row[] }> {
  const byAuthor = new Map<string, { count: number; lastAt: string; rows: Row[] }>();
  const sorted = [...rows].sort((a, b) => String(b.created ?? "").localeCompare(String(a.created ?? "")));
  for (const row of sorted) {
    const authorId = typeof row.authorId === "string" ? row.authorId : "";
    if (!authorId) continue;
    const entry = byAuthor.get(authorId) ?? { count: 0, lastAt: "", rows: [] };
    entry.count += 1;
    if (!entry.lastAt) entry.lastAt = String(row.created ?? "");
    if (entry.rows.length < 3) entry.rows.push(row);
    byAuthor.set(authorId, entry);
  }
  return byAuthor;
}
