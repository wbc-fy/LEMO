/**
 * 官方机构域（数据访问层拆分模块 3/8）—— 批次5① 真实化：orgs/ad_slots 集合
 * 已由迁移 1792528000 建好、1792528003 种子灌入（legacyId=mock id org1..org5/ads1）。
 * 模式：远程行优先（withId 把 legacyId 映射回 id → 与 mock 同 id，mergeById
 * 去重时远程压过 mock），mock 退居离线回落——与 notifications.ts 同款结构。
 * 读规则公开（匿名可 list）；写仅超管（CMS 内容由种子/管理端维护），前端零写入。
 */
import { findOrgBySlug, mockOrgs } from "../mock";
import { pb } from "../pocketbase";
import { orgSchema, parseRow, parseRows } from "../schemas";
import type { Organization } from "../types";
import { listRows, mergeById, mockReturn, q, remoteBoot, result, rk, withId } from "./core";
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
      // mergeById：同 id 远程行压过 mock（种子内容与 mock 同 legacyId，正常
      // 全量覆盖）；远程缺行/坏行被 parseRows 丢弃时 mock 垫底，分区不空窗
      return result(mergeById(orgs, mockOrgs), remote);
    } catch { /* 查询失败 → 回落 mock */ }
  }
  return mockReturn(mockOrgs);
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
    } catch { /* 回落 mock */ }
  }
  return mockReturn(findOrgBySlug(slug));
}
