export function download(blob: Blob, name: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name.replace(/[\\/:*?"<>|]/g, "-");
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}
export async function load(url: string) {
  const u = new URL(url, location.href);
  if (!["http:", "https:", "data:", "blob:"].includes(u.protocol)) throw Error();
  const img = new Image();
  img.crossOrigin = "anonymous";
  img.src = u.href;
  await img.decode();
  return img;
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
