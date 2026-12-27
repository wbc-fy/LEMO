/**
 * ============================================================
 * 乐模 LEMO —— 改件 GLB 播放链路解析（M1-f，**服务端专用**）
 * ============================================================
 * 一个开关两条腿（2026-11-10 王睿控制台闭环后定案 cdn_auth，开关保留）：
 *   - cdn_auth：mods.lemo67.com（CDN 鉴权回源私有桶）。URL 鉴权 Type A，
 *     签名 = md5("路径-时间戳-rand-uid-主KEY")，拼成 ?auth_key=时间戳-rand-uid-签名。
 *     赢面是跨用户共享缓存（探针实证：换 auth_key 首试即 HIT）与 CDN 单价。
 *   - presigned：OSS V1 签名直连桶（oss.ts）。赢面是零配置今天就能跑。
 * 开关 = LEMO_MOD_DELIVERY（cdn_auth 才走 CDN，其余值一律 presigned）；
 *   **选了 cdn_auth 但 CDN_MODS_BASE / CDN_MODS_AUTH_KEY 没配齐 = 回落 presigned**：
 *   缺凭据的环境（本地栈、回滚镜像）不该因此 503，与 oss.ts 占位符判据同款精神。
 *
 * 本文件只能被 route handler / RSC import（node:crypto + 主 KEY 都在进程内，
 * 进客户端包等于把鉴权 KEY 发给浏览器，与 oss.ts 的 AK/SK 纪律同款）。
 *
 * 有效期不另拍数字：两条腿都用 modGlbConfig.readExpiresSec（Type A 的"鉴权有效时间"
 * 控制台已配成同值 3600，两边对齐 = 不存在"边缘还认、签名已死"的错位窗口）。
 */
import { createHash } from "node:crypto";

import { modGlbConfig } from "./config";
import { ossCreds, presignGet } from "./oss";

export type ModDeliveryVia = "cdn_auth" | "presigned";

export interface ModPlayLink {
  url: string;
  via: ModDeliveryVia;
  /** 该 URL 的失效时刻（Unix 秒） */
  expiresAt: number;
}

function clean(v: string): string {
  return v.trim().replace(/\/+$/, "");
}

/** 占位符（`<…>`）与空值同等对待 = 未配置（oss.ts / turnstile 路由同款判据） */
function configured(v: string): boolean {
  return Boolean(v) && !v.startsWith("<");
}

export function modDeliveryMode(): ModDeliveryVia {
  return process.env.LEMO_MOD_DELIVERY === "cdn_auth" ? "cdn_auth" : "presigned";
}

/**
 * Type A 签名。rand/uid 恒 "0"/"0"：我们不区分渠道与用户维度，
 * 留位只为对齐阿里云文档的四段格式（边缘按段解析，段数不对直接拒）。
 */
export function signTypeA(path: string, authKey: string, ts: number, rand = "0"): string {
  const hash = createHash("md5").update(`${path}-${ts}-${rand}-0-${authKey}`).digest("hex");
  return `${ts}-${rand}-0-${hash}`;
}

/** 键路径逐段编码，`/` 保留（与 oss.ts encodeKey 同口径；CDN 边缘按解码后路径验签） */
function encodeKey(key: string): string {
  return key
    .split("/")
    .map((seg) => encodeURIComponent(seg))
    .join("/");
}

/** 解析"这个对象键该从哪条腿取"。两条腿都不可用才返回 null（调用方降级 503） */
export function resolveModGlbUrl(key: string, ttl = Number(modGlbConfig.readExpiresSec)): ModPlayLink | null {
  const now = Math.floor(Date.now() / 1000);
  // Type A 节点仍按原时长验签，向前移动签发时间缩短剩余窗口。
  const issued = now + ttl - modGlbConfig.readExpiresSec;
  if (modDeliveryMode() === "cdn_auth") {
    const base = clean(process.env.CDN_MODS_BASE ?? "");
    const authKey = (process.env.CDN_MODS_AUTH_KEY ?? "").trim();
    if (configured(base) && configured(authKey)) {
      const path = "/" + encodeKey(key);
      return {
        url: `${base}${path}?auth_key=${signTypeA(path, authKey, issued)}`,
        via: "cdn_auth",
        expiresAt: now + ttl,
      };
    }
  }
  const creds = ossCreds();
  if (!creds) return null;
  return {
    url: presignGet(creds, key, ttl),
    via: "presigned",
    expiresAt: now + ttl,
  };
}
