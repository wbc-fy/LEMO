// 仅列出管理端实际消费的宿主能力，保持原实现和权限检查。
export { sharedAccount } from "@/lib/api/core/site-routing";
export { businessApi } from "@/lib/edition/business";
export { pb, persistedUserId, sessionUserId, toolPb, toolToken, toolUserId } from "@/lib/pocketbase";
export { timeoutSignal } from "@/lib/timeoutSignal";
export { domesticOrigin } from "@/lib/config";
export { confirmedBody } from "@/lib/api/core/confirm";
