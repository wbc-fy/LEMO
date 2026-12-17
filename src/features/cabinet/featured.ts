import type { OwnedModel } from "@/lib/types";

export const featuredKey = (ownerId: string) => "lemo.cabinet.featured.v1." + ownerId;
export const maxFeatured = 5;
export const coverSource = (model: OwnedModel) => model.cover.url || model.photos?.[0]?.url;

// 偏好仅引用藏品 ID。展品来源始终限制在当前账号可见的有图记录中。
export function featuredIds(raw: unknown, models: OwnedModel[]): string[] {
  if (!Array.isArray(raw)) return [];
  const available = new Set(models.filter(coverSource).map((m) => m.id));
  return [...new Set(raw.filter((id): id is string => typeof id === "string" && available.has(id)))].slice(
    0,
    maxFeatured,
  );
}

export function exhibition(models: OwnedModel[], ids: string[], failed: string[]) {
  const visible = models.filter((m) => {
    const url = coverSource(m);
    return url && !failed.includes(url);
  });
  const byId = new Map(visible.map((m) => [m.id, m]));
  const chosen = ids.flatMap((id) => byId.get(id) ?? []);
  if (chosen.length) return chosen;
  // 仅在纯演示数据里默认展示横幅样片。
  const demo = visible.findIndex((m) => coverSource(m) === "/cabinet/comet.webp");
  if (demo > 0 && visible.every((m) => /^om\d+$/.test(m.id))) visible.unshift(...visible.splice(demo, 1));
  return visible;
}
