/**
 * 改件授权档（R-09）——服务端与 UI 共用的纯判定。
 *
 * 产品语义：
 *   - original：可下载原始件；
 *   - display：只允许展示/加工件，原图原模型不给公开下载；
 *   - online：仅在线体验，公开侧不提供下载；
 *   - 作者/管理员是运营/自检角色，可以取原始件；
 *   - 未知/空授权按 online 处理（fail-closed，不能把未知当最宽松）。
 */
import type { ModPartLicense } from "@/lib/types";

export type ModAccessRole = "guest" | "author" | "admin";

export function isKnownLicense(value: unknown): value is ModPartLicense {
  return value === "online" || value === "display" || value === "original";
}

/** 原始件是否对该角色开放。 */
export function canUseOriginal(license: unknown, role: ModAccessRole): boolean {
  if (role === "author" || role === "admin") return true;
  return license === "original";
}

/** 公开侧是否有任何可下载/可播放的加工件（仅用于文案/按钮，不替代服务端判定）。 */
export function hasPublicProcessed(processedKey: string): boolean {
  return Boolean(processedKey);
}
