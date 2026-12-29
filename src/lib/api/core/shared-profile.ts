import { q } from "@lemo/api-client/records";
import { pb, sessionUserId, toolPb, toolPublic, toolToken, toolUserId } from "../../pocketbase";
import type { Row } from "./records";

// 国内公开资料是展示来源。仅精确查询唯一 handle；站点关联编号不能用作国内 users 主键。
const publicFields = "id,handle,name,bio,avatar,avatarStyle,cover,verified,official";
export const profileFields = publicFields + ",gender,region";
export async function publicProfile(handle: string) {
  if (!/^[a-z0-9_]{3,20}$/.test(handle)) return;
  const page = await toolPublic().collection("users").getList<Row>(1, 2, {
    fields: publicFields, filter: "handle=" + q(handle), requestKey: null, cache: "no-store", redirect: "error",
    credentials: "omit",
  });
  const row = page.items[0];
  if (page.totalItems !== 1 || page.items.length !== 1 || row?.handle !== handle || typeof row.id !== "string" ||
      !/^[a-z0-9]{15}$/.test(row.id)) return;
  return row;
}

export function publicFile(id: unknown, file: unknown, thumb = false) {
  if (typeof id !== "string" || !/^[a-z0-9]{15}$/.test(id) ||
      typeof file !== "string" || !/^[a-zA-Z0-9_-][a-zA-Z0-9_.-]{0,240}$/.test(file)) return "";
  return toolPublic().files.getURL({ collectionName: "users", id }, file,
    thumb && !/\.(gif|webp)$/i.test(file) ? { thumb: "192x192" } : undefined);
}

// 原站资料的用户可写 JSON 不得伪造跨账号文件定位、外链或特权。只从真实文件列派生。
export function profileRow(row: Row, siteId: string): Row {
  const style = row.avatarStyle as Record<string, unknown> | undefined;
  return {
    id: siteId, handle: row.handle, name: row.name, bio: row.bio, gender: row.gender, region: row.region,
    verified: row.verified === true, official: row.official === true,
    avatarStyle: { gradient: style?.gradient, emoji: style?.emoji,
      sourceAvatar: row.avatar ? { id: row.id, file: row.avatar } : undefined },
  };
}

export function profileAccount(expected?: string) {
  const site = sessionUserId(), owner = toolUserId(), token = toolToken(), local = pb().authStore.token;
  const client = toolPb();
  if (!site || !owner || !token || !local || (expected !== undefined && site !== expected))
    throw Error("登录状态已变化，请重新打开编辑资料。");
  function check(row?: Row) {
    if (sessionUserId() !== site || pb().authStore.token !== local || toolUserId() !== owner ||
        toolToken() !== token || (row !== undefined && row.id !== owner)) throw Error("登录状态已变化，请刷新资料。");
  }
  return { site, owner, client, check };
}
