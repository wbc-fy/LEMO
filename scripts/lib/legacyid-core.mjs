/**
 * R-15 只读诊断核心：按集合找非空 legacyId 的重复组。
 * 输入 snapshot = { collections: { [name]: [{ id, legacyId }] } }；不写任何数据。
 */
export function analyzeLegacyIds(snapshot) {
  const collections = snapshot?.collections ?? {};
  const groups = [];
  let totalRows = 0;
  let totalDuplicates = 0;
  for (const [collection, rows] of Object.entries(collections)) {
    const byId = new Map();
    for (const row of Array.isArray(rows) ? rows : []) {
      totalRows += 1;
      const legacyId = typeof row?.legacyId === "string" ? row.legacyId : "";
      if (!legacyId) continue;
      const list = byId.get(legacyId) ?? [];
      list.push(String(row.id ?? ""));
      byId.set(legacyId, list);
    }
    for (const [legacyId, ids] of byId) {
      if (ids.length > 1) {
        totalDuplicates += ids.length;
        groups.push({ collection, legacyId, ids });
      }
    }
  }
  groups.sort((a, b) => a.collection.localeCompare(b.collection) || a.legacyId.localeCompare(b.legacyId));
  return {
    summary: { collections: Object.keys(collections).length, rows: totalRows, duplicateGroups: groups.length, duplicateRows: totalDuplicates },
    groups,
  };
}

/**
 * 分页完整性校验：脚本每集合读完必须满足 rows.length === totalItems，
 * 且翻页期间 totalItems 不得变化（否则诊断可能漏行/重复行）。
 * 返回 null 表示通过，否则返回错误文案。
 */
export function checkPaginationComplete({ collection, rows, totalItems, firstTotalItems }) {
  if (firstTotalItems != null && totalItems !== firstTotalItems) {
    return `${collection} 分页期间总数变化（${firstTotalItems}→${totalItems}）`;
  }
  if (!Number.isSafeInteger(totalItems) || totalItems < 0) {
    return `${collection} totalItems 无效`;
  }
  if (rows.length !== totalItems) {
    return `${collection} 分页不完整：读取 ${rows.length} 行，服务器报告 ${totalItems} 行`;
  }
  return null;
}

export function formatLegacyReport(report) {
  const lines = [];
  lines.push("legacyId 只读诊断（不修改任何数据）");
  lines.push(`  集合 ${report.summary.collections} · 行 ${report.summary.rows} · 重复组 ${report.summary.duplicateGroups} · 重复行 ${report.summary.duplicateRows}`);
  for (const group of report.groups) {
    lines.push(`  [${group.collection}] legacyId=${JSON.stringify(group.legacyId)} → ${group.ids.length} 行: ${group.ids.join(", ")}`);
    if (group.references) {
      lines.push("    关联计数：" + Object.entries(group.references).map(([k, v]) => `${k}=${v == null ? "读取失败" : v}`).join(" · "));
    }
  }
  if (!report.groups.length) lines.push("  ✓ 未发现重复 legacyId");
  return lines.join("\n");
}
