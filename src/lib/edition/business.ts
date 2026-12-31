import { configuredRoutes, nextSide } from "../api/core/site-routing";

// 配对站按接口归属选择本站或工具站。跨域请求仅带调用点显式设置的凭据，不共享站点 Cookie。
export function businessApi(path: string) {
  if (!path.startsWith("/api/")) throw new Error("无效的原站接口");
  const routes = configuredRoutes();
  if (routes) return nextSide(path) === "site" ? path : routes.web.tools + path;
  return path;
}
