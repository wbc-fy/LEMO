import "server-only";
import { hash, publicBase, type Kit } from "../knowledge/public-index";
import { resolveTags, usable, type Decision } from "./model";
import { z } from "zod";
const schema = z.object({
  totalPages: z.number().int(),
  items: z.array(
    z.object({
      kit: z.string(),
      edition: z.string(),
      payload: z.string(),
      head: z.string(),
    }),
  ),
});
// 只取公开结论，不读取玩家账号、提议内容、审核人。
export async function readReviews() {
  const byEdition = new Map<string, Decision>();
  const signal = AbortSignal.timeout(9000);
  for (let page = 1; ; page++) {
    const response = await fetch(
      publicBase() +
        "/api/collections/kit_tag_decisions/records?sort=id&fields=kit,edition,payload,head&perPage=500&page=" +
        page,
      { cache: "no-store", signal, redirect: "error" },
    );
    if (!response.ok) throw Error("标签核验记录读取失败");
    const data = schema.parse(await response.json());
    for (const row of data.items)
      byEdition.set(row.kit + "|" + row.edition, row);
    if (page >= data.totalPages) break;
  }
  return {
    byEdition,
    version: hash(JSON.stringify([...byEdition.values()].map((d) => d.head))),
  };
}
export type Reviews = Awaited<ReturnType<typeof readReviews>>;
export function reviewed(base: Kit, raw: Kit, reviews: Reviews) {
  const edition = base.tagEdition || base.updated;
  const decision = reviews.byEdition.get(base.id + "|" + edition);
  const views =
    raw.views ?? (raw.visual ? [{ tags: raw.visual.split("、") }] : []);
  const snapshot = resolveTags(base.id, edition, views, decision);
  snapshot.revision = hash(JSON.stringify([snapshot.revision, snapshot.tags]));
  if (!decision || !JSON.parse(decision.payload).length)
    return { result: raw, snapshot };
  const valid = snapshot.tags.filter(usable);
  const allowed = new Set(valid.map((t) => t.label));
  const checked = valid
    .filter((t) => t.status === "verified")
    .map((t) => t.label);
  const ai = valid.filter((t) => t.status !== "verified").map((t) => t.label);
  const visual = [
    checked.length ? "已核验：" + checked.join("、") : "",
    ai.length ? "图库识别（仅供参考）" + ai.join("、") : "",
  ]
    .filter(Boolean)
    .join("。");
  const result = {
    ...raw,
    visual,
    views: raw.views?.map((v) => ({
      ...v,
      tags: v.tags.filter((l) => allowed.has(l)),
    })),
    text: base.text + (visual ? " · " + visual : ""),
    search: [base.search, raw.zh, visual].join("|"),
  };
  return { result, snapshot };
}
