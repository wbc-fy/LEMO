import { pb } from "@/lib/pocketbase";
import { businessApi } from "@/lib/edition/business";
import type { ModelPhoto } from "@/lib/types";

// 多张缩略图共享短时文件凭证，切换登录会话后不复用。
let albumAccess: { session: string; until: number; ticket: Promise<string> } | undefined;
function albumTicket(session: string) {
  if (albumAccess?.session === session && albumAccess.until > Date.now()) return albumAccess.ticket;
  const ticket = pb().files.getToken({ requestKey: null });
  albumAccess = { session, until: Date.now() + 45_000, ticket };
  ticket.catch(() => {
    if (albumAccess?.ticket === ticket) albumAccess = undefined;
  });
  return ticket;
}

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
  const session = client.authStore.token;
  if (url.pathname.startsWith(base.pathname + "owned_albums/")) {
    // 受保护文件校验短时凭证，待审下载钩子还要校验登录身份。
    if (!session) throw new Error("请先登录");
    url.searchParams.set("token", await albumTicket(session));
    signal.throwIfAborted();
    if (client.authStore.token !== session) throw new Error("账号已切换");
  }
  const res = await fetch(url, {
    headers: { Authorization: session },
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

// 受限预览和跨站画布都直接向签发端取地址。只接受由展柜派生的相对路径。
export async function resolvePicture(source: string, signal: AbortSignal) {
  if (/^\/api\/cabinet\/photos\?id=[a-zA-Z0-9]{28}&edge=(480|1440|2560)(?:#lemo-review)?$/.test(source)) {
    signal.throwIfAborted();
    const session = pb().authStore.token;
    if (!session && source.endsWith("#lemo-review")) throw Error("请先登录");
    const res = await fetch(businessApi(source.split("#")[0] + "&preview=1"), {
      headers: session ? { Authorization: session } : {},
      credentials: "omit",
      cache: "no-store",
      redirect: "error",
      signal,
    });
    if (!res.ok) throw Error();
    const parsed = new URL((await res.json()).url);
    signal.throwIfAborted();
    if (pb().authStore.token !== session || parsed.protocol !== "https:" || parsed.username || parsed.password) throw Error();
    return parsed.href;
  }
  return privatePicture(source, signal);
}
