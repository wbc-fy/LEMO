import type { Announcement } from "@/lib/types";
import { requireRemote } from "./shared";
import { listRows, remoteBoot, rk } from "@/lib/api/core";
import { announcementSchema, parseRow, parseRows } from "@/lib/schemas";
import { pb } from "@/lib/pocketbase";
import type { Row } from "@/lib/api/core";

/* ---------- 公告面板 + 首页弹窗公开读 ---------- */

/** 全量公告（管理员后台列表）：-created 新在前 */
export async function listAnnouncementsAdmin(): Promise<Announcement[]> {
  await requireRemote();
  const rows = await listRows("announcements", "", "-created");
  return parseRows(announcementSchema, rows);
}

/** 发布公告（createRule = ADMIN，ANN-3 实证）；title 必填，body 选填纯文本，pinned 置顶 */
export async function publishAnnouncement(title: string, body: string, pinned: boolean): Promise<Announcement> {
  await requireRemote();
  const t = title.trim();
  if (!t) throw new Error("公告标题不能为空");
  const rec = await pb()
    .collection("announcements")
    .create({ title: t, body: body.trim(), pinned }, { requestKey: rk() });
  return (
    parseRow(announcementSchema, rec) ?? {
      id: String(rec.id),
      title: t,
      body: body.trim() || undefined,
      pinned,
    }
  );
}

/** 置顶 / 取消置顶（updateRule = ADMIN）；首页弹窗只显最新一条 pinned=true */
export async function toggleAnnouncementPin(id: string, pinned: boolean): Promise<void> {
  await requireRemote();
  await pb().collection("announcements").update(id, { pinned }, { requestKey: rk() });
}

/** 删除公告（deleteRule = ADMIN） */
export async function deleteAnnouncement(id: string): Promise<void> {
  await requireRemote();
  await pb().collection("announcements").delete(id, { requestKey: rk() });
}

/**
 * 首页弹窗公开读：最新一条 pinned=true 公告（app/page.tsx RSC 匿名取数）。
 * ⚠️ 与上述管理函数不同——**容错优先**（弹窗是首页可选增强，不可因它崩首页）：
 *   离线 / 无置顶公告 / 查询失败一律返回 null（不显弹窗）。listRule="" 公开，服务端匿名可读。
 */
export async function getActiveAnnouncement(): Promise<Announcement | null> {
  if (!(await remoteBoot())) return null;
  try {
    const row = await pb()
      .collection("announcements")
      .getFirstListItem<Row>(`pinned=true`, { sort: "-created", requestKey: rk() });
    return parseRow(announcementSchema, row);
  } catch {
    return null; // 无置顶公告（404）/ 网络异常 → 不显弹窗
  }
}
