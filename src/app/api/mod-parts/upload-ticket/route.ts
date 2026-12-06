/** 浏览器直传入口：向 PB 验证用户并原子预留件数和字节，再签发限时 OSS 表单。 */
import { NextResponse } from "next/server";

import { apiConfig, featureFlags, modGlbConfig, modModelContentType, modModelExt } from "@/lib/config";
import { buildModKey, ossCreds, signUploadForm } from "@/lib/oss";
import { uploadTicketSchema } from "@/lib/schemas";
import { rateLimitResponse } from "@/lib/server/rateLimit";

/** RSC/服务端侧的 PocketBase 基址（容器内网优先，与 pb() 的取值式同源） */
function pbBase(): string {
  return process.env.LEMO_PB_SERVER_URL ?? apiConfig.pbUrl;
}

/**
 * 把 Bearer token 交给 PocketBase 验真。三种结局分开返回——
 * "token 不对"（401，用户的锅）与"后端连不上"（503，运维的锅）绝不能共用一个值，
 * 共用就等于把服务端故障报成用户登录问题（turnstile 路由 500 那次同款误诊面）。
 * 用 fetch 而不是 pb() SDK：pb() 是进程级单例、服务端那份故意不带用户会话
 * （防 SSR 跨请求污染，pocketbase.ts:82 注释在案），这里要验的是**别人的** token。
 */
type BearerResult = { kind: "ok"; uid: string } | { kind: "invalid" } | { kind: "unreachable" };

async function verifyBearer(token: string): Promise<BearerResult> {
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

export async function POST(req: Request) {
  const limited = rateLimitResponse(req, "mod-upload-ticket", 20, 60_000);
  if (limited) return limited;
  if (!featureFlags.modPartsUpload) {
    return NextResponse.json({ ok: false, error: "上传通道未开放" }, { status: 503 });
  }

  const authHeader = req.headers.get("authorization") ?? "";
  const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
  if (!token) {
    return NextResponse.json({ ok: false, error: "请先登录" }, { status: 401 });
  }

  const bearer = await verifyBearer(token);
  if (bearer.kind === "unreachable") {
    return NextResponse.json({ ok: false, error: "后端暂不可达，稍后再试" }, { status: 503 });
  }
  if (bearer.kind === "invalid") {
    return NextResponse.json({ ok: false, error: "登录状态已失效，请重新登录" }, { status: 401 });
  }
  const uid = bearer.uid;

  const parsed = uploadTicketSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ ok: false, error: "请求参数不对" }, { status: 400 });
  }

  const name = parsed.data.fileName.trim();
  const contentType = modModelContentType(name);
  const ext = modModelExt(name);
  if (!contentType || !ext) {
    return NextResponse.json(
      { ok: false, error: "只接受 .glb / .stl 单文件（.glb 自包含不带外部贴图；.stl 纯几何、平台不加工直播原始件）" },
      { status: 400 }
    );
  }
  if (parsed.data.size > modGlbConfig.maxBytes) {
    return NextResponse.json(
      {
        ok: false,
        error: `文件超过 ${Math.floor(modGlbConfig.maxBytes / 1024 / 1024)}MB 上限`,
      },
      { status: 400 }
    );
  }

  const creds = ossCreds();
  if (!creds) {
    return NextResponse.json(
      { ok: false, error: "上传通道未配置（桶凭据缺失），请联系管理员" },
      { status: 503 }
    );
  }

  // 原子占位成功后才签发；数据库不可用时不产生有效票据。
  let reservation: Response;
  try {
    reservation = await fetch(`${pbBase()}/api/collections/upload_reservations/records`, {
      method: "POST", headers: { Authorization: authHeader, "Content-Type": "application/json" },
      body: JSON.stringify({
        ownerId: uid, bytes: parsed.data.size, ext: ext.slice(1), targetPartId: parsed.data.partId,
      }),
      signal: AbortSignal.timeout(5000),
    });
  } catch {
    return NextResponse.json({ ok: false, error: "配额服务不可用，请稍后重试" }, { status: 503 });
  }
  if (!reservation.ok) {
    const rejected = reservation.status === 400;
    const error = parsed.data.partId ? "无法补传，请检查作品状态与上传容量" : "无法预留上传额度，请检查件数和容量";
    return NextResponse.json({ ok: false, error: rejected ? error : "配额服务暂不可用" }, { status: rejected ? 400 : 503 });
  }
  const row = await reservation.json().catch(() => null);
  if (!row || typeof row.id !== "string" || !/^[a-zA-Z0-9]+$/.test(row.id)) {
    return NextResponse.json({ ok: false, error: "未取得上传登记" }, { status: 503 });
  }
  const key = buildModKey(uid, "ticket-" + row.id, ext);
  return NextResponse.json({ ok: true, ...signUploadForm(creds, key, contentType, parsed.data.size) });
}
