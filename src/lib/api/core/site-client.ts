import PocketBase, { BaseAuthStore } from "pocketbase";
import { readWithRetry } from "../../network";
import { configuredRoutes, pbSide } from "./site-routing";
import { loadPair, restorePair, type SitePair } from "./site-session";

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
  const key = "lemo.shared.v1:" + routes.pb.site + ":" + routes.pb.tools;
  const site = new PocketBase(origins.site, new BaseAuthStore());
  const tools = new PocketBase(routes.pb.tools, new BaseAuthStore());
  let pair: SitePair | undefined;
  let loading: Promise<void> | undefined;
  let lifetime = new AbortController();
  let checking: Promise<void> | undefined;
  let expiry: ReturnType<typeof setTimeout> | undefined;

  function clear() {
    const old = lifetime;
    lifetime = new AbortController();
    pair = undefined;
    checking = undefined;
    clearTimeout(expiry);
    old.abort();
    if (browser) {
      window.removeEventListener("focus", verify);
      try { sessionStorage.removeItem(key); } catch { /* 存储可能被浏览器禁用 */ }
    }
    if (tools.authStore.token) tools.authStore.clear();
    if (site.authStore.token) site.authStore.clear();
  }

  function verify() {
    if (!pair || checking) return;
    const { signal } = lifetime;
    checking = restorePair(origins, JSON.stringify(pair), signal).then(() => {}).catch(() => {
      if (!signal.aborted) clear();
    }).finally(() => { if (!signal.aborted) checking = undefined; });
    return checking;
  }

  async function start() {
    if (!browser) return;
    const { signal } = lifetime;
    try {
      const saved = sessionStorage.getItem(key);
      // 新账号进入期间即使页面被关闭，旧会话也不能在下一次刷新复活。
      if (sessionStorage.getItem("lemo.shared.entry.v1") !== null) sessionStorage.removeItem(key);
      const next = await loadPair(origins, saved, signal);
      if (!next || signal.aborted) return;
      sessionStorage.setItem(key, JSON.stringify(next));
      pair = next;
      tools.authStore.save(next.tools.token, next.tools.record);
      site.authStore.save(next.site.token, next.site.record);
      if (signal.aborted) return;
      window.addEventListener("focus", verify);
      expiry = setTimeout(clear, Math.max(0, Math.min(next.site.expires, next.tools.expires) - Date.now()));
    } catch (error) {
      // 快速翻页时 fetch 可在 pagehide 之前中断。未验票不水合，下一页必须重新验两端。
      if (!pair && (error instanceof TypeError || (error instanceof DOMException && error.name === "AbortError"))) return;
      if (!signal.aborted) clear();
    }
  }
  const ready = () => loading ??= start();

  for (const side of ["site", "tools"] as const) {
    const target = side === "site" ? site : tools;
    target.autoCancellation(false);
    target.authStore.onChange((token, user) => {
      if (pair && (pair[side].token !== token || pair[side].record.id !== user?.id)) clear();
    });
    target.beforeSend = (url, options) => {
      if (!url.startsWith(origins[side] + "/") || pbSide(url.slice(origins[side].length), side) !== side)
        throw Error("接口与登录站点不匹配");
      const token = target.authStore.token;
      if ((token && pair?.[side].token !== token) ||
          Object.entries(options.headers ?? {}).some(([name, value]) =>
            name.toLowerCase() === "authorization" && value !== token)) throw Error("登录授权已变化");
      const current = lifetime.signal;
      const request = options.fetch ?? ((options.method ?? "GET") === "GET" && url.includes("/records") ? readWithRetry : fetch);
      options.fetch = async (address, init) => {
        if (current.aborted || token !== target.authStore.token) throw Error("登录授权已变化");
        const response = await request(address, { ...init, credentials: "omit", redirect: "error",
          signal: init?.signal ? AbortSignal.any([current, init.signal]) : current });
        if (current.aborted || token !== target.authStore.token) throw Error("登录授权已变化");
        if (token && response.status === 401) clear();
        else if (token && response.status === 403) await verify();
        return response;
      };
      return { url, options };
    };
  }

  function logout() {
    const token = pair?.site.token;
    clear();
    if (!token) return Promise.resolve(true);
    return fetch(site.baseUrl + "/api/lemo/international/logout", {
      method: "POST", headers: { Authorization: token }, credentials: "omit", redirect: "error",
      cache: "no-store", keepalive: true, signal: AbortSignal.timeout(5000),
    }).then(response => response.ok, () => false);
  }
  return { site, tools, ready, logout };
}

let clients: ReturnType<typeof createSiteClients> | undefined;
export function siteClients() { return clients ??= createSiteClients(); }
