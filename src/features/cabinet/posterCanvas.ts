import { resolvePicture } from "@/lib/api/privatePictures";
import { pb, toolToken } from "@/lib/pocketbase";
import { sharedAccount } from "@/lib/api/core/site-routing";
const photoToken = () => sharedAccount ? toolToken() : pb().authStore.token;

export function download(blob: Blob, name: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name.replace(/[\\/:*?"<>|]/g, "-");
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}
export async function load(url: string, signal?: AbortSignal) {
  const u = new URL(url, location.href);
  if (!["http:", "https:", "data:", "blob:"].includes(u.protocol) || u.username || u.password) throw Error();
  signal?.throwIfAborted();
  // 国际站稳定地址要经过两次跨站跳转，普通图片可见，画布匿名读图却会被 CORS 拒绝。
  const needsTicket = url.endsWith("#lemo-review") ||
    ((sharedAccount || process.env.NEXT_PUBLIC_LEMO_EDITION === "international") && url.startsWith("/api/cabinet/photos?"));
  const session = needsTicket ? photoToken() : undefined;
  const controller = new AbortController();
  const img = new Image();
  const stop = () => {
    controller.abort();
    img.removeAttribute("src");
  };
  const timer = setTimeout(stop, 12000);
  signal?.addEventListener("abort", stop);
  try {
    const src = needsTicket ? await resolvePicture(url, controller.signal) : u.href;
    controller.signal.throwIfAborted();
    img.crossOrigin = "anonymous";
    img.src = src;
    await img.decode();
    controller.signal.throwIfAborted();
    if (needsTicket && photoToken() !== session) throw Error("账号已切换");
    return img;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", stop);
    // 受限 PB 图片解码后即可释放临时对象地址，调用方自己的 blob 地址不受影响。
    controller.abort();
  }
}
export function paint(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  x: number,
  y: number,
  w: number,
  h: number,
) {
  const scale = Math.max(w / img.naturalWidth, h / img.naturalHeight);
  const sw = w / scale,
    sh = h / scale;
  ctx.drawImage(img, (img.naturalWidth - sw) / 2, (img.naturalHeight - sh) / 2, sw, sh, x, y, w, h);
}
