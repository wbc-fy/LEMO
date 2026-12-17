import qr from "qrcode-generator";
import { load, paint } from "./posterCanvas";

export type PrintItem = {
  id: string;
  name: string;
  brand?: string;
  src?: string;
  label?: string;
  caption?: string;
};
export type PrintJob = {
  wall: boolean;
  dark: boolean;
  title: string;
  by: string;
  link?: string;
  items: PrintItem[];
  page: number;
  total: number;
};
export const perPrint = 60;

// 海报的像素坐标和颜色属于导出文件，预览和下载共用同一张位图。
export async function renderPrint(job: PrintJob, signal: AbortSignal) {
  const { wall, dark, title, by, link, items, page, total } = job;
  const n = items.length;
  if (!n) throw Error("请先选取藏品");
  const columns = n === 1 ? 1 : n <= 4 ? 2 : n <= 9 ? 3 : n <= 20 ? 4 : n <= 35 ? 5 : 6;
  const gap = 12,
    cell = (960 + gap) / columns - gap;
  const gridHeight = Math.ceil(n / columns) * (cell + gap) - gap;
  const canvas = document.createElement("canvas");
  canvas.width = 1080;
  canvas.height = wall ? Math.round(240 + gridHeight + 246) : 1500;
  const g = canvas.getContext("2d")!;
  const paper = dark ? "#10141b" : "#f8f7f3",
    ink = dark ? "#fafafa" : "#141820",
    muted = dark ? "#bcc3d1" : "#585f69",
    red = dark ? "#ff5969" : "#db1835";
  const rect = (x: number, y: number, w: number, h: number, color: string) => {
    g.fillStyle = color;
    g.fillRect(x, y, w, h);
  };
  const text = (s: string, x: number, y: number, size: number, width: number, color = ink, weight = 600) => {
    g.font = weight + " " + size + "px system-ui,sans-serif";
    g.fillStyle = color;
    g.fillText(s, x, y, width);
  };
  rect(0, 0, 1080, canvas.height, paper);
  rect(60, 62, 48, 7, red);
  text(wall ? "LEMO    /    COLLECTION" : "LEMO    /    PERSONAL PICKS", 130, 75, 24, 690, muted);
  text(String(total).padStart(2, "0") + "  件", 875, 77, 28, 140, red);
  text(title, 56, 180, 76, 964);
  const missing: string[] = [];
  for (const [index, m] of items.entries()) {
    signal.throwIfAborted();
    const single = n === 1;
    const h = wall ? cell : single ? 770 : n === 2 ? 485 : 316;
    // 将末行的空位分摊到各行，避免单件被裁成极窄的横幅。
    const rows = Math.ceil(n / columns),
      baseWidth = Math.floor(n / rows),
      extra = n % rows;
    const row =
      index < extra * (baseWidth + 1)
        ? Math.floor(index / (baseWidth + 1))
        : extra + Math.floor((index - extra * (baseWidth + 1)) / baseWidth);
    const col = index - row * baseWidth - Math.min(row, extra);
    const inRow = baseWidth + Number(row < extra);
    const w = wall ? (960 + gap) / inRow - gap : single ? 960 : 444;
    const x = wall ? 60 + col * (w + gap) : 60;
    const y = wall ? 240 + row * (cell + gap) : 224 + index * (h + 32);
    rect(x, y, w, h, dark ? "#232a36" : "#e5e6e5");
    let photo = false;
    if (m.src) {
      try {
        const img = await load(m.src);
        signal.throwIfAborted();
        paint(g, img, x, y, w, h);
        photo = true;
      } catch {
        signal.throwIfAborted();
        missing.push(m.name);
      }
    }
    if (!photo) {
      const inset = Math.min(30, Math.floor(h * 0.09));
      const number = String(page * perPrint + index + 1).padStart(2, "0");
      text("NO. " + number, x + inset, y + inset + 18, 18, w - 2 * inset, red);
      rect(x + inset, y + h / 2 - 18, 26, 3, red);
      text(m.name, x + inset, y + h / 2 + 18, Math.min(38, Math.round(h * 0.13)), w - 2 * inset, ink);
      if (m.brand)
        text(m.brand, x + inset, y + h - inset, Math.min(21, Math.round(h * 0.1)), w - inset * 2, muted, 400);
    }
    if (wall) continue;
    const left = single ? 60 : 550,
      top = single ? 1048 : y + h / 2 - 76;
    const max = single ? 950 : 460;
    text("0" + (index + 1) + (m.label ? "  /  " + m.label : ""), left, top, 30, max, red);
    text(m.name, left, top + 68, 44, max);
    let line = "",
      base = top + 122;
    g.font = "400 27px system-ui,sans-serif";
    for (const char of m.caption || "") {
      if (g.measureText(line + char).width > max && !/[。，！？、：；」）]/.test(char)) {
        text(line, left, base, 27, max, muted, 400);
        base += 37;
        line = "";
      }
      line += char;
    }
    if (line) text(line, left, base, 27, max, muted, 400);
  }
  const bottom = canvas.height;
  rect(60, bottom - 202, 960, 2, dark ? "#343943" : "#dbdcd9");
  text(by, 60, bottom - 111, 36, 740);
  const pages = Math.ceil(total / perPrint);
  text(
    "乐模展柜" +
      (pages > 1 ? "    /    " + (page + 1) + " OF " + pages : "") +
      (link ? "    ·    扫码参观" : ""),
    60,
    bottom - 55,
    25,
    740,
    muted,
    400,
  );
  if (link) {
    const code = qr(0, "M");
    code.addData(link);
    code.make();
    const size = code.getModuleCount(),
      unit = Math.floor(164 / (size + 8)),
      side = (size + 8) * unit;
    const x = 1020 - side,
      y = bottom - 100 - Math.floor(side / 2);
    rect(x, y, side, side, "#fff");
    for (let r = 0; r < size; r++)
      for (let col = 0; col < size; col++)
        if (code.isDark(r, col)) rect(x + (col + 4) * unit, y + (r + 4) * unit, unit, unit, "#000");
  }
  const blob = await new Promise<Blob>((ok, no) =>
    canvas.toBlob((v) => (v ? ok(v) : no(Error())), "image/png"),
  );
  return { blob, missing };
}
