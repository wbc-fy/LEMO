import "server-only";
import { setImmediate } from "node:timers/promises";
import { validBarcode } from "./kitProduct";
import type { Kit } from "./types";
import type { Appearance } from "./kitLooks.server";
import { similarity, type Vector } from "./knowledge/clip";
import { brandKey, brandVariants } from "./knowledge/hobby";

const normalize = (s = "") => s.normalize("NFKC").toUpperCase().trim();
const compact = (s = "") => normalize(s).replace(/[\s·・_-]+/g, "");
const numbers = (s: string) => normalize(s).match(/\b[A-Z]{2,8}[- ]?\d{2,6}[A-Z]?(?:-\d+)?\b/g) ?? [];

export function photoIdentity(kit: Kit) {
  const name = normalize(kit.name);
  const brand = brandKey(kit.brand || "");
  const product = compact(kit.productNo);
  const jan = validBarcode(kit.jan || "") ? kit.jan : "";
  // 编号及完整后缀一致才跨品牌折叠。只允许省略系列前缀与比例，保留等级、配色、限定版等修饰。
  const serial = name.match(/^(?:(?:ZOIDS|GUNDAM|TRANSFORMERS)\s+1\/\d{1,4}\s+)?([A-Z]{2,8}-\d{2,6}[A-Z]?\s+.{6,})$/);
  const identity = jan ? ["jan", jan] : serial ? ["serial", compact(serial[1]), product] :
    product && brand ? ["product", brand, product, compact(name)] :
    brand && numbers(name).length ? ["title", brand, compact(name)] : ["id", kit.id];
  const group = JSON.stringify([...identity, kit.productType, kit.grade, kit.scale, kit.version].map(normalize));
  const codes = [...new Set([...numbers(name), kit.machineCode, product, jan]
    .map(t => compact(t)).filter(t => t.length >= 5 && /\d/.test(t)))];
  const brands = brandVariants(kit.brand || "").map(compact).filter(t => t.length >= 3 || /^[一-龥]{2}$/.test(t));
  return { group, codes, brands, printedScale: name.match(/\b1\/\d{1,4}\b/)?.[0] };
}

// 同一编号在多种比例下发行时，不让缺比例的第三条档案把两个版本连起来。
export function splitConflictingScales(looks: Map<string, Appearance>) {
  const scales = new Map<string, string>();
  const conflicts = new Set<string>();
  for (const { identity } of looks.values()) {
    if (!identity?.printedScale) continue;
    const { group, printedScale } = identity;
    if (scales.has(group) && scales.get(group) !== printedScale) conflicts.add(group);
    scales.set(group, printedScale);
  }
  for (const row of looks.values()) {
    if (row.identity && conflicts.has(row.identity.group)) row.identity.group = row.id;
  }
}

type Evidence = { code: boolean; brand: boolean };
function textEvidence(row: Appearance, lines: string[]): Evidence {
  const info = row.identity;
  const code = !!info && lines.some(line => info.codes.some(c => line === c));
  const brand = !!info && lines.some(line => info.brands.includes(line));
  return { code, brand };
}

// 中心区域加权，降低边缘棚拍背景对主体配色的影响。灰阶与彩色分桶。
const colors = new WeakMap<Buffer, Float32Array>();
function palette(grid: Buffer) {
  let bins = colors.get(grid);
  if (bins) return bins;
  bins = new Float32Array(15);
  let total = 0;
  for (let i = 0; i < 64; i++) {
    const r = grid[3 * i], g = grid[3 * i + 1], b = grid[3 * i + 2];
    const high = Math.max(r, g, b), delta = high - Math.min(r, g, b);
    let bin = high < 75 ? 12 : high < 180 ? 13 : 14;
    if (delta > 16 && delta / high > 0.13) {
      const hue = high === r ? (g - b) / delta : high === g ? (b - r) / delta + 2 : (r - g) / delta + 4;
      bin = Math.round(2 * hue + 12) % 12;
    }
    const edge = i < 8 || i >= 56 || i % 8 === 0 || i % 8 === 7;
    const weight = (edge ? 0.25 : 1) * (bin < 12 ? 2 : 1);
    bins[bin] += weight;
    total += weight;
  }
  for (let i = 0; i < bins.length; i++) bins[i] = Math.sqrt(bins[i] / total);
  colors.set(grid, bins);
  return bins;
}

// 相似款只需色差，避免在每对候选图片上重复计算调色板。
export function gridDistance(a: Buffer, b: Buffer) {
  let delta = 0;
  for (let i = 0; i < a.length; i++) delta += Math.abs(a[i] - b[i]);
  return delta / a.length;
}

