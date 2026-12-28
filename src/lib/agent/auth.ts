import "server-only";

import { apiConfig } from "@/lib/config";

/** RSC/服务端侧 PocketBase 基址（容器内网优先，与 pb() 取值式同源） */
export function pbBase(): string {
  return process.env.LEMO_PB_SERVER_URL ?? apiConfig.pbUrl;
}

export type BearerResult = { kind: "ok"; uid: string } | { kind: "invalid" } | { kind: "unreachable" };

/**
 * 国际版委托凭证只核对身份，不能刷新或换取常规登录凭证。普通账号沿用原验真流程。
 * token 不对(401) / 后端连不上(503) 绝不共用一个值（upload-ticket 同款教义）。
 * 用 fetch 而非 pb() 单例：服务端单例故意不带用户会话，防 SSR 跨请求污染。
 */
export async function verifyBearer(token: string): Promise<BearerResult> {
  const path = token.startsWith("lweb_") ? "/api/lemo/international/identity" : "/api/collections/users/auth-refresh";
  let res: Response;
  try {
    res = await fetch(pbBase() + path, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(5000),
    });
  } catch {
    return { kind: "unreachable" };
  }
  if (res.status >= 500 || res.status === 429) return { kind: "unreachable" };
  if (!res.ok) return { kind: "invalid" };
  const body = (await res.json().catch(() => null)) as { record?: { id?: string } } | null;
  const uid = body?.record?.id;
  return typeof uid === "string" && uid ? { kind: "ok", uid } : { kind: "invalid" };
}

export function bearerFrom(req: Request): string {
  const h = req.headers.get("authorization") ?? "";
  return h.startsWith("Bearer ") ? h.slice(7).trim() : "";
}
