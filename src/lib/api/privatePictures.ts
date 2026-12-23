import { pb } from "@/lib/pocketbase";
import type { ModelPhoto } from "@/lib/types";

// 仅限当前 PB 的文件端点，拒绝重定向。禁止将认证信息拼在图片 URL 中。
export async function privatePicture(path: string, signal: AbortSignal) {
  const client = pb();
  const base = new URL(client.buildURL("/api/files/"), window.location.href);
  const url = new URL(path, base);
  const albums = new URL(client.buildURL("/api/lemo/patrol/album/"), window.location.href);
  if (
    url.origin !== base.origin ||
    !(url.pathname.startsWith(base.pathname) || url.pathname.startsWith(albums.pathname)) ||
    url.username ||
    url.password
  )
    throw new Error("无效的图片地址");
  const res = await fetch(url, {
    headers: { Authorization: client.authStore.token },
    cache: "no-store",
    redirect: "error",
    signal,
  });
  if (!res.ok || !/^image\/(png|jpeg|gif|webp|avif)$/i.test(res.headers.get("content-type") || ""))
    throw new Error("无法核验图片");
  const blob = await res.blob();
  signal.throwIfAborted();
  const local = URL.createObjectURL(blob);
  signal.addEventListener("abort", () => URL.revokeObjectURL(local), { once: true });
  return local;
}
export function editorPictures(photos: ModelPhoto[], signal: AbortSignal) {
  return Promise.all(
    photos.map(async (photo) => {
      try {
        const url = await privatePicture(photo.urlFull, signal);
        return { ...photo, url, urlFull: url, urlLg: url };
      } catch {
        return photo;
      }
    }),
  );
}
