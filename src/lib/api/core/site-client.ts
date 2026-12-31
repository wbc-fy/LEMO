import { bindSiteClients } from "@lemo/auth/site-client";
import PocketBase, { BaseAuthStore } from "pocketbase";
import { readWithRetry } from "../../network";
import { configuredRoutes, pbSide } from "./site-routing";
import { loadPair, restorePair } from "./site-session";

// 只在显式启用的完整原站使用。两个 SDK 都使用内存会话，不能从默认 PB 存储相互水合。
export function createSiteClients() {
  const routes = configuredRoutes();
  if (!routes) throw Error("未配置共享账号");
  const browser = typeof window !== "undefined";
  // SSR 通过完整站内网读取。公开文件链接仍由 pbPublic 使用浏览器可达的公开来源。
  const internal = !browser && process.env.LEMO_PB_SERVER_URL?.replace(/\/+$/, "");
  const origins = internal ? { ...routes.pb, site: internal } : routes.pb;
  if (internal && (!/^https?:\/\//.test(internal) || new URL(internal).origin !== internal ||
      internal === routes.pb.tools || internal === routes.web.tools)) throw Error("站点内部地址无效");
  const site = new PocketBase(origins.site, new BaseAuthStore());
  const tools = new PocketBase(routes.pb.tools, new BaseAuthStore());
  return bindSiteClients({ site, tools, routes, origins, browser, loadPair, restorePair, pbSide, readWithRetry });
}

let clients: ReturnType<typeof createSiteClients> | undefined;
export function siteClients() { return clients ??= createSiteClients(); }
