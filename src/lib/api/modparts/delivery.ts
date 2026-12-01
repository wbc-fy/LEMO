import { pb, persistedToken } from "../../pocketbase";
import { apiConfig } from "../../config";

/* ---------- M1-f 播放地址（详情页预览器消费） ----------
 * 走自家 Next 路由而不是浏览器直连 PB 拼 URL：签名字节（OSS AK / CDN 鉴权 KEY）
 * 只在服务端进程内（modDelivery.ts 头注），浏览器拿到的永远是成品限时 URL。
 * Bearer 有就带（作者看自己的 draft），没有就是游客口径——可见性由 PB 规则判。 */
export interface ModPlayLink {
  url: string;
  via: "cdn_auth" | "presigned";
  expiresAt: number;
  /** processed=加工件（DRACO），original=原始件；播放端按它决定要不要兜底重试 */
  kind: "processed" | "original";
}

export async function fetchModPlayUrl(
  partId: string,
  prefer: "processed" | "original",
  intent: "preview" | "download" = "preview"
): Promise<{ ok: true; link: ModPlayLink } | { ok: false; error: string }> {
  // 首挂载 effect 里 store 可能未水合（AsyncAuthStore 异步）→ 落盘 token 兜底
  const token = pb().authStore.token || persistedToken();
  const qs = `?partId=${encodeURIComponent(partId)}&prefer=${prefer}${intent === "download" ? "&intent=download" : ""}`;
  try {
    const res = await fetch(`/api/mod-parts/play-url${qs}`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    const body = (await res.json().catch(() => null)) as
      | ({ ok: true } & ModPlayLink)
      | { ok: false; error?: string }
      | null;
    if (body && body.ok === true) {
      const { ok, ...link } = body;
      void ok;
      return { ok: true, link };
    }
    return { ok: false, error: body?.error || "预览通道暂不可用" };
  } catch {
    return { ok: false, error: "预览通道暂不可用" };
  }
}

/* ---------- M1-h 事件信标与量级（D2/D3） ----------
   信标 fire-and-forget：计数丢了可接受（D2 不反刷、不承诺完整），但绝不能阻塞主操作、
   不能向调用方抛错；keepalive 保证跳转/下载导航后信标仍发出。 */
export function reportModEvent(
  partId: string,
  kind: "jump" | "download" | "experience_open" | "experience",
  link?: string
): void {
  try {
    fetch(`${apiConfig.pbUrl}/api/lemo/mod-events`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ partId, kind, link: link || "" }),
      keepalive: true,
    }).catch(() => {});
  } catch { /* 信标是装饰，失败静默 */ }
}

/* D3 量级：玩家侧冷启动期藏数字、达阈值只显量级；失败=藏（本就该藏） */
export async function fetchModMagnitudes(partId: string): Promise<{ jump: string; download: string }> {
  try {
    const res = await fetch(`${apiConfig.pbUrl}/api/lemo/mod-magnitude?partId=${encodeURIComponent(partId)}`);
    const body = await res.json().catch(() => null);
    if (body && body.ok && body.magnitudes) {
      return { jump: String(body.magnitudes.jump || ""), download: String(body.magnitudes.download || "") };
    }
  } catch { /* 同上 */ }
  return { jump: "", download: "" };
}
