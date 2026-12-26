export const shellCache = "lemo-cabinet-ui-v2";
const photoCache = (owner: string) => "lemo-cabinet-images-v1-" + owner;
export const webBuild = process.env.NEXT_PUBLIC_LEMO_WEB_BUILD;

// 缓存清理只针对可再下载的缩略图。队列、草稿、账号和展柜快照都不在这个缓存中。
export async function clearPhotos(owner: string) {
  if (!owner) return;
  await caches.delete(photoCache(owner));
}

export function openPhotos(owner: string) {
  return caches.open(photoCache(owner));
}

export async function storageInfo(owner?: string) {
  const [page, images] = await Promise.all([
    caches.match("/cabinet", { cacheName: shellCache }),
    owner && await caches.has(photoCache(owner)) ? (await openPhotos(owner)).keys() : [],
  ]);
  return { prepared: !!page, photos: images.length };
}

export function staticResource(path: string, origin: string, prefix?: string) {
  try {
    const url = new URL(path, origin);
    const cdn = prefix && new URL(prefix, origin);
    if (url.origin !== origin && (!cdn || url.origin !== cdn.origin ||
        (url.protocol !== "https:" && !["localhost", "127.0.0.1"].includes(url.hostname)))) return;
    if (url.username || url.password || url.search || url.hash || url.pathname.includes("hot-update")) return;
    if (/^\/_next\/static\/.+\.(js|css|woff2)$/.test(url.pathname)) return url.href;
  } catch { /* 无效资源地址不能进入缓存 */ }
}
