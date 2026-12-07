/**
 * 官方机构域（数据访问层拆分模块 3/8）—— 批次5① 真实化：orgs/ad_slots 集合
 * 已由迁移 1792528000 建好、1792528003 种子灌入（legacyId=mock id org1..org5/ads1）。
 * 模式：远程行优先（withId 把 legacyId 映射回 id → 与 mock 同 id，mergeById
 * 去重时远程压过 mock），mock 退居离线回落/本地演示（批次8 demoLocal 门控：
 * 生产远程只出真实行，查询失败给空结果诚实展示）——与 notifications.ts 同款结构。
 * 读规则公开（匿名可 list）；写仅超管（CMS 内容由种子/管理端维护），前端零写入。
 */
import { findOrgBySlug, mockOrgs } from "../mock/orgs";
import { pb, sessionUserId } from "../pocketbase";
import { orgSchema, parseRow, parseRows } from "../schemas";
import type { Organization } from "../types";
import { demoLocal, listRows, mergeById, mockReturn, q, remoteBoot, result, rk, withId } from "./core";
import type { Row } from "./core";

/* 广场广告位（ad_slots 集合）的查询在 posts.ts getPlazaFeed 内联——广告只随
   广场流消费，且域文件间禁止互 import（防循环规则②），不设独立导出。 */

/* ---------- 官方分区（批次5①：远程 CMS 优先，mock 离线回落） ---------- */

export async function getOrgs(): Promise<Organization[]> {
  const remote = await remoteBoot();
  if (remote) {
    try {
      const rows = await listRows("orgs", "", "created");
      const orgs = parseRows(orgSchema, rows.map(withId));
      // 批次8：mock 垫底仅本地演示放行——生产远程只出真实组织行
      //（示例组织由 DB 种子行治理，/_/ 删行即真消失，不再露出代码副本）
      return result(mergeById(orgs, demoLocal() ? mockOrgs : []), remote);
    } catch {
      // 批次8：生产查询失败 → 空列表（诚实）；本地演示落到下方 mock 回落
      if (!demoLocal()) return [];
    }
  }
  return mockReturn(mockOrgs); // 离线回落 / 本地演示查询失败
}

export async function getOrgBySlug(slug: string): Promise<Organization | undefined> {
  const remote = await remoteBoot();
  if (remote) {
    try {
      const row = await pb()
        .collection("orgs")
        .getFirstListItem<Row>(`slug=${q(slug)}`, { requestKey: rk() })
        .catch(() => null);
      if (row) {
        const parsed = parseRow(orgSchema, withId(row));
        if (parsed) return parsed;
      }
    } catch { /* 查询失败 → 走下方门控 */ }
    // 批次8：生产远程无此 slug/查询失败 → undefined（official/[slug] 页 notFound 404）
    if (!demoLocal()) return undefined;
  }
  return mockReturn(findOrgBySlug(slug)); // 离线回落 / 本地演示
}

/* ---------- B6 人工认领（M3）：用户申请 → 管理员核验（org_claims + 钩子联动 orgs） ---------- */

/** 我对某组织的认领申请（最新一条）；无 = null */
export async function getMyOrgClaim(orgId: string): Promise<{ id: string; status: string } | null> {
  const me = sessionUserId();
  if (!me || !(await remoteBoot())) return null;
  try {
    const rows = await listRows("org_claims", `orgId=${q(orgId)} && userId=${q(me)}`, "-created");
    const r = rows[0];
    return r ? { id: String(r.id), status: String(r.status ?? "pending") } : null;
  } catch {
    return null;
  }
}

/** 提交认领申请（登录本人；同组织同人 pending 去重由钩子 400） */
export async function submitOrgClaim(orgId: string, note: string): Promise<{ ok: boolean; error?: string }> {
  const me = sessionUserId();
  if (!me) return { ok: false, error: "请先登录后再申请认领" };
  if (!(await remoteBoot())) return { ok: false, error: "离线模式无法提交认领申请" };
  try {
    await pb().collection("org_claims").create({ orgId, userId: me, note: note.slice(0, 200), status: "pending" });
    return { ok: true };
  } catch (err) {
    const msg = (err as { response?: { message?: string } })?.response?.message ?? (err as { message?: string })?.message ?? "";
    return { ok: false, error: msg.includes("认领申请") ? msg : "提交失败，请稍后重试" };
  }
}
