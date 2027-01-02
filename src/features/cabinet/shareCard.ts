import { pocketBuild } from "@/lib/pocketBuild";
import qr from "qrcode-generator";
import { load } from "./posterCanvas";

// 导出位图使用固定像素，二维码周围保留四格白边。
export async function shareCard(title: string, url: string, item: boolean, src?: string) {
  const canvas = document.createElement("canvas");
  canvas.width = 1080;
  canvas.height = 900;
  const g = canvas.getContext("2d")!;
  g.fillStyle = "#151923";
  g.fillRect(0, 0, 1080, 900);
  const photo = src && await Promise.race([
    load(src).catch(() => null),
    new Promise<null>(resolve => setTimeout(() => resolve(null), 6000)),
  ]);
  if (photo) {
    const scale = Math.min(1080 / photo.naturalWidth, 560 / photo.naturalHeight);
    const w = photo.naturalWidth * scale, h = photo.naturalHeight * scale;
    g.drawImage(photo, (1080 - w) / 2, (560 - h) / 2, w, h);
  } else {
    const gradient = g.createLinearGradient(0, 0, 1080, 560);
    gradient.addColorStop(0, "#a71947");
    gradient.addColorStop(1, "#ff785b");
    g.fillStyle = gradient;
    g.fillRect(0, 0, 1080, 560);
    g.fillStyle = "#fff";
    g.font = "900 200px system-ui";
    g.fillText("LEMO", 60, 350);
  }
  g.fillStyle = "#fff";
  g.fillRect(0, 560, 1080, 340);
  g.fillStyle = "#ba2043";
  g.font = "bold 32px system-ui";
  g.fillText(item ? "乐模   /   展品" : "乐模   /   展柜", 48, 646);
  g.fillStyle = "#161922";
  g.font = "bold 58px system-ui";
  const chars = Array.from(title);
  g.fillText(chars.length > 16 ? chars.slice(0, 15).join("") + "…" : title, 46, 743, 672);
  g.fillStyle = "#555d69";
  g.font = "34px system-ui";
  g.fillText(pocketBuild ? "长按识别二维码，了解乐模" : "长按识别二维码，查看" + (item ? "展品详情" : "公开展柜"), 48, 828);
  const code = qr(0, "M");
  code.addData(url);
  code.make();
  const n = code.getModuleCount(), unit = Math.floor(320 / (n + 8));
  const offset = Math.floor(n * unit / 2);
  g.fillStyle = "#000";
  for (let r = 0; r < n; r++)
    for (let c = 0; c < n; c++)
      if (code.isDark(r, c)) g.fillRect(900 - offset + c * unit, 730 - offset + r * unit, unit, unit);
  return new Promise<File>((resolve, reject) => canvas.toBlob(blob => {
    if (blob) resolve(new File([blob], item ? "乐模展品.jpg" : "乐模展柜.jpg", { type: blob.type }));
    else reject(Error());
  }, "image/jpeg", 0.95));
}
