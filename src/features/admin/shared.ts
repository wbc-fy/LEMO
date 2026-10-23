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

/**
 * 处置原因输入（必填）。巡查面板与稿件处置面板共用，故放这里而不是各写一份。
 * 用 window.prompt 而非自建弹层：后台的二次确认本来就是 window.confirm，同一套原生
 * 对话框语义一致，不为一个输入框引入 Sheet/Modal。
 * 返回 null = 取消，或点了确定却没填（由 onEmpty 告知"不能为空"）；否则返回已 trim 的原因。
 * 服务端 admin.moderatePost 有同款必填闸门兜底——这里只是把失败提前到点确定那一刻。
 */
export function askReason(noun: string, title: string, onEmpty: () => void): string | null {
  const input = window.prompt(
    `${noun}「${title}」\n\n请填写处置原因（作者会在通知和草稿箱里看到它）：`
  );
  if (input === null) return null;
  const reason = input.trim();
  if (!reason) {
    onEmpty();
    return null;
  }
  return reason;
}
