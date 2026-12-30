import { modStorage, signModel } from "@/lib/server/r2";
/**
 * ============================================================
 * 乐模 LEMO —— 改件播放地址解析（M1-f）
 *   GET /api/mod-parts/play-url?partId=…&prefer=processed|original
 * ============================================================
 * 职责只有一件：**在规则允许的前提下，告诉浏览器"这个改件该播哪个对象、从哪条腿取"**。
 * 字节不过本路由（CDN/ OSS 直取），本路由也不写库。
 *
 * 可见性交给 PocketBase 规则判，不在这里复刻一份：
 *   把调用方的 Bearer 原样转交给 PB 的 records/:id（与 upload-ticket 转交验真同款
 *   思路，只是这里连"读"也一并委托）——游客只拿得到 published，作者能看自己的
 *   draft，超管全见。**规则改了这里不用改**，双真相源漂移为零。
 *
 * 播哪个键：processedKey（钩子在 upload_jobs succeeded 时回写，迁移 1794300800）
 *   优先；只有 license=original 或作者/管理员才允许回落/直取 glbKey。
 *   R-09 起 prefer=original 不再是无条件兜底：online/display 的公开侧请求原始件
 *   一律 403，没有 processed 就 404，避免 UI 隐藏按钮但 API 直取。
 *
 * 降级面（四档可区分，绝不伪装成用户过错，与 upload-ticket 同纪律）：
 *   400 = 缺 partId；401 = 登录失效（PB 原样回的）；404 = 不可见或没有可播文件；
 *   503 = 后端不可达 / 播放通道未配置（两条腿都缺凭据）。
 */
import { NextResponse } from "next/server";

import { bearerFrom, verifyBearer } from "@/lib/agent/auth";
import { apiConfig } from "@/lib/config";
import { resolveModFile, type ModAccessRole } from "@/lib/modparts/license";
import { rateLimitResponse } from "@/lib/server/rateLimit";
import { resolveModGlbUrl } from "@/lib/modDelivery";

/** RSC/服务端侧的 PocketBase 基址（容器内网优先，与 pb() 的取值式同源） */
function pbBase(): string {
  return process.env.LEMO_PB_SERVER_URL ?? apiConfig.pbUrl;
}

/** 管理员身份只认服务端实时判定（hidden 字段不能从 users 行直读；失败按非管理员处理）。 */
async function isAdminToken(token: string): Promise<boolean> {
  try {
    const res = await fetch(`${pbBase()}/api/lemo/self-flags`, {
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(3000),
    });
    if (!res.ok) return false;
    const body = (await res.json().catch(() => null)) as { isAdmin?: unknown } | null;
    return body?.isAdmin === true;
  } catch {
    return false;
  }
}

export async function GET(req: Request) {
  /* R-06/R-09：签名接口按 IP 限流；登录用户另用 uid，避免共享出口误伤。 */
  const token = bearerFrom(req);
  let limited = rateLimitResponse(req, "mod-play-url", 120, 60_000);
  if (limited) return limited;
  const sp = new URL(req.url).searchParams;
  const partId = (sp.get("partId") ?? "").trim();
  const prefer = sp.get("prefer") === "original" ? "original" : "processed";
  if (!partId) {
    return NextResponse.json({ ok: false, error: "缺少 partId" }, { status: 400 });
  }

  let uid = "";
  if (token) {
    const bearer = await verifyBearer(token);
    if (bearer.kind === "unreachable") {
      return NextResponse.json({ ok: false, error: "后端暂不可达，稍后再试" }, { status: 503 });
    }
    if (bearer.kind === "invalid") {
      return NextResponse.json({ ok: false, error: "登录状态已失效，请重新登录" }, { status: 401 });
    }
    uid = bearer.uid;
    /* 认证后再按 uid 限流：共享出口（校园网/公司 NAT）不会互相挤占，单账号也不能无限换 IP。 */
    const userLimited = rateLimitResponse(req, "mod-play-url-user", 60, 60_000, uid);
    if (userLimited) return userLimited;
  }
  let res: Response;
  try {
    res = await fetch(`${pbBase()}/api/collections/mod_parts/records/${encodeURIComponent(partId)}`, {
      cache: "no-store",
      headers: token ? { authorization: `Bearer ${token}` } : {},
      signal: AbortSignal.timeout(5000),
    });
  } catch {
    return NextResponse.json({ ok: false, error: "后端暂不可达，稍后再试" }, { status: 503 });
  }
  if (res.status === 401) {
    return NextResponse.json({ ok: false, error: "登录状态已失效，请重新登录" }, { status: 401 });
  }
  if (!res.ok) {
    // 429/5xx = 后端故障，不能折成 404 让用户读作"作品被删"（文件头四档契约）
    if (res.status === 429 || res.status >= 500) {
      return NextResponse.json({ ok: false, error: "后端暂不可达，稍后再试" }, { status: 503 });
    }
    return NextResponse.json({ ok: false, error: "改件不存在或不可见" }, { status: 404 });
  }

  const row = (await res.json().catch(() => null)) as {
    rightsReview?: string;
    rightsPaused?:boolean;
    glbKey?: string;
    processedKey?: string;
    authorId?: string;
    license?: string;
  } | null;
  if(row?.rightsPaused || row?.rightsReview)return NextResponse.json({ok:false,error:"版权复核中，暂不提供预览或下载"},{status:403});
  const glbKey = row?.glbKey ?? "";
  const parts = glbKey.split("/");
  if (!row?.authorId || parts.length !== 3 || parts[0] !== "mod-parts" ||
      parts[1] !== row.authorId || !/^[\w-]+\.(glb|stl)$/i.test(parts[2])) {
    return NextResponse.json({ ok: false, error: "没有可播放的上传文件" }, { status: 404 });
  }
  const candidate = row.processedKey ?? "";
  const prefix = glbKey.replace(/\.glb$/i, ".processed.");
  const processedKey = /\.glb$/i.test(glbKey) && candidate.startsWith(prefix) &&
    /^[\w-]+\.glb$/.test(candidate.slice(prefix.length)) ? candidate : "";

  /* R-09：原始件授权必须在服务端按 license + 角色判定，不能信任客户端的 prefer。
     online/display 的公开侧只能拿 processed；没有 processed 就诚实 404，绝不回落原始件。
     作者/管理员可取原始件（自检/运营），original 档对所有人开放。 */
  let role: ModAccessRole = "guest";
  if (uid && row.authorId === uid) role = "author";
  else if (token && (await isAdminToken(token))) role = "admin";
  const choice = resolveModFile({
    license: row.license, role, glbKey, processedKey, prefer,
  });
  if (!choice.ok) {
    if (choice.error === "forbidden") {
      return NextResponse.json(
        { ok: false, error: "该作品授权不允许下载原始件" },
        { status: 403 },
      );
    }
    return NextResponse.json(
      { ok: false, error: "该作品暂无可播放的加工件" },
      { status: 404 },
    );
  }
  const key = choice.key;
  const kind = choice.kind;

  const storage = modStorage();
  const link = storage === "oss" ? resolveModGlbUrl(key, 300) : storage && await signModel(storage, key);
  if (!link) {
    return NextResponse.json(
      { ok: false, error: "播放通道未配置（桶凭据缺失），请联系管理员" },
      { status: 503 }
    );
  }

  return NextResponse.json({ ok: true, kind, ...link }, {headers:{"Cache-Control":"private, no-store"}});
}
