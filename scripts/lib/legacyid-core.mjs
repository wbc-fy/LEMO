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
 * 分页期间元数据校验（每页调用，rows 尚未并入）：
 *   - items 必须是数组；
 *   - totalItems / totalPages / page 必须是非负安全整数；
 *   - 翻页期间 totalItems 不得变化；
 *   - page 不得越过 totalPages。
 * 返回 null 表示通过，否则返回错误文案。
 */
export function checkPageMeta({ collection, items, totalItems, totalPages, page, firstTotalItems }) {
  if (!Array.isArray(items)) return `${collection} items 不是数组`;
  if (!Number.isSafeInteger(totalItems) || totalItems < 0) return `${collection} totalItems 无效`;
  if (!Number.isSafeInteger(totalPages) || totalPages < 0) return `${collection} totalPages 无效`;
  if (!Number.isSafeInteger(page) || page < 1) return `${collection} page 无效`;
  if (page > totalPages && totalPages > 0) return `${collection} page ${page} 越过 totalPages ${totalPages}`;
  if (firstTotalItems != null && totalItems !== firstTotalItems) {
    return `${collection} 分页期间总数变化（${firstTotalItems}→${totalItems}）`;
  }
  if (items.length > 0 && page === totalPages && items.length > 500) {
    return `${collection} 末页行数异常（>500）`;
  }
  return null;
}

/**
 * 最终完整性校验（读完所有页后调用）：
 *   - 累计行数必须等于 totalItems；
 *   - 记录 id 必须存在且跨页唯一（防止服务端分页重复/漏行）。
 * 与“翻页期间总数变化”分开，避免第二页把 rows=[] 传进最终检查导致必然失败。
 */
export function checkFinalRows({ collection, rows, totalItems }) {
  if (!Array.isArray(rows)) return `${collection} rows 不是数组`;
  if (!Number.isSafeInteger(totalItems) || totalItems < 0) return `${collection} totalItems 无效`;
  if (rows.length !== totalItems) {
    return `${collection} 分页不完整：读取 ${rows.length} 行，服务器报告 ${totalItems} 行`;
  }
  const seen = new Set();
  for (const row of rows) {
    const id = row && typeof row.id === "string" ? row.id : "";
    if (!id) return `${collection} 存在缺少记录 id 的行`;
    if (seen.has(id)) return `${collection} 记录 id 重复：${id}`;
    seen.add(id);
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
