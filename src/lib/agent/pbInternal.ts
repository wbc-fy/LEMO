import "server-only";

import type PocketBase from "pocketbase";

/**
 * 给服务端自己的 PocketBase 客户端补内部凭证头。
 *
 * 只读取服务端 env 的 `LEMO_INTERNAL_SECRET`，不来自请求；浏览器拿不到该值。
 * 用于：
 * - chat 路由写入 citations（agent-citations.pb.js 只放行带内部头的可信写入）；
 * - history 路由读取 hidden 的 citations 原始字段（onRecordEnrich 仅对内部头 + 本人恢复）。
 *
 * 未配置 secret 时保持原样（本地可依赖 LEMO_INTERNAL_ALLOW_OPEN=1；生产必须配 secret）。
 */
export function attachInternalKey(pb: PocketBase): void {
  const secret = process.env.LEMO_INTERNAL_SECRET ?? "";
  if (!secret) return;
  pb.beforeSend = (url, options) => {
    options.headers = { ...(options.headers ?? {}), "X-Lemo-Internal-Key": secret };
    return { url, options };
  };
}
