import { isDemoSession, isLocalBackend, isServer, sessionHandle, sessionUserId } from "../../pocketbase";
import { apiConfig } from "../../config";
import { CURRENT_USER_ID } from "../../mock/users";

/* ---------- 身份：当前归属 ID（Phase 2 会话收口） ---------- */

/**
 * 当前归属 ID 的统一出口：有 PB 会话 → 真实用户 ID；mock 模式/未登录 → 演示身份 "u1"。
 * 所有"我的数据"写入（序列化器 ownerId/authorId）与按归属查询一律经此，
 * 换账号体系只此一处（原 serializeSession 注释的"唯一改动点"上移到这里）。
 */
export function currentOwnerId(): string {
  return sessionUserId() ?? CURRENT_USER_ID;
}

/** 当前会话 handle（收藏集 ownerHandle 用）；无会话回落演示 handle "suzaku" */
export function currentOwnerHandle(fallback: string): string {
  return sessionHandle() ?? fallback;
}

/**
 * mock 垫底/兜底是否放行（批次8 全站示例内容清理）：仅本地演示环境放行。
 * 判据 = 本地后端 × (RSC 无会话旁路 或 演示会话)：
 * - 生产恒 false——浏览器端 NEXT_PUBLIC_POCKETBASE_URL 与 RSC 端
 *   LEMO_PB_SERVER_URL（容器网络服务名）均非 localhost；生产 demo 壳账号
 *   登录也不放行（isLocalBackend 挡住），mock 内容不再回流生产。
 * - isServer 旁路：RSC（首页/个人主页/官方主页）读不到客户端会话，无法区分
 *   本地演示与本地真实用户 → 本地 RSC 一律放行保演示体验；生产 RSC 靠
 *   isLocalBackend()=false 天然拆除，无泄漏风险。
 * - 客户端函数（展柜/通知等 Loader 消费）：实际判据 = isLocalBackend ×
 *   isDemoSession，与 cabinet 批次3「demo 种子只对演示身份显示」先例一致。
 * 用法：pad = !remote || demoLocal() —— 「离线回落 + 本地演示」两种放行场景；
 * 生产远程分支查询失败给空真实数据（[]/undefined），不再回落 mock。
 */
export function demoLocal(): boolean {
  return isLocalBackend() && (isServer() || isDemoSession());
}


/**
 * 是否"主动 mock / 本地演示"环境（V3.1.5 搜索严格接口用）：
 * - backend=mock：显式选择 mock，属于主动 mock；
 * - demoLocal()：本机后端 + 演示会话/RSC，属于本地演示。
 * 用于区分"离线演示契约"与"真实远程模式下的启动失败"——后者在严格接口里必须抛出，
 * 不能被静默当成 mock 或空结果。
 */
export function isIntentionalMock(): boolean {
  return apiConfig.backend === "mock" || demoLocal();
}
