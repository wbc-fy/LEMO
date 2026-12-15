/** 原站分享卡片只在本机演示时解析。正式图库用 kits.photo，避免将预览配置打进客户端包。 */
export type KitPreview = { image: string; page: string; site: string };
export type KitPreviews = Record<string, KitPreview>;

export function readKitPreviews(host: string, backend?: string, raw?: string): KitPreviews {
  if (backend !== "mock" || !raw || !/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(host)) return {};
  const result: KitPreviews = {};
  try {
    for (const [id, pair] of Object.entries(JSON.parse(raw))) {
      if (!/^[a-z0-9]{15}$/.test(id) || !Array.isArray(pair) || pair.length !== 2 ||
          !pair.every(url => typeof url === "string" && URL.canParse(url))) continue;
      const [image, page] = pair.map(url => new URL(url));
      if ([image,page].some(u => u.protocol !== "https:" || u.username || u.password || u.port)) continue;
      const site = page.host === "www.hpoi.net" && /^\/hobby\/\d+$/.test(page.pathname) &&
        image.host === "rfx.hpoi.net" && image.pathname.startsWith("/gk/cover/") ? "Hpoi" :
        page.host === "newtype.us" && page.pathname.startsWith("/p/") &&
        image.host === "cdn.shopify.com" && image.pathname.startsWith("/s/files/") ? "Newtype" : "";
      if (site) result[id] = { image:image.href, page:page.href, site };
    }
  } catch { return {}; }
  return result;
}
