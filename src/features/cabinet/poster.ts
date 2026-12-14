import { storageGet, storageSet } from "@/lib/utils";
import type { OwnedModel } from "@/lib/types";
import { paintScene } from "./posterScene";
import { removeBackground } from "./matte";

export const themes = [
  ["日蚀", "#100f11", "#ff3920", "#fffaf4", "ECLIPSE"],
  ["无界", "#eeeae2", "#fcfcfa", "#16171a", "INFINITY"],
  ["深空", "#071321", "#367af5", "#defaff", "ORBIT"],
  ["铸造", "#272722", "#eaae43", "#fff7e5", "FOUNDRY"],
  ["典藏", "#211714", "#936742", "#ffeac7", "ARCHIVE"],
];
export type Print = { src: string; title: string; id: string; preset?: Settings };
export type Settings = { theme: number; original: boolean; cuts: [number, number][] };
export const defaults: Settings = { theme: 0, original: true, cuts: [] };

// 只保存本机展台参数。按主人、藏品和选中照片隔离，不复制照片或修改公开记录。
function presetKey(m: OwnedModel) {
  return "lemo.stage.v1." + JSON.stringify([m.ownerId, m.id, m.cover.photo ?? m.photos?.[0]?.filename]);
}
export function remember(m: OwnedModel, value: Settings) {
  return storageSet(presetKey(m), value);
}
export function preset(m: OwnedModel) {
  const s = storageGet<Settings | null>(presetKey(m), null);
  if (
    !s ||
    !Number.isInteger(s.theme) ||
    !themes[s.theme] ||
    typeof s.original !== "boolean" ||
    !Array.isArray(s.cuts) ||
    s.cuts.length > 16 ||
    !s.cuts.every(
      (p) => Array.isArray(p) && p.length === 2 && p.every((v) => Number.isFinite(v) && v >= 0 && v < 1),
    )
  )
    return defaults;
  return s;
}

function load(src: string, signal: AbortSignal) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    const stop = () => {
      clean();
      img.src = "";
      reject(new Error("图片加载中断"));
    };
    const timer = window.setTimeout(stop, 12000);
    signal.addEventListener("abort", stop);
    function clean() {
      clearTimeout(timer);
      signal.removeEventListener("abort", stop);
    }
    img.onload = () => {
      clean();
      resolve(img);
    };
    img.onerror = () => {
      clean();
      reject(new Error("照片未加载"));
    };
    img.src = src;
  });
}

function prepare(image: HTMLImageElement, settings: Settings, bound: number) {
  const plate = document.createElement("canvas");
  const scale = Math.min(1, bound / Math.max(image.naturalWidth, image.naturalHeight));
  const w = (plate.width = Math.max(1, Math.round(image.naturalWidth * scale)));
  const h = (plate.height = Math.max(1, Math.round(image.naturalHeight * scale)));
  const c = plate.getContext("2d")!;
  c.drawImage(image, 0, 0, w, h);
  let cut = false;
  let left = 0,
    top = 0,
    right = w,
    bottom = h;
  if (!settings.original || settings.cuts.length) {
    const frame = c.getImageData(0, 0, w, h);
    if (!settings.original) cut = removeBackground(frame.data, w, h);
    for (const [x, y] of settings.cuts) {
      removeBackground(frame.data, w, h, [Math.floor(x * w), Math.floor(y * h)]);
      cut = true;
    }
    // 根据非透明边界落地，透明留白过多会让模型悬在台面上方。
    if (cut) {
      left = w;
      top = h;
      right = 0;
      bottom = 0;
      for (let i = 0; i < w * h; i++) {
        if (frame.data[i * 4 + 3] < 32) continue;
        const x = i % w,
          y = Math.floor(i / w);
        left = Math.min(left, x);
        top = Math.min(top, y);
        right = Math.max(right, x + 1);
        bottom = Math.max(bottom, y + 1);
      }
      if (right <= left || bottom <= top) return { plate, cut: false, left: 0, top: 0, sw: w, sh: h };
    }
    c.putImageData(frame, 0, 0);
  }
  return { plate, cut, left, top, sw: right - left, sh: bottom - top };
}

