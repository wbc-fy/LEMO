/** 链接行 → partId→kitIds 索引（按页富化与详情单行共用） */
export function kitIndex(linkRows: Record<string, unknown>[]): Map<string, string[]> {
  const map = new Map<string, string[]>();
  for (const r of linkRows) {
    const partId = typeof r.partId === "string" ? r.partId : "";
    const kitId = typeof r.kitId === "string" ? r.kitId : "";
    if (!partId || !kitId) continue;
    const arr = map.get(partId);
    if (arr) arr.push(kitId);
    else map.set(partId, [kitId]);
  }
  return map;
}


export function linkChanges(existing: {kitId?: unknown; id?: unknown}[], kitIds: string[]) {
  const have = new Map(existing.map(row => [String(row.kitId ?? ""), String(row.id)]));
  const want = new Set(kitIds);
  return {
    create: [...want].filter(id => !have.has(id)),
    remove: [...have].filter(([id]) => !want.has(id)).map(([, id]) => id),
  };
}
