import { accountMode } from "@lemo/auth/edition";
import { siteRoutes } from "@lemo/api-client/site-routing";
export * from "@lemo/api-client/site-routing";

const mode = accountMode(
  process.env.NEXT_PUBLIC_LEMO_EDITION,
  process.env.NEXT_PUBLIC_LEMO_SHARED_ACCOUNT,
  process.env.NEXT_PUBLIC_LEMO_BACKEND,
);
export const toolsOnly = mode === "tools";
// 错配也进入下方校验，禁止使用单站回退地址。
export const sharedAccount = mode === "paired" || mode === "invalid";

export function configuredRoutes() {
  if (!sharedAccount) return null;
  if (mode !== "paired") throw Error("原站实例配置无效");
  const pb = siteRoutes(true, process.env.NEXT_PUBLIC_POCKETBASE_URL, process.env.NEXT_PUBLIC_LEMO_TOOL_PB_URL)!;
  const web = siteRoutes(true, process.env.NEXT_PUBLIC_LEMO_COMMUNITY_ORIGIN, process.env.NEXT_PUBLIC_LEMO_DOMESTIC_ORIGIN)!;
  if (pb.site === web.tools || pb.tools === web.site ||
      (typeof window !== "undefined" && window.location.origin !== web.site)) throw Error("站点来源无效");
  return { pb, web };
}
