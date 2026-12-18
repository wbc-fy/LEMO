/**
 * 设计师店铺外链的输入归一化与校验（/me/shops 与发布页共用）。
 *
 * **权威在服务端**：`backend/pb_hooks/shopsguard.pb.js` 的 https + authority 白名单
 * 才是唯一放行者（直连 API 可以绕过任何前端校验）。这里实现同一口径的体验层：
 * 尽早给中文提示、把「忘了写 https://」补全，避免用户提交后才吃 400。
 *
 * 服务端 JSVM 没有 WHATWG `URL`（LESSONS §八 58），所以两边都按同一套字符串规则
 * 手工解析 authority；本文件只是把它提前到输入时执行，规则必须保持同步。
 */
import type { ShopPlatform } from "./types";

export interface ShopDraft {
  platform: ShopPlatform;
  url: string;
  label: string;
}

export interface ShopInputValue {
  platform: ShopPlatform;
  url: string;
  label: string;
}

export type ShopCheck = { ok: true; value: ShopInputValue } | { ok: false; error: string };

export const SHOP_URL_MAX = 500;
export const SHOP_LABEL_MAX = 40;

/** authority 白名单：非空、无 userinfo、无空白/反斜杠、端口纯数字（与 shopsguard 同款）。 */
function authorityOk(url: string): boolean {
  const rest = url.slice("https://".length);
  const cut = rest.search(/[\/?#]/);
  const authority = cut === -1 ? rest : rest.slice(0, cut);
  if (!authority || /[\/?#@\\\s]/.test(authority)) return false;
  const colon = authority.lastIndexOf(":");
  if (colon === -1) return true;
  const host = authority.slice(0, colon);
  const port = authority.slice(colon + 1);
  return host.length > 0 && /^[0-9]{1,5}$/.test(port) && authority.indexOf(":") === colon;
}

/**
 * 归一化一条店铺外链输入。
 * - 空链接、超长、http 明文、其他协议 → 明确中文错误；
 * - 只写了域名/路径 → 自动补 `https://`（这是最常见的输入形态）；
 * - 通过后返回 trim 过的平台、链接与备注。
 */
export function normalizeShopInput(draft: ShopDraft): ShopCheck {
  const label = (draft.label ?? "").trim();
  if (label.length > SHOP_LABEL_MAX) return { ok: false, error: `备注最多 ${SHOP_LABEL_MAX} 个字` };
  let url = (draft.url ?? "").trim();
  if (!url) return { ok: false, error: "请填写店铺链接" };
  if (url.length > SHOP_URL_MAX) return { ok: false, error: `链接最长 ${SHOP_URL_MAX} 个字符` };
  if (/^http:\/\//i.test(url)) return { ok: false, error: "链接必须是 https://（http 明文不支持）" };
  if (/^[a-z][a-z0-9+.-]*:/i.test(url) && !/^https:\/\//i.test(url)) {
    return { ok: false, error: "只支持 https:// 开头的店铺链接" };
  }
  if (!/^https:\/\//i.test(url)) url = "https://" + url;
  if (!authorityOk(url)) return { ok: false, error: "链接格式不对：需要 https:// 加一个完整域名" };
  return { ok: true, value: { platform: draft.platform, url, label } };
}
