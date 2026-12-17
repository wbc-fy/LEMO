import { hash } from "./kit-palette.mjs";
const clean = (s) =>
  s
    .normalize("NFKC")
    .toLowerCase()
    .replace(/&amp;/g, "&")
    .replace(/[^\p{L}\p{N}]/gu, "");
export function channel(k) {
  if (
    k.brand === "藏玩阁" &&
    /^https:\/\/www\.cangtoys\.com\/products\/[\w-]+\.html$/.test(k.page)
  )
    return "藏玩阁";
  if (
    k.brand === "INART" &&
    /^https:\/\/global\.inart\.studio\/products\/[\w-]+$/.test(k.page)
  )
    return "INART";
  if (/^https:\/\/www\.goodsmileus\.com\/products\/[\w-]+$/.test(k.page))
    return "Good Smile US";
}
export function identify(k) {
  return hash(JSON.stringify([k.name, k.brand, k.productNo, k.page]));
}
export function parseBrand(k, html) {
  const site = channel(k);
  if (!site || !html.includes('rel="canonical" href="' + k.page + '"')) return;
  const rows = [
    ...html.matchAll(
      /<script[^>]+application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi,
    ),
  ].flatMap((m) => {
    try {
      return [JSON.parse(m[1])];
    } catch {
      return [];
    }
  });
  const r = rows.find(
    (x) =>
      x?.name &&
      typeof x.name === "string" &&
      (site === "藏玩阁"
        ? x.name === k.name
        : x.url === k.page && ["Product", "ProductGroup"].includes(x["@type"])),
  );
  if (!r) return;
  const desc = typeof r.description === "string" ? r.description : "";
  if (site === "藏玩阁") {
    // 厂商页使用 SoftwareApplication 模板。只取明确标注的产品字段，忽略模板评分。
    if (
      !html
        .match(/<h1[^>]*>([^<]+)<\/h1>/i)?.[1]
        ?.trim()
        .includes(k.name)
    )
      return;
    const sku = desc.match(/产品编号[：:]\s*([A-Z0-9-]{4,24})(?=\s|$)/)?.[1];
    if (
      !sku ||
      (k.productNo && sku !== k.productNo) ||
      (k.info?.sku && sku !== k.info.sku)
    )
      return;
    const material = desc.match(
      /产品材质[：:]\s*((?:ABS|PVC|POM|PS|合金)(?:、(?:ABS|PVC|POM|PS|合金))*)(?=\s|$)/,
    )?.[1];
    return { site, sku, material };
  }
  const brand = r.brand?.name;
  if (
    typeof brand !== "string" ||
    clean(brand) !==
      clean(k.brand === "Good Smile" ? "Good Smile Company" : k.brand)
  )
    return;
  if (
    clean(r.name).length < 6 ||
    ![k.name, k.aliases || ""].some((n) => clean(n).endsWith(clean(r.name)))
  )
    return;
  const sku =
    typeof r.sku === "string" && /^[0-9A-Z-]{4,24}$/.test(r.sku)
      ? r.sku
      : undefined;
  if (sku && [k.productNo, k.info?.sku].some((t) => t && t !== sku)) return;
  let rating;
  const raw = html.match(
    /const productLdJsonSchema\s*=\s*(\{[\s\S]{1,2000}?\})\s*const looxAddProductLdJsonSchema/,
  );
  if (raw && site === "INART") {
    try {
      const p = JSON.parse(raw[1]),
        a = p.aggregateRating;
      if (
        p.name === r.name &&
        p["@type"] === "Product" &&
        a?.["@type"] === "AggregateRating" &&
        Number.isSafeInteger(a.reviewCount) &&
        a.reviewCount > 0 &&
        Number(a.ratingValue) >= 1 &&
        Number(a.ratingValue) <= 5
      )
        rating = { value: Number(a.ratingValue), count: a.reviewCount };
    } catch {}
  }
  if (!sku && !rating) return;
  return { site, sku, rating };
}
