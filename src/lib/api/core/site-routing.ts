import { siteRoutes } from "@lemo/api-client/site-routing";
export * from "@lemo/api-client/site-routing";

// 完整原站与国内工具站共用一个部署开关，旧 cn 实例不自动改变行为。
export const toolsOnly = process.env.NEXT_PUBLIC_LEMO_EDITION === "cn" &&
  process.env.NEXT_PUBLIC_LEMO_SHARED_ACCOUNT === "1";

// 沿用原站 legacy 页面与开关。缺配置不得使用 apiConfig 的本机默认地址。
export const sharedAccount = !toolsOnly && process.env.NEXT_PUBLIC_LEMO_SHARED_ACCOUNT === "1";

export function configuredRoutes() {
  if (!sharedAccount) return null;
  if (process.env.NEXT_PUBLIC_LEMO_EDITION !== "legacy" ||
      process.env.NEXT_PUBLIC_LEMO_BACKEND !== "pocketbase") throw Error("原站实例配置无效");
  const pb = siteRoutes(true, process.env.NEXT_PUBLIC_POCKETBASE_URL, process.env.NEXT_PUBLIC_LEMO_TOOL_PB_URL)!;
  const web = siteRoutes(true, process.env.NEXT_PUBLIC_LEMO_COMMUNITY_ORIGIN, process.env.NEXT_PUBLIC_LEMO_DOMESTIC_ORIGIN)!;
  if (pb.site === web.tools || pb.tools === web.site ||
      (typeof window !== "undefined" && window.location.origin !== web.site)) throw Error("站点来源无效");
  return { pb, web };
}
