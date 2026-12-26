import type { Snapshot } from "./offline";
import { loadOfflineEditor, loadYouth } from "@/features/youth/useCabinetPermit";
import { installedApp } from "@/lib/appVersion";
import { openPhotos, shellCache, staticResource, webBuild } from "@/features/pwa/storage";

async function download(href: string) {
  const url = new URL(href);
  // 生产 CDN 回源主站。优先用同路径的本站构建产物，不依赖 CDN 开放跨域读取。
  const local = new URL(url.pathname, location.origin).href;
  const mime = url.pathname.endsWith(".js") ? /javascript/ : url.pathname.endsWith(".css") ? /text\/css/ : /woff2|octet-stream/;
  for (const source of new Set([local, href])) {
    const result = await fetch(source, { credentials: "omit", redirect: "error", signal: AbortSignal.timeout(12000) })
      .catch(() => null);
    if (result?.ok && mime.test(result.headers.get("content-type") || "")) return result;
  }
  throw Error("展柜静态资源不完整");
}

async function prepare() {
  // /cabinet 只有匿名外壳，不得缓存浏览历史中的 HTML、RSC 或 API。
  const page = await fetch("/cabinet", { credentials: "omit", cache: "no-store", signal: AbortSignal.timeout(12000) });
  if (!page.ok || page.redirected || !page.headers.get("content-type")?.includes("text/html")) return;
  const html = new DOMParser().parseFromString(await page.clone().text(), "text/html");
  if (html.querySelector<HTMLMetaElement>('meta[name="lemo-build"]')?.content !== webBuild) return;
  const paths = new Set<string>();
  function include(src: string) {
    const href = staticResource(src, location.origin, process.env.NEXT_PUBLIC_ASSET_PREFIX);
    if (href) paths.add(href);
    else if (/\/_next\/static\/.+\.(js|css|woff2)(\?|$)/.test(src)) throw Error("静态域名与当前版本不符");
  }
  for (const node of html.querySelectorAll("script[src],link[href]")) {
    include(node.getAttribute("src") || node.getAttribute("href") || "");
  }
  if (![...paths].some(p => p.endsWith(".js")) || ![...paths].some(p => p.endsWith(".css"))) return;
  // 冷启动使用同一组加载入口，依赖未就绪时保留上次可用的外壳。
  await Promise.all([import("./Guestbook"), import("./CollectionTagPicker"), loadOfflineEditor(), loadYouth()]);
  for (const entry of performance.getEntriesByType("resource")) {
    const href = staticResource(entry.name, location.origin, process.env.NEXT_PUBLIC_ASSET_PREFIX);
    if (href) paths.add(href);
  }
  const cache = await caches.open(shellCache);
  // 文件名带构建指纹。先写依赖，最后一步替换入口，中断时仍可用上次完整版本。
  const queue = [...paths];
  async function next() {
    while (queue.length) {
      const href = queue.pop()!;
      if (!await cache.match(href)) await cache.put(href, await download(href));
    }
  }
  await Promise.all(Array.from({ length: 5 }, next));
  await cache.put("/cabinet", page);
  await caches.delete("lemo-cabinet-ui-v1");
  for (const item of await cache.keys()) {
    if (new URL(item.url).pathname !== "/cabinet" && !paths.has(item.url)) await cache.delete(item);
  }
}

let preparing: Promise<void> | undefined;
export async function prepareCabinet() {
  if (!navigator.onLine || !navigator.serviceWorker || !window.caches || process.env.NODE_ENV !== "production") return;
  // 原生容器不显示网页版安装和更新界面，沿用到展柜才注册的行为。
  if (installedApp(navigator.userAgent) && !navigator.serviceWorker.controller) {
    await navigator.serviceWorker.register("/lemo-push.js", { scope: "/" });
  }
  if (!preparing) {
    const work = navigator.locks ? navigator.locks.request(shellCache, prepare) : prepare();
    preparing = work.then(() => {}).finally(() => { preparing = undefined; });
  }
  await preparing;
}

export async function rememberPhotos(owner: string, snap: Snapshot) {
  if (!window.caches || !navigator.onLine) return;
  const cache = await openPhotos(owner);
  const paths = new Set<string>();
  for (const m of [...snap.models, ...snap.virtual]) {
    if (m.cover.url) paths.add(m.cover.url);
    for (const photo of m.photos ?? []) paths.add(photo.urlLg || photo.url);
  }
  // 限制自动留存数量，移除已经不在本机展柜中的旧副本。
  const urls = [...paths].filter(path => path && /^(https?:|\/)/.test(path)).slice(0, 160);
  const retained = new Set(urls.map(path => new URL(path, location.origin).href));
  for (const request of await cache.keys()) {
    if (!retained.has(request.url)) await cache.delete(request);
  }
  const next = async () => {
    while (urls.length && navigator.onLine) {
      const url = urls.pop()!;
      try {
        if (await cache.match(url)) continue;
        const res = await fetch(url, { credentials: "omit", referrerPolicy: "no-referrer" });
        if (res.ok && res.headers.get("content-type")?.startsWith("image/")) await cache.put(url, res);
      } catch { /* 单张失败不影响其他藏品 */ }
    }
  };
  await Promise.all([next(), next(), next()]);
}

export async function offlinePhotos(owner: string, snap: Snapshot) {
  if (!window.caches) return snap;
  const cache = await openPhotos(owner);
  const known = new Map<string,string>();
  async function resolve(src: string) {
    if (!src || !/^(https?:|\/)/.test(src)) return src;
    if (known.has(src)) return known.get(src)!;
    const response = await cache.match(src);
    if (!response) return src;
    const url = URL.createObjectURL(await response.blob());
    known.set(src, url);
    return url;
  }
  for (const m of [...snap.models, ...snap.virtual, ...snap.stage]) {
    if (m.cover.url) m.cover = { ...m.cover, url: await resolve(m.cover.url) };
    for (const photo of m.photos ?? []) {
      const url = await resolve(photo.urlLg || photo.url);
      photo.url = photo.urlLg = photo.urlFull = url;
    }
  }
  return snap;
}
