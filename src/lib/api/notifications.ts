/**
 * 消息通知域（数据访问层拆分模块 4/8）。
 * 模式详见 ./index.ts 总纲；本域特有：远程通知为真实互动记录
 * （Phase 2 由服务端事件产生），与 mock 内容通知按 id 合并。
 */
import { mockNotifications } from "../mock";
import { notificationSchema, parseRows } from "../schemas";
import type { AppNotification } from "../types";
import { listRows, mergeById, mockReturn, remoteBoot, withId } from "./core";

/* ---------- 消息通知 ---------- */

/** 消息列表：远程通知（真实互动，Phase 2 由服务端事件产生）+ mock 内容通知 */
export async function getNotifications(): Promise<AppNotification[]> {
  const remote = await remoteBoot();
  if (remote) {
    try {
      const rows = await listRows("notifications", undefined, "-created");
      const mine = parseRows(notificationSchema, rows.map(withId));
      if (mine.length) return mergeById(mine, mockNotifications);
    } catch { /* 回落 mock */ }
  }
  return mockReturn(mockNotifications);
}
