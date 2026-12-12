import { storageGet, storageSet } from "@/lib/utils";
import type { OwnedModel } from "@/lib/types";
import { lineup, removeBackground } from "./matte";

export const themes = [
  ["日蚀", "#100f11", "#ff3920", "#fffaf4", "ECLIPSE"],
  ["无界", "#eeeae2", "#fcfcfa", "#16171a", "INFINITY"],
  ["深空", "#071321", "#367af5", "#defaff", "ORBIT"],
  ["铸造", "#272722", "#eaae43", "#fff7e5", "FOUNDRY"],
  ["典藏", "#211714", "#936742", "#ffeac7", "ARCHIVE"],
];
export type Print = { src: string; title: string; id: string; preset?: Settings };
export type Settings = { theme: number; original: boolean; cuts: [number, number][] };
export const defaults: Settings = { theme: 0, original: false, cuts: [] };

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
  items: Print[],
  author: string,
  settings: Settings,
  signal: AbortSignal,
) {
  const group = items.length > 1;
  const w = (canvas.width = group ? 2400 : 1440);
  const h = (canvas.height = group ? 1600 : 1800);
  const c = canvas.getContext("2d")!;
  const [, bg, accent, ink, label] = themes[settings.theme];
  c.fillStyle = bg;
  c.fillRect(0, 0, w, h);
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
  let drawn = 0,
    framed = 0;
  let rect = { x: 0, y: 0, width: 0, height: 0 };
  const slots = lineup(items.length);
  for (let i = 0; i < items.length; i++) {
    if (signal.aborted) throw new Error("已取消");
    const slot = slots[i];
    const cx = w * (0.06 + 0.88 * slot.x);
    const bottom = h * (0.1 + 0.63 * slot.y);
    const maxW = w * 0.86 * slot.w;
    const maxH = h * 0.61 * slot.h;
    try {
      const img = await load(items[i].src, signal);
      if (signal.aborted) throw new Error("已取消");
      const { plate, cut, left, top, sw, sh } = prepare(
        img,
        group && !settings.original ? (items[i].preset ?? settings) : settings,
        Math.ceil(Math.max(maxW, maxH)),
      );
      const ratio = Math.min(maxW / sw, maxH / sh);
      const width = sw * ratio,
        height = sh * ratio;
      const x = cx - width / 2,
        y = bottom - height;
      rect = {
        x: x - left * ratio,
        y: y - top * ratio,
        width: plate.width * ratio,
        height: plate.height * ratio,
      };
      c.fillStyle = "#0009";
      c.beginPath();
      c.ellipse(cx, bottom, width * 0.45, height * 0.025, 0, 0, Math.PI * 2);
      c.fill();
      c.save();
      if (!cut) {
        framed++;
        c.beginPath();
        c.roundRect(x, y, width, height, Math.min(width, height) * 0.035);
        c.clip();
      }
      c.drawImage(plate, left, top, sw, sh, x, y, width, height);
      c.restore();
      drawn++;
    } catch {
      if (signal.aborted) throw new Error("已取消");
    }
  }
  if (!drawn) throw new Error("照片暂时无法使用，请换一张重试");
  c.fillStyle = ink;
  c.font = "900 48px Arial";
  c.fillText("LEMO", w * 0.06, 100);
  c.textAlign = "right";
  c.font = "32px monospace";
  c.fillText(label + "  /  " + String(drawn).padStart(3, "0"), w * 0.94, 98);
  c.textAlign = "left";
  c.fillStyle = accent;
  c.fillRect(w * 0.06, h * 0.83, 72, 10);
  c.fillStyle = ink;
  c.font = "700 92px sans-serif";
  let title = group ? "全员集结" : items[0].title || "未命名藏品";
  while (c.measureText(title).width > w * 0.87) title = Array.from(title).slice(0, -2).join("") + "…";
  c.fillText(title, w * 0.06, h * 0.91);
  c.font = "38px sans-serif";
  c.fillText(
    author + "   /   " + (group ? drawn + " 件藏品" : "实体收藏"),
    w * 0.06,
    h * 0.965,
    w * 0.88,
  );
  return { rect, drawn, framed };
}
