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
import { normalizeHttpsUrl } from "./externalUrl";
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

/**
 * 归一化一条店铺外链输入。
 * - 空链接、超长、http 明文、其他协议 → 明确中文错误；
 * - 只写了域名/路径 → 自动补 `https://`（这是最常见的输入形态）；
 * - 通过后返回 trim 过的平台、链接与备注。
 */
export function normalizeShopInput(draft: ShopDraft): ShopCheck {
  const label = (draft.label ?? "").trim();
  if (label.length > SHOP_LABEL_MAX) return { ok: false, error: `备注最多 ${SHOP_LABEL_MAX} 个字` };
  const check = normalizeHttpsUrl(draft.url, {
    max: SHOP_URL_MAX,
    emptyText: "请填写店铺链接",
    schemeText: "只支持 https:// 开头的店铺链接",
  });
  if (!check.ok) return check;
  return { ok: true, value: { platform: draft.platform, url: check.url, label } };
}
