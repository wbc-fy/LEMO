import { kitHref } from "./siteTags";
import { siteKit } from "@lemo/cabinet/links";
import { z } from "zod";
import type { Kit } from "./types";
import { formatPlan, planChange, releaseKey, type Release } from "./kitReleases";

const wish = z.object({ id: z.string(), name: z.string(), remind: z.boolean(), since: z.string(), plan:z.string().optional(), release:z.string().optional() });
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

export function wishFor(watch: Watch, id: string, release?: string) {
  return watch.wishes.find(w=>w.id===id || (!!release && (w.release===release || w.id===release)));
}

export function watchUpdates(watch: Watch, kits: Kit[], day: string, releases: Release[] = []) {
  const plans = new Map<string,Release>();
  for(const item of releases) {
    plans.set(releaseKey(item),item);
    if(item.kitId) plans.set(item.kitId,item);
  }
  const changes: {id:string; name:string; label:string; date:string; href:string}[] = [];
  const index = new Map(kits.map(kit => [kit.id, kit]));
  const seen = new Map(watch.brands.map(b => [b.name, new Set(b.seen)]));
  const fresh = kits.filter(k => !siteKit(k.id) && k.brand && seen.has(k.brand) && !seen.get(k.brand)?.has(k.id));
  for (const w of watch.wishes) {
    const item = plans.get(w.id) ?? (w.release ? plans.get(w.release) : undefined);
    if(item) {
      plans.set(w.id,item);
      const linked = item.kitId && index.get(item.kitId);
      if(linked) index.set(w.id,linked);
    }
    const date = item?.date ?? (!w.release ? index.get(w.id)?.releaseDate : undefined);
    if (!date || (!item && !releaseDate.safeParse(date).success) || !w.remind || date===w.plan || w.plan===undefined) continue;
    const label = w.plan ? planChange(w.plan,date)+" · "+formatPlan(w.plan)+" → "+formatPlan(date)
      : "公布档期 · "+formatPlan(date);
    changes.push({id:w.id, name:w.name,label,date,href:item?"/kits/new#"+releaseKey(item):kitHref(w.id)});
  }
  const alerts = watch.wishes.flatMap(w => {
    const plan = plans.get(w.id);
    const kit = plan ? {id:w.id,name:w.name,releaseDate:plan.date} : !w.release ? index.get(w.id) : undefined;
    if (!w.remind || !kit?.releaseDate || kit.releaseDate < w.since) return [];
    const days = releaseDays(kit.releaseDate, day);
    if (days === null || days < 0 || days > 7) return [];
    const key = [w.id, kit.releaseDate, days > 0 ? "soon" : "due"].join("/");
    if (watch.read.includes(key)) return [];
    return [{ key, kit, days, label: (plan ? "计划" : "") + releaseLabel(kit.releaseDate, day), href:plan?"/kits/new#"+releaseKey(plan):kitHref(w.id) }];
  }).sort((a,b) => Math.abs(a.days) - Math.abs(b.days));
  return { fresh, alerts, index, plans, changes };
}

export function acknowledge(watch: Watch, updates: ReturnType<typeof watchUpdates>): Watch {
  return {
    ...watch,
    wishes: watch.wishes.map(w=>{
      const change=updates.changes.find(item=>item.id===w.id);
      return change ? {...w,plan:change.date} : w;
    }),
    read: [...new Set([...watch.read, ...updates.alerts.map(a => a.key)])],
    brands: watch.brands.map(b => ({
      ...b, seen: [...new Set([...b.seen, ...updates.fresh.filter(k => k.brand === b.name).map(k => k.id)])],
    })),
  };
}
