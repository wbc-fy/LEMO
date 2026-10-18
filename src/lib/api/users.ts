/**
 * 用户域（数据访问层拆分模块 2/8）—— Phase 2 接真实账号体系，暂留 mock。
 * 模式详见 ./index.ts 总纲；本域特有：演示身份 CURRENT_USER_ID 的统一出口
 * 设在此处（分层收口），Phase 2 换会话 ID 时消费方零改动。
 */
import { CURRENT_USER_ID, findUserByHandle, findUserById, mockUsers } from "../mock";
import type { User } from "../types";
import { mockReturn } from "./core";

/* ---------- 用户（Phase 2 接真实账号体系，暂留 mock） ---------- */

/** 演示身份统一出口：页面与组件不得直连 mock（分层收口）；Phase 2 接真实账号后此处换会话 ID，消费方零改动 */
export { CURRENT_USER_ID } from "../mock";

/** 当前登录用户（演示身份固定为 mock u1；正式版换成会话接口） */
export async function getCurrentUser(): Promise<User> {
  const user = findUserById(CURRENT_USER_ID);
  if (!user) throw new Error("当前用户不存在（mock 数据异常）");
  return mockReturn(user);
}

export async function getUserByHandle(handle: string): Promise<User | undefined> {
  return mockReturn(findUserByHandle(handle));
}

/** 首页侧边栏"活跃玩家"：按关注者数取前 N 位（正式版由后端按活跃度计算） */
export async function getFeaturedUsers(limit = 5): Promise<User[]> {
  const sorted = [...mockUsers].sort(
    (a, b) => (b.stats?.followers ?? 0) - (a.stats?.followers ?? 0)
  );
  return mockReturn(sorted.slice(0, Math.max(1, limit)));
}
