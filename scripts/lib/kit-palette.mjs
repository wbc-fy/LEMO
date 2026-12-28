import sharp from "sharp";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
export const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");

// 仅分析图中占比显著的颜色。边缘作为背景样本，压低纯色背景、文字和高光的影响。
export async function palette(bytes) {
  const side = 64;
  const rgba = await sharp(bytes, { limitInputPixels: 36000000 })
    .resize(side, side, { fit: "fill" })
    .toColourspace("srgb")
    .ensureAlpha()
    .raw()
    .toBuffer();
  const center = new Map(),
    edge = new Map();
  for (let i = 0; i < side * side; i++) {
    const [r, g, b, a] = rgba.subarray(i * 4, i * 4 + 4);
    if (a < 200) continue;
    const x = i % side,
      y = Math.floor(i / side);
    const map = x < 6 || y < 6 || x >= 58 || y >= 58 ? edge : center;
    const hi = Math.max(r, g, b),
      lo = Math.min(r, g, b),
      d = hi - lo;
    let color = hi < 48 ? "黑色" : lo > 211 ? "白色" : "灰色";
    if (d >= 32 && d >= hi * 0.22 && hi >= 48) {
      const h =
        ((hi === r
          ? (g - b) / d
          : hi === g
            ? 2 + (b - r) / d
            : 4 + (r - g) / d) *
          60 +
          360) %
        360;
      color =
        h < 16 || h >= 345
          ? "红色"
          : h < 43
            ? "橙色"
            : h < 70
              ? "黄色"
              : h < 165
                ? "绿色"
                : h < 193
                  ? "青色"
                  : h < 255
                    ? "蓝色"
                    : h < 307
                      ? "紫色"
                      : "粉色";
    }
    map.set(color, (map.get(color) || 0) + 1);
  }
  return [...center]
    .map(([color, n]) => [color, n / 2704 - (edge.get(color) || 0) / 1392])
    .filter(([color, score]) => color !== "灰色" && score >= 0.065)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([c]) => c);
}

export async function inspectFile(file, dirs, inspect = palette) {
  for (const dir of dirs) {
    try {
      const [raw, thumb] = await Promise.all([
        readFile(join(dir, file)),
        readFile(join(dir, file.replace(/\.\w+$/, "-thumb.webp"))),
      ]);
      if (
        hash(hash(raw) + hash(thumb)).slice(0, 20) !==
        file.split("-")[1].slice(0, 20)
      )
        continue;
      return await inspect(thumb);
    } catch {
      continue;
    }
  }
}
