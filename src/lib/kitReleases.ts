import { z } from "zod";
import seed from "./kitReleaseSeed.json" with { type: "json" };

const period = z.union([z.iso.date(),z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/)]);
export const releaseSchema = z.object({
  jan:z.string().regex(/^\d{13}$/),
  brand:z.enum(["寿屋","万代"]),
  group:z.enum(["机娘","机甲","其他模型"]),
  name:z.string().trim().min(2).max(180).regex(/^[^<>\r\n]+$/),
  date:period,
  previous:period.optional(),
  checked:z.iso.date(),
  kitId:z.string().regex(/^[a-z0-9]{15}$/).optional(),
});
export type Release = z.infer<typeof releaseSchema>;
export const releaseList = z.array(releaseSchema).max(1500);
export const initialReleases = releaseList.parse(seed);
export function releaseLink(item: Release) {
  return item.brand === "寿屋" ? "https://www.kotobukiya.co.jp/product/detail/p"+item.jan+"/"
    : "https://www.bandaispirits.co.jp/products/search/detail.php?prd_id="+item.jan+"000&grp_id=5325";
}
export function releaseKey(item: Pick<Release,"brand"|"jan">) {
  return (item.brand === "寿屋" ? "koto-" : "bandai-") + item.jan;
}
export function formatPlan(date: string) {
  return date.replace(/^(\d{4})-0?(\d+)(?:-0?(\d+))?$/,(_,year,month,day) =>
    year+"年"+month+"月"+(day ? day+"日" : ""));
}
export function planChange(old: string, date: string) {
  if (old.length===7 && date.startsWith(old+"-")) return "日期已确定";
  if (date.length===7 && old.startsWith(date+"-")) return "改为月度预告";
  return date>old ? "档期推迟" : "档期提前";
}

export function combineReleases(rows: Release[], base=initialReleases) {
  const items = new Map(base.map(item=>[releaseKey(item),item]));
  for (const row of rows) {
    const key = releaseKey(row);
    const old = items.get(key);
    if (old && old.checked > row.checked) continue;
    items.set(key, {...row, name:old?.name ?? row.name, group:old?.group ?? row.group});
  }
  return Array.from(items.values()).sort((a,b)=>a.date.localeCompare(b.date) || a.jan.localeCompare(b.jan));
}
