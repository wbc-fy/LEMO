/**
 * ============================================================
 * PocketBase 客户端与会话管理（M2 后端接入）
 * ============================================================
 * - 单实例 SDK；通过 /api/health 自动探测远程可用性：
 *     可用 → 远程模式（用户数据走服务器）；
 *     不可用 → 调用方回落 mock / localStorage（弱网/离线不崩溃，§09.2）。
 * - 本地开发演示账号自动登录（backend/setup.mjs 创建）；
 *   正式版将 ensureSession 替换为真实注册/登录流程即可，
 *   页面与组件层零改动（仍只调用 api.ts）。
 */
import PocketBase from "pocketbase";
import { apiConfig } from "./config";

let client: PocketBase | null = null;
let health = false;

export function isServer(): boolean {
  return typeof window === "undefined";
}

/** SDK 单实例 */
export function pb(): PocketBase {
  if (!client) client = new PocketBase(apiConfig.pbUrl);
  return client;
}

/**
 * 探测远程可用性。只缓存"可达"结果；不可达时每次都重新探测
 * （localhost 拒连是毫秒级的），这样后端晚启动也能自动切入远程模式。
 * backend=mock 恒 false，backend=pocketbase 恒 true。
 */
export async function remoteAvailable(force = false): Promise<boolean> {
  if (apiConfig.backend === "mock") return false;
  if (apiConfig.backend === "pocketbase") return true;
  if (!force && health === true) return true;
  try {
    const res = await fetch(`${apiConfig.pbUrl}/api/health`, { cache: "no-store" });
    health = res.ok;
  } catch {
    health = false;
  }
  return health;
}

/** 确保已登录（演示账号）；返回用户 ID，失败返回 null */
export async function ensureSession(): Promise<string | null> {
  const p = pb();
  if (p.authStore.isValid) return (p.authStore.record?.id as string) ?? null;
  try {
    const auth = await p
      .collection("users")
      .authWithPassword(apiConfig.demoEmail, apiConfig.demoPassword);
    return auth.record.id;
  } catch {
    return null;
  }
}

/** 当前登录用户 ID（未登录/未初始化返回 null） */
export function sessionUserId(): string | null {
  return client && client.authStore.isValid ? (client.authStore.record?.id as string) ?? null : null;
}

/** 当前登录用户 handle（收藏集等按 handle 查询的数据匹配用） */
export function sessionHandle(): string | null {
  if (!client?.authStore.isValid) return null;
  const rec = client.authStore.record as { handle?: string } | undefined;
  return rec?.handle ?? null;
}
