import { z } from "zod";
import type { Kit } from "./types";

const wish = z.object({ id: z.string(), name: z.string(), remind: z.boolean(), since: z.string() });
const schema = z.object({
  wishes: z.array(wish),
  brands: z.array(z.object({ name: z.string(), seen: z.array(z.string()) })),
  read: z.array(z.string()),
});
export type Watch = z.infer<typeof schema>;
export const emptyWatch: Watch = { wishes: [], brands: [], read: [] };

export function parseWatch(raw: string | null): Watch {
  if (!raw) return emptyWatch;
  try { return schema.parse(JSON.parse(raw)); } catch { return emptyWatch; }
}

// 发售日以北京时间的自然日计算，不将年月、待定或无效日期推算为某天。
export function today(now = Date.now()) {
  return new Date(now + 8 * 3600000).toISOString().slice(0, 10);
}

const releaseDate = z.iso.date();

export function releaseDays(date: string | undefined, day: string) {
  if (!date || !releaseDate.safeParse(date).success) return null;
  return (Date.parse(date) - Date.parse(day)) / 86400000;
}

export function releaseLabel(date: string | undefined, day: string) {
  const days = releaseDays(date, day);
  if (days === null) return "";
  if (!days) return "今日发售";
  if (days < 0) return "已发售";
  return days <= 7 ? days + " 天后发售" : date + " 预计发售";
}

export function watchUpdates(watch: Watch, kits: Kit[], day: string) {
  const index = new Map(kits.map(kit => [kit.id, kit]));
  const seen = new Map(watch.brands.map(b => [b.name, new Set(b.seen)]));
  const fresh = kits.filter(k => k.brand && seen.has(k.brand) && !seen.get(k.brand)?.has(k.id));
  const alerts = watch.wishes.flatMap(w => {
    const kit = index.get(w.id);
    if (!w.remind || !kit?.releaseDate || kit.releaseDate < w.since) return [];
    const days = releaseDays(kit.releaseDate, day);
    if (days === null || days < 0 || days > 7) return [];
    const key = [w.id, kit.releaseDate, days > 0 ? "soon" : "due"].join("/");
    if (watch.read.includes(key)) return [];
    return [{ key, kit, days, label: releaseLabel(kit.releaseDate, day) }];
  }).sort((a,b) => Math.abs(a.days) - Math.abs(b.days));
  return { fresh, alerts, index };
}

export function acknowledge(watch: Watch, updates: ReturnType<typeof watchUpdates>): Watch {
  return {
    ...watch,
    read: [...new Set([...watch.read, ...updates.alerts.map(a => a.key)])],
    brands: watch.brands.map(b => ({
      ...b, seen: [...new Set([...b.seen, ...updates.fresh.filter(k => k.brand === b.name).map(k => k.id)])],
    })),
  };
}