export function compareGrid(a: Buffer, b: Buffer) {
  let overlap = 0, chroma = 0, massA = 0, massB = 0;
  const left = palette(a), right = palette(b);
  for (let i = 0; i < left.length; i++) {
    overlap += left[i] * right[i];
    if (i < 12) {
      chroma += left[i] * right[i];
      massA += left[i] ** 2;
      massB += right[i] ** 2;
    }
  }
  // 不同棚拍底色下单独比较彩色区域。双方色彩样本过少时不参与加权。
  const accent = Math.min(massA, massB) > 0.12 ? chroma / Math.sqrt(massA * massB) - 0.5 : 0;
  return { distance: gridDistance(a, b), overlap, accent };
}

type Encoded = {
  vector: Vector; bank: Map<string, Vector>; subject?: Vector; words?: string[];
  grid?: Buffer; grids?: Map<string, Buffer>;
};
type Grid = { grid: Buffer; bank: Map<string, Buffer> };
type Match = { row: Appearance; score: number; reasons: string[] };

// 仅在本轮有效的视角上估计图库共有方向。图库或向量换批后重新计算。
// 不把向量库中已撤下、未核准或本次留出的图片带入排序。
type Looks = Map<string, Appearance>;
const backgrounds = new WeakMap<Looks, { bank: Encoded["bank"]; mean: Float32Array }>();
function commonDirection(looks: Looks, bank: Encoded["bank"]) {
  const previous = backgrounds.get(looks);
  if (previous?.bank === bank) return previous.mean;
  const mean = new Float32Array(512);
  let count = 0;
  for (const row of looks.values()) {
    for (const file of row.files) {
      const view = bank.get(file);
      if (!view) continue;
      count++;
      for (let i = 0; i < mean.length; i++) mean[i] += view.bytes[i] / view.norm;
    }
  }
  // 小样本不具备估计共性背景的代表性。
  if (count < 96) mean.fill(0);
  else for (let i = 0; i < mean.length; i++) mean[i] /= count;
  backgrounds.set(looks, { bank, mean });
  return mean;
}

function match(row: Appearance, photo: Encoded | Grid, lines: string[], mean?: Float32Array) {
  let best: Match | undefined;
  if (!("vector" in photo)) {
    for (const file of row.files) {
      const grid = photo.bank.get(file);
      if (!grid) continue;
      const { distance, overlap } = compareGrid(photo.grid, grid);
      const score = -distance + 5 * overlap;
      if (distance <= 36 && (!best || score > best.score)) best = { row, score, reasons: ["构图与配色相近"] };
    }
    return best;
  }
  const { code, brand } = textEvidence(row, lines);
  for (const file of row.files) {
    const view = photo.bank.get(file);
    if (!view) continue;
    const full = similarity(photo.vector, view);
    const subject = photo.subject ? similarity(photo.subject, view) : full;
    if (Math.max(full, subject) < 0.65) continue;
    const grid = photo.grids?.get(file);
    const color = grid && photo.grid ? compareGrid(photo.grid, grid) : undefined;
    const close = full > 0.9 && !!color && color.distance <= 9;
    let common = 0;
    if (mean) for (let i = 0; i < mean.length; i++) common += view.bytes[i] * mean[i];
    // 武器和轮廓可能被裁掉，整图保留较高权重。
    const visual = full * 0.6 + subject * 0.4 - 0.35 * common / view.norm;
    const score = visual + (close ? 0.18 : 0) + (code ? 0.14 : 0) + (brand ? 0.025 : 0)
      + (color ? 0.04 * color.accent + 0.012 * (color.overlap - 0.8)
        + 0.006 * Math.max(0, 1 - color.distance / 40) : 0);
    if (best && score <= best.score) continue;
    const reasons = [subject > full + 0.03 ? "主体相似" : "外观相似"];
    if (code) reasons.push("图片编号匹配");
    if (brand) reasons.push("图片品牌匹配");
    best = { row, score, reasons };
  }
  return best;
}

const order = (a: Match, b: Match) => b.score - a.score || a.row.id.localeCompare(b.row.id);
export async function imageHits(looks: Map<string, Appearance>, photo: Encoded | Grid, signal?: AbortSignal) {
  signal?.throwIfAborted();
  const mean = "vector" in photo ? commonDirection(looks, photo.bank) : undefined;
  const candidates: Match[] = [];
  const lines = "vector" in photo && photo.words
    ? [...new Set(photo.words.flatMap(w => [w, ...numbers(w)]).map(compact))] : [];
  let seen = 0;
  for (const row of looks.values()) {
    if (seen++ % 256 === 0) {
      await setImmediate();
      signal?.throwIfAborted();
    }
    const found = match(row, photo, lines, mean);
    if (found) candidates.push(found);
  }
  // 归并发生在截断之前，避免同版重复档案挤占返回名额。
  const groups = new Map<string, Match>();
  for (const hit of candidates.sort(order)) {
    const key = hit.row.identity?.group ?? hit.row.id;
    const existing = groups.get(key);
    if (!existing && groups.size < 12) groups.set(key, hit);
    else if (existing && !existing.reasons.includes("同款已归并")) existing.reasons.push("同款已归并");
  }
  return [...groups.values()].map(({ row, reasons }) => ({ id: row.id, reasons }));
}
