import type PocketBase from "pocketbase";
import type { RecordModel } from "pocketbase";
import type { SiteRoutes, pbSide as routeSide } from "@lemo/api-client/site-routing";
import type { SitePair as Pair } from "./site-session";

type SitePair = Pair<RecordModel>;
type LoadPair = (routes: SiteRoutes, saved: string | null, signal: AbortSignal) => Promise<SitePair | null>;

/** 每次创建隔离的双站会话。SDK、网络重试和交接证明的来源由调用方提供。 */
export function bindSiteClients({ site, tools, origins, routes, browser, loadPair, restorePair, pbSide, readWithRetry }: {
  site: PocketBase;
  tools: PocketBase;
  origins: SiteRoutes;
  routes: { pb: SiteRoutes };
  browser: boolean;
  loadPair: LoadPair;
  restorePair: (routes: SiteRoutes, saved: string, signal: AbortSignal, active: boolean) => Promise<SitePair>;
  pbSide: typeof routeSide;
  readWithRetry: typeof fetch;
}) {
  const key = "lemo.shared.v1:" + routes.pb.site + ":" + routes.pb.tools;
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
    checking = restorePair(origins, JSON.stringify(pair), signal, true).then(() => {}).catch(() => {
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
      if (!url.startsWith(origins[side] + "/") || pbSide(url.slice(origins[side].length), side, options.query?.siteCatalog === "1" || options.query?.siteDirectory === "1") !== side)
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