export async function paint(
  canvas: HTMLCanvasElement,
  item: Print,
  author: string,
  settings: Settings,
  signal: AbortSignal,
) {
  const w = (canvas.width = 1440);
  const h = (canvas.height = 1800);
  const img = await load(item.src, signal);
  if (signal.aborted) throw new Error("已取消");
  const { plate, cut, left, top, sw, sh } = prepare(img, settings, w);
  const c = canvas.getContext("2d")!;
  const [, bg, accent, ink, label] = themes[settings.theme];
  c.fillStyle = bg;
  c.fillRect(0, 0, w, h);
  if (cut) {
    const glow = c.createRadialGradient(w * 0.5, h * 0.39, 0, w * 0.5, h * 0.39, w * 0.65);
    glow.addColorStop(0, accent + "6b");
    glow.addColorStop(1, bg + "00");
    c.fillStyle = glow;
    c.fillRect(0, 0, w, h);
    const sun = c.createLinearGradient(0, h * 0.1, 0, h * 0.7);
    sun.addColorStop(0, accent);
    sun.addColorStop(0.52, accent);
    sun.addColorStop(1, accent + "45");
    c.fillStyle = sun;
    c.beginPath();
    if (settings.theme === 3) {
      for (let i = 0; i < 3; i++) {
        const x = w * (0.19 + i * 0.19);
        c.moveTo(x, h * 0.67);
        c.lineTo(x + w * 0.16, h * 0.67);
        c.lineTo(x + w * 0.32, h * 0.12);
        c.lineTo(x + w * 0.16, h * 0.12);
        c.closePath();
      }
    } else if (settings.theme === 4) {
      c.roundRect(w * 0.23, h * 0.1, w * 0.54, h * 0.62, [w * 0.27, w * 0.27, 0, 0]);
    } else c.arc(w / 2, h * 0.394, h * 0.31, 0, Math.PI * 2);
    c.fill();
    if (settings.theme === 2) {
      c.strokeStyle = "#adcfff";
      c.lineWidth = 3;
      c.beginPath();
      c.ellipse(w * 0.5, h * 0.42, w * 0.47, h * 0.09, -0.4, 0, Math.PI * 2);
      c.stroke();
    }

    // 金属台沿与台面分层，底部留出铭牌空间。
    const floor = h * 0.73;
    const metal = c.createLinearGradient(0, 0, w, 0);
    for (const [i, color] of ["#111", "#767676", "#222", "#444", "#151515"].entries())
      metal.addColorStop(i / 4, color);
    const deck = c.createLinearGradient(0, floor - h * 0.045, 0, floor + h * 0.045);
    deck.addColorStop(0, "#666261");
    deck.addColorStop(0.46, "#383635");
    deck.addColorStop(1, "#161617");
    for (const offset of [36, 0]) {
      c.fillStyle = offset ? metal : settings.theme === 1 ? "#fff" : deck;
      c.beginPath();
      c.ellipse(w / 2, floor + offset, w * 0.46, h * 0.045, 0, 0, Math.PI * 2);
      c.fill();
      if (!offset) {
        c.strokeStyle = ink;
        c.lineWidth = 3;
        c.stroke();
      }
    }
  }

  // 原照用完整画幅，横竖图多出的空间用柔焦底图延展。仅对去底素材使用展台。
  const area = cut ? 0.86 * w : w;
  const ratio = Math.min(area / sw, (cut ? 0.61 * h : w) / sh);
  const width = sw * ratio;
  const height = sh * ratio;
  const x = (w - width) / 2;
  const y = cut ? h * 0.73 - height : (w - height) / 2;
  const rect = {
    x: x - left * ratio,
    y: y - top * ratio,
    width: plate.width * ratio,
    height: plate.height * ratio,
  };
  if (cut) {
    c.fillStyle = "#0008";
    c.beginPath();
    c.ellipse(w / 2, h * 0.73, width * 0.45, height * 0.025, 0, 0, Math.PI * 2);
    c.fill();
  } else if (sw !== sh) {
    c.save();
    c.filter = "blur(56px)";
    c.globalAlpha = 0.5;
    c.drawImage(plate, -80, -80, w + 160, w + 160);
    c.restore();
  }
  c.drawImage(plate, left, top, sw, sh, x, y, width, height);
  if (!cut) {
    const shade = c.createLinearGradient(0, 0, 0, w);
    shade.addColorStop(0, bg + "dd");
    shade.addColorStop(0.24, bg + "00");
    shade.addColorStop(0.72, bg + "00");
    shade.addColorStop(1, bg);
    c.fillStyle = shade;
    c.fillRect(0, 0, w, w);
  }
  c.fillStyle = ink;
  c.font = "italic 900 66px Arial";
  c.fillText("LEMO", 80, 120);
  c.textAlign = "right";
  c.font = "bold 36px monospace";
  c.fillText(label.split("").join(" "), w - 84, 110);
  c.textAlign = "left";
  // 按画幅边缘淡入主题景物，给左侧标题留出独立排版区域。
  c.save();
  c.translate(900, 1440);
  c.scale(3, 3);
  paintScene(c, settings.theme);
  const fade = c.createLinearGradient(25, 40, 84, 58);
  fade.addColorStop(0, bg);
  fade.addColorStop(0.22, bg + "ec");
  fade.addColorStop(1, bg + "00");
  c.fillStyle = fade;
  c.fillRect(0, 0, 180, 120);
  const topFade = c.createLinearGradient(0, 0, 0, 30);
  topFade.addColorStop(0, bg);
  topFade.addColorStop(1, bg + "00");
  c.fillStyle = topFade;
  c.fillRect(0, 0, 180, 30);
  c.restore();
  c.fillStyle = settings.theme === 1 ? ink : accent;
  c.fillRect(84, 1440, 112, 9);
  c.fillStyle = ink;
  let title = item.title.trim() || "未命名藏品";
  for (let size = 98; size >= 68; size -= 2) {
    c.font = "700 " + size + "px sans-serif";
    if (c.measureText(title).width <= 910) break;
  }
  while (c.measureText(title).width > 910) title = Array.from(title).slice(0, -2).join("") + "…";
  c.fillText(title, 80, 1594);
  c.font = "46px sans-serif";
  c.fillText(author + "    /    实体收藏", 84, 1710, 880);
  return { rect, framed: !cut };
}
