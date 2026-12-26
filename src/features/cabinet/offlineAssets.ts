import { loadOfflineEditor, loadYouth } from "@/features/youth/useCabinetPermit";
import type { Snapshot } from "./offline";

const ui = "lemo-cabinet-ui-v1";
const imageCache = (owner: string) => "lemo-cabinet-images-v1-" + owner;

// 仅抓取不带会话的 /cabinet 外壳和静态依赖。不缓存 RSC 导航、API 或个人页面。
export async function prepareCabinet() {
  if (!navigator.onLine || !navigator.serviceWorker || !window.caches) return;
  await navigator.serviceWorker.register("/lemo-push.js", { scope: "/" });
  await navigator.serviceWorker.ready;
  const cache = await caches.open(ui);
  const page = await fetch("/cabinet", { credentials: "omit", cache: "no-store" });
  if (!page.ok || page.redirected || !page.headers.get("content-type")?.includes("text/html")) return;
  const html = new DOMParser().parseFromString(await page.clone().text(), "text/html");
  const paths = new Set(Array.from(html.querySelectorAll("script[src],link[href]"), el =>
    el.getAttribute("src") || el.getAttribute("href") || ""));
  // 冷启动不能现场下载编辑器。依赖未准备好时保留原有可用外壳。
  await Promise.all([import("./Guestbook"), import("./CollectionTagPicker"), loadOfflineEditor(), loadYouth()]);
  for (const entry of performance.getEntriesByType("resource")) {
    if (entry.name.startsWith(location.origin + "/_next/static/")) paths.add(entry.name);
  }
  paths.add("/brand/lemo-m15.svg");
  const requests = [...paths].filter(path => {
    const u = new URL(path, location.href);
    if (u.pathname === "/brand/lemo-m15.svg") return u.origin === location.origin;
    return u.origin === location.origin && u.pathname.startsWith("/_next/static/") &&
      !u.pathname.includes("hot-update") && /\.(js|css|woff2)$/.test(u.pathname);
  });
  await Promise.all([...new Set(requests.map(p => new URL(p, location.href).href))].map(async path => {
    const request = new Request(path, { credentials: "omit" });
    if (process.env.NODE_ENV === "production" && await cache.match(request)) return;
    await cache.add(request);
  }));
  await cache.put("/cabinet", page);
}

export async function rememberPhotos(owner: string, snap: Snapshot) {
  if (!window.caches || !navigator.onLine) return;
  const cache = await caches.open(imageCache(owner));
  const paths = new Set<string>();
  for (const m of [...snap.models, ...snap.virtual]) {
    if (m.cover.url) paths.add(m.cover.url);
    for (const photo of m.photos ?? []) paths.add(photo.urlLg || photo.url);
  }
  const urls = [...paths].filter(path => path && /^(https?:|\/)/.test(path));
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
  const cache = await caches.open(imageCache(owner));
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
