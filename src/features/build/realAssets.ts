export * from "@lemo/viewer-3d/realAssets";

/** 已导出真资产的型号 → GLB 路径。不在表里的型号（lm02/lm03）继续用色块。
 *  NEXT_PUBLIC_ASSETS_BASE 构建期内联：空 = 同源 /models（现状）；填 CDN 域名 =
 *  大文件走 CDN 不再挤 3 Mbps 出口（PLAN v2 阶段 0-4）。改值必须重建 web。 */
const ASSETS_BASE = process.env.NEXT_PUBLIC_ASSETS_BASE ?? "";

export const REAL_ASSET_URL: Record<string, string> = {
  lm01: `${ASSETS_BASE}/models/lm01/parts.glb`,
};
