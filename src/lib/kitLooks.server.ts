import "server-only";
import { setImmediate } from "node:timers/promises";
import { similarity, type Vector } from "./knowledge/clip";
import { describeFeatures, rankLooks, type Appearance, type LookFeature } from "./kitLookRanking";
import { coverPath } from "./publicKitCovers";
import { listCover } from "./listCover";

export type { Appearance } from "./kitLookRanking";
type Feature = LookFeature<Vector>;

function mean(views: Vector[]) {
  if (views.length <= 1) return views[0];
  const avg = new Float32Array(512);
  for (const v of views)
    for (let i = 0; i < 512; i++) avg[i] += v.bytes[i] / v.norm;
  const max = avg.reduce((m, x) => Math.max(m, Math.abs(x)), 0);
  if (!max) return;
  const bytes = Int8Array.from(avg, (x) => Math.round((127 * x) / max));
  return { bytes, norm: Math.sqrt(bytes.reduce((sum, x) => sum + x * x, 0)) };
}
// 以整款的多个视角为准，至少三张图时去掉明显偏离其余视角的展示图。
export function representative(views: Vector[]) {
  const first = mean(views);
  if (!first || views.length < 3) return first;
  const central = views.filter((v) => similarity(v, first) >= 0.65);
  return central.length > views.length / 2 && central.length < views.length
    ? mean(central)
    : first;
}
export function describeLook(
  entry: Appearance,
  bank?: Map<string, Vector>,
): Feature {
  const views = bank
    ? [...new Set(entry.files)].flatMap((file) => bank.get(file) ?? [])
    : [];
  return {
    ...describeFeatures(entry),
    vector: representative(views),
  };
}
export function nearest(source: Feature, pool: Iterable<Feature>) {
  return rankLooks(source, pool, similarity);
}

let cache:
  | {
      entries: Map<string, Appearance>;
      bank?: Map<string, Vector>;
      task: Promise<Map<string, Feature>>;
    }
  | undefined;
export async function recommendations(
  id: string,
  entries: Map<string, Appearance>,
  bank?: Map<string, Vector>,
) {
  if (!entries.has(id)) return [];
  if (cache?.entries !== entries || cache.bank !== bank) {
    const task = (async () => {
      const result = new Map<string, Feature>();
      for (const [key, entry] of entries) {
        if (result.size % 128 === 0) await setImmediate();
        result.set(key, describeLook(entry, bank));
      }
      return result;
    })();
    cache = { entries, bank, task };
  }
  const pool = await cache.task;
  return nearest(pool.get(id)!, pool.values());
}
export function lookFiles(id: string, images: string[]) {
  return images
    .filter((path) => path.startsWith(coverPath + id + "-"))
    .map((path) => path.slice(coverPath.length));
}
export const thumb = (files: string[]) =>
  files.length ? listCover(coverPath + files[0]) : undefined;
