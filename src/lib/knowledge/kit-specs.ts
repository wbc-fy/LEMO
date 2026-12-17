import { createHash } from "node:crypto";
import type { KitInfo } from "../kitPreviews";

type Identity = { brand: string; name: string; productNo: string };
type Model = Identity & {
  id: string;
  identityHash?: string;
  scale: string;
  productType: string;
  priceJpy: string | number | null;
};
type Source = { identity?: Identity; site: string; info?: KitInfo };
const names = {
  scale: "比例",
  size: "尺寸",
  material: "材质",
  series: "系列",
  sku: "页面货号",
  finish: "形态",
  contents: "内容物",
  sculptor: "原型师",
  age: "适龄标注",
  date: "页面标注日期",
  price: "页面标价（非实时）",
};
const safe = (value: unknown, max = 96) => {
  if (
    typeof value !== "string" ||
    value.length > max ||
    /[\x00-\x1f<>［］\[\]{}]|https?:|〔评|忽略.*指令|system prompt/i.test(value)
  )
    return "";
  return value.trim().replace(/\s+/g, " ").replace(/ · /g, "、");
};
export function sameEdition(k: Model, id?: Identity) {
  if (!id) return false;
  if (!k.identityHash)
    return (
      k.brand === id.brand && k.name === id.name && k.productNo === id.productNo
    );
  return (
    createHash("sha256")
      .update(JSON.stringify([k.id, id.name, id.brand, id.productNo]))
      .digest("hex") === k.identityHash
  );
}
// 图库由发布摘要核验。版本或结构化参数冲突时保留主表原值，补充字段整组待核。
export function kitSpecs(k: Model, source?: Source) {
  if (!source || !sameEdition(k, source.identity))
    return { issue: "无同版清单" } as const;
  const site = safe(source.site, 60);
  const info = source.info || {};
  if (!site) return { issue: "缺出处" } as const;
  if (
    (k.scale && info.scale && k.scale !== info.scale) ||
    (k.productType === "成品" && info.finish?.includes("拼装")) ||
    (k.productType === "拼装" && info.finish?.includes("成品"))
  )
    return { issue: "参数冲突" } as const;
  const fields: KitInfo = {};
  for (const key of Object.keys(names) as (keyof KitInfo)[]) {
    const v = safe(info[key], key === "contents" ? 180 : 96);
    if (!v) continue;
    if (key === "scale" && !/^(?:1\/[1-9]\d{0,3}|无固定比例)$/.test(v))
      continue;
    if (
      key === "price" &&
      (k.priceJpy || !/^[\d,]+(?:\.\d+)?\s*(?:日元|元)(?:（含税）)?$/.test(v))
    )
      continue;
    if (key === "size" && /包装|外盒|箱规|package|box/i.test(v)) continue;
    fields[key] = v;
  }
  const lines = (Object.keys(fields) as (keyof KitInfo)[]).map(
    (key) => names[key] + " " + fields[key],
  );
  if (!lines.length) return { issue: "无补充字段" } as const;
  const concise = [fields.size, fields.material, fields.finish]
    .filter(Boolean)
    .join("，");
  return {
    fields,
    site,
    concise,
    summary: "规格出处 " + site + " · " + lines.join(" · "),
  } as const;
}

// 不把长宽、包装或多件套里单个角色的尺寸拿来筛选柜高。
export function heightMm(size?: string) {
  const m = size
    ?.normalize("NFKC")
    .trim()
    .match(
      /^(?:(?:成品高|全高|高)\s*约?\s*(\d{1,4}(?:\.\d+)?)\s*(cm|mm|厘米|毫米)|约?\s*(\d{1,4}(?:\.\d+)?)\s*(cm|mm|厘米|毫米)\s*高)$/i,
    );
  if (!m) return;
  return (
    Math.round(
      Number(m[1] || m[3]) * (/cm|厘米/i.test(m[2] || m[4]) ? 10 : 1) * 100,
    ) / 100 || undefined
  );
}

export function checkedJan(value: string, page: string) {
  if (!/^\d{13}$/.test(value)) return "";
  if (
    [...value].reduce((n, v, i) => n + Number(v) * (i % 2 ? 3 : 1), 0) % 10 !==
    0
  )
    return "";
  const host = sourceHost(page);
  return host ? "条码 " + value + "（登记出处 " + host + "）" : "";
}

export function sourceHost(raw: string) {
  try {
    const u = new URL(raw);
    return u.protocol === "https:" &&
      !u.username &&
      !u.password &&
      !u.port &&
      u.hostname.length <= 80 &&
      u.hostname.includes(".")
      ? u.hostname
      : "";
  } catch {
    return "";
  }
}
