/**
 * 官方机构域（数据访问层拆分模块 3/8）—— Phase 2 迁 CMS，暂留 mock。
 * 模式详见 ./index.ts 总纲；本域无远程路径（纯 mock 回落）。
 */
import { findOrgBySlug, mockOrgs } from "../mock";
import type { Organization } from "../types";
import { mockReturn } from "./core";

/* ---------- 官方分区（Phase 2 迁 CMS，暂留 mock） ---------- */

export async function getOrgs(): Promise<Organization[]> {
  return mockReturn(mockOrgs);
}

export async function getOrgBySlug(slug: string): Promise<Organization | undefined> {
  return mockReturn(findOrgBySlug(slug));
}
