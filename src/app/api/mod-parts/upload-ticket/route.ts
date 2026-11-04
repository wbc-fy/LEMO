/**
 * ============================================================
 * 乐模 LEMO —— 改件文件直传票据（M1-c）
 *   POST /api/mod-parts/upload-ticket
 * ============================================================
 * 职责只有一件：**验明申请人，然后给他的那一个键签发一张限时可写 URL**。
 * 文件字节不经过本路由（直传 OSS），本路由也不写库——建 mod_parts 行与状态流转是
 * M1-e 上传表单的事，任务入队是 M1-d worker 的事。
 *
 * 身份从哪来（这条是整张设计里唯一不能省的一步）：
 *   浏览器带着自己的 PocketBase token 过来，本路由**把它转交给 PocketBase 验真**
 *   （auth-refresh），uid 只取 PocketBase 响应里的 record.id。
 *   ⚠ 绝不能用「客户端传来的 uid」或「客户端传来的 authorId」——那等于把签名通道
 *   开放成"谁都能往别人前缀下写文件"。src/lib/pocketbase.ts 的 sessionUserId()
 *   在这里也用不了：那是浏览器侧读 localStorage 的函数，route handler 里没有会话。
 *
 * 降级面（三档，全部可区分，绝不伪装成用户过错）：
 *   503 = 桶凭据未配置 / PocketBase 不可达（服务端故障，运维的锅）
 *   401 = token 缺失或验不过（要登录）
 *   400 = 文件不是 .glb / 超过体积上限（用户的锅，文案给具体数字）
 *   与 turnstile 路由同款判据：占位符 `<…>` 等同未配置。
 *
 * 已知未收口（明写不装）：本路由没有频率限制。签发一张 URL 的成本是几次 HMAC，
 * 登录用户可无限索取（每次只拿到自己前缀下的新键，写不到别人那里，也不产生费用——
 * 费用在真正 PUT 之后才发生）。等 M1-e 表单上线时按"一人一投稿"收口，不在这里凭猜测先建闸门。
 */
import { randomUUID } from "node:crypto";

import { NextResponse } from "next/server";

import { apiConfig, featureFlags, modGlbConfig } from "@/lib/config";
import { buildGlbKey, ossCreds, presignPut } from "@/lib/oss";
import { uploadTicketSchema } from "@/lib/schemas";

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
  if (!res.ok) return { kind: "invalid" };
  const body = (await res.json().catch(() => null)) as { record?: { id?: string } } | null;
  const uid = body?.record?.id;
  return typeof uid === "string" && uid ? { kind: "ok", uid } : { kind: "invalid" };
}

export async function POST(req: Request) {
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
  if (!/\.glb$/i.test(name)) {
    return NextResponse.json(
      { ok: false, error: "只接受 .glb 文件（自包含单文件，不带外部贴图）" },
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

  // 键名用服务端随机 id：客户端连"文件叫什么"都影响不到最终对象键
  const key = buildGlbKey(uid, randomUUID().replace(/-/g, ""));
  const ticket = presignPut(creds, key);

  return NextResponse.json({
    ok: true,
    key: ticket.key,
    uploadUrl: ticket.uploadUrl,
    expiresAt: ticket.expiresAt,
    contentType: ticket.contentType,
  });
}
