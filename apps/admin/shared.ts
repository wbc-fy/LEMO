import { requestText } from "./host/controls";

/**
 * 运营后台面板内部共享工具（批次7，仅 features/admin/ 内使用）。
 * 不放 lib/：这是 UI 层错误呈现的小工具，不是数据契约。
 */

/**
 * 错误 → 可读文本。管理后台与 C 端刻意相反：**要看到真错误**
 * （admin.ts 远程 only 抛错范式），故直接把 Error.message（含 PB
 * ClientResponse 原文）呈现给管理员，不静默降级成「操作失败」。
 */
export function errText(e: unknown): string {
  if (e instanceof Error && e.message) return e.message;
  return String(e ?? "未知错误");
}

/**
 * PB 记录级 404 判定（ClientError.status=404）。
 * ⚠️ 探针定型结论：PB 拒绝语义与直觉不同——list 规则恒假→**200 空**、
 * create 越权→**400**、record 级 update/delete/view 越权或目标不存在→**404**，
 * 均非 403。管理端删除类操作须把 404 当「目标已不存在」优雅处理
 * （从列表移除即可），而不是弹网络错误。
 */
export function isNotFound(e: unknown): boolean {
  return typeof e === "object" && e !== null && (e as { status?: unknown }).status === 404;
}

export function askReason(action: string, title: string) {
  return requestText({
    action, title: action, field: "处置原因",
    message: `「${title}」的作者会在通知和草稿箱里看到处置原因。`,
  });
}

export function loadedPage<T>(previous:{items:T[]} | null | undefined, page:number, next:{items:T[];totalItems:number;page:number}) {
  return {
    items:page === 1 ? next.items : [...(previous?.items ?? []), ...next.items],
    totalItems:next.totalItems, page:next.page, loading:false, error:"",
  };
}
