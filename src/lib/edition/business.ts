import { configuredRoutes, nextSide } from "../api/core/site-routing";
import { domesticOrigin } from "@/lib/config";

// 业务接口由国内 Next 提供。跨域请求仅带调用点显式设置的凭据，不共享站点 Cookie。
export function businessApi(path: string) {
  if (!path.startsWith("/api/")) throw new Error("无效的原站接口");
  const routes = configuredRoutes();
  if (routes) return nextSide(path) === "site" ? path : routes.web.tools + path;
  return process.env.NEXT_PUBLIC_LEMO_EDITION === "international" ? domesticOrigin + path : path;
}
