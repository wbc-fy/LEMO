import "server-only";
import { pages, publicBase } from "./master.server";

// 只认管理员登记的 kits.legacyId。普通索引不保证唯一，必须查完整批，不能取第一条。
// 已存在的主键优先，重号不转向。只返回当前主键，不复制任何照片、历史行情或关联。
export async function legacyTargets(ids: string[], signal: AbortSignal) {
  const unique = [...new Set(ids.filter(id => /^[a-zA-Z0-9_-]{1,64}$/.test(id)))];
  const targets = new Map<string, { id: string; updated: string }>();
  // 长会话按批查询，一次恢复共用一个截止时间，避免生成过长的筛选条件。
  for (let i = 0; i < unique.length; i += 32) {
    const batch = await resolveBatch(new Set(unique.slice(i, i + 32)), signal);
    for (const [key, target] of batch) targets.set(key, target);
  }
  return targets;
}

async function resolveBatch(requested: Set<string>, signal: AbortSignal) {
  const targets = new Map<string, { id: string; updated: string }>();
  const match = [...requested].map(id => '(id="' + id + '" || legacyId="' + id + '")');
  const rows = await pages(publicBase(), "kits", "id,updated,legacyId", match.join(" || "), signal);
  const occupied = new Set(rows.map(row => row.id));
  for (const { legacyId, id, updated } of rows) {
    if (!requested.has(legacyId) || occupied.has(legacyId)) continue;
    if (targets.has(legacyId)) {
      targets.delete(legacyId);
      occupied.add(legacyId);
    } else targets.set(legacyId, { id, updated });
  }
  return targets;
}
