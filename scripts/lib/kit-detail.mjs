import { createHash } from "node:crypto";
const clean = (s) =>
  s
    .replace(/<[^>]*>/g, "")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, " ")
    .normalize("NFKC")
    .replace(/\s+/g, " ")
    .trim();
export function signature(k) {
  return createHash("sha256")
    .update(
      JSON.stringify([
        k.id,
        k.name,
        k.brand,
        k.productNo || "",
        k.sourceUrl,
        k.updated,
      ]),
    )
    .digest("hex");
}
export function parseDetail(k, html) {
  const title = html.match(
    /<h1 class="product-title[^"]*">([\s\S]*?)<\/h1>/,
  )?.[1];
  if (
    !title ||
    clean(title) !== clean(k.name) ||
    !html.includes('<link rel="canonical" href="' + k.sourceUrl + '">')
  )
    return { issue: "标题或链接待核" };
  const table = Object.fromEntries(
    [
      ...html.matchAll(
        /<dt[^>]*product-specifications__term[^>]*>([^<]+)<\/dt>\s*<dd[^>]*>([\s\S]*?)<\/dd>/g,
      ),
    ].map((m) => [m[1].trim(), clean(m[2])]),
  );
  if (!/^kotobukiya$/i.test(table.Manufacturer || ""))
    return { issue: table.Manufacturer ? "制造商不一致" : "缺制造商" };
  const info = {};
  if (/^1\/[1-9]\d{0,3}$/.test(table.Scale)) info.scale = table.Scale;
  if (table.Scale === "NON") info.scale = "无固定比例";
  if (/^[A-Z0-9-]{3,24}$/i.test(table.SKU)) info.sku = table.SKU;
  const m = table.Size?.match(
    /^(?:approx\.?\s*)?(\d{1,4}(?:\.\d+)?)\s*mm\s*(tall|long|wide)$/i,
  );
  if (m)
    info.size =
      { tall: "高", long: "长", wide: "宽" }[m[2].toLowerCase()] +
      "约 " +
      m[1] +
      " mm";
  if (
    /^(?:ABS|PE|PVC|PS|POM|PC|PP|PA|PMMA|PET|TPR|PU|TPE|Metal|Steel|Iron|Acrylic|Magnet)(?:[・、, /]+(?:ABS|PE|PVC|PS|POM|PC|PP|PA|PMMA|PET|TPR|PU|TPE|Metal|Steel|Iron|Acrylic|Magnet))*$/i.test(
      table.Material,
    )
  )
    info.material = table.Material.replace(/[・、, /]+/g, "、");
  if (k.productNo && info.sku && k.productNo !== info.sku)
    return { issue: "货号待核" };
  if (k.scale && info.scale && k.scale !== info.scale)
    return { issue: "比例待核" };
  return Object.keys(info).length ? { info } : { issue: "无可用规格" };
}
