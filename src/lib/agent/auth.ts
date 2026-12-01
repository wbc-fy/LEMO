import "server-only";

import { apiConfig } from "@/lib/config";

/** RSC/服务端侧 PocketBase 基址（容器内网优先，与 pb() 取值式同源） */
export function pbBase(): string {
  return process.env.LEMO_PB_SERVER_URL ?? apiConfig.pbUrl;
}

export type BearerResult = { kind: "ok"; uid: string } | { kind: "invalid" } | { kind: "unreachable" };

/**
 * 把 Bearer token 交给 PocketBase 验真（auth-refresh）。三种结局分开：
 * token 不对(401) / 后端连不上(503) 绝不共用一个值（upload-ticket 同款教义）。
 * 用 fetch 而非 pb() 单例：服务端单例故意不带用户会话，防 SSR 跨请求污染。
 */
export async function verifyBearer(token: string): Promise<BearerResult> {
  let res: Response;
  try {
    res = await fetch(`${pbBase()}/api/collections/users/auth-refresh`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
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