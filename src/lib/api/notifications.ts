/**
 * 消息通知域（数据访问层拆分模块 4/8）—— 批次4 起通知为服务端事实：
 *   - 行由 pb_hooks 生成（interactions.pb.js 点赞/收藏、notifier.pb.js 评论/关注），
 *     客户端零写入（create/update/delete 规则仅超管，见迁移 1792441601）；
 *   - 读取按 ownerId=当前会话过滤（服务端 list 规则同款隔离，双保险），
 *     登出/匿名查询会被规则拒绝（403）→ 生产给空列表诚实展示（批次8），
 *     离线/本地演示回落 mock 内容；
 *   - realtime 订阅（subscribeNotifications，批次5③ 三 action：create 追加 /
 *     update 聚合刷新 / delete 撤回移除）→ 通知页免刷新实时反映。
 * ⚠️ 本域函数只应在客户端调用（会话在 localStorage，RSC 读不到——通知页
 *   已改"RSC 壳 + 客户端 Loader"，照 CabinetLoader 先例）。
 * 模式详见 ./index.ts 总纲。
 */
import { mockNotifications } from "../mock";
import { pb, sessionUserId } from "../pocketbase";
import { notificationSchema, parseRow, parseRows } from "../schemas";
import type { AppNotification } from "../types";
import {
  currentOwnerId,
  demoLocal,
  listRows,
  mergeById,
  mockReturn,
  q,
  remoteBoot,
  rk,
  withId,
} from "./core";
import type { Row } from "./core";

/* ---------- 消息通知 ---------- */

/**
 * 消息列表：远程真实通知（服务端钩子产生，按 ownerId 过滤本人）。
 * mock 内容垫底仅离线回落/本地演示放行（批次8：mock 行无 ownerId，仅演示
 * 展示用）；生产登出态/规则拒绝 → 空列表诚实展示，UI 层走登录引导。
 */
export async function getNotifications(): Promise<AppNotification[]> {
  const remote = await remoteBoot();
  if (remote) {
    try {
      const rows = await listRows(
        "notifications",
        `ownerId=${q(currentOwnerId())}`,
        "-created"
      );
      const mine = parseRows(notificationSchema, rows.map(withId));
      // 批次8：mock 垫底仅本地演示放行——生产只出真实钩子行
      return mergeById(mine, demoLocal() ? mockNotifications : []);
    } catch {
      // 403（登出态被规则拒）/网络失败：生产 → 空列表（诚实）；本地演示落 mock 回落
      if (!demoLocal()) return [];
    }
  }
  return mockReturn(mockNotifications); // 离线回落 / 本地演示
}

/* ---------- realtime 订阅（批次4） ---------- */

/** 通知 realtime 事件（批次5③：三 action——create 新增 / update 聚合刷新 / delete 撤回） */
export type NotificationEvent = {
  action: "create" | "update" | "delete";
  item: AppNotification;
};

/**
 * 订阅本人通知变更（NotificationsLoader 挂载期调用，返回解除函数供卸载清理）。
 * 仅"远程 + 已登录"有意义：list 规则 @request.auth.id != '' && ownerId=@request.auth.id，
 * 匿名会话收不到任何广播；filter 显式带 ownerId 属双保险。
 * 广播行经 notificationSchema 校验 + withId（srv_<源行id> legacyId → id），坏行丢弃；
 * 去重在 UI 侧按 id（乐观 prepend 与广播重复时跳过）。
 *
 * 批次5③ 放行三种 action（原仅 create）：
 *   - create：新通知（首次点赞/关注/评论）→ UI prepend；
 *   - update：聚合刷新（同人反复点赞/取关再关注 → 服务端刷新既有行 time/文案，
 *     钩子 e.app.save 触发）→ UI 按 id 替换并置顶；
 *   - delete：撤回（取消点赞/收藏、取关、删评论 → 服务端删通知行，PB delete
 *     事件携带最后已知 record）→ UI 按 id 移除。
 */
export async function subscribeNotifications(
  onEvent: (evt: NotificationEvent) => void
): Promise<() => void> {
  const noop = () => {};
  if (!(await remoteBoot()) || !sessionUserId()) return noop;
  try {
    return await pb()
      .collection("notifications")
      .subscribe(
        "*",
        (e) => {
          if (e.action !== "create" && e.action !== "update" && e.action !== "delete") return;
          const parsed = parseRow(notificationSchema, withId(e.record as unknown as Row));
          if (parsed) onEvent({ action: e.action, item: parsed });
        },
        { filter: `ownerId=${q(currentOwnerId())}`, requestKey: rk() }
      );
  } catch {
    return noop; // 订阅失败：页面仍显示已拉取列表，只是无实时更新
  }
}
