import { useMemo, useEffect, useState } from "react";
import type { Kit } from "@/lib/types";
import { getKits } from "@/lib/api";
import { kitLines } from "@/lib/kitLines";
import { pocketBuild } from "@/lib/pocketBuild";
import { apiConfig } from "@/lib/config";
export type Product = Kit & { imageSite?: string; imagePage?: string; lines?: string[]; terms?: string };
export type Guide = { name: string; items: Product[] };
export type Mode = "catalog" | "groups" | "series" | "goal" | "wish" | "virtual" | "fill" | "review" | "gaps";
export const image = (k: Product) => k.imageUrl || k.photos?.[0]?.url;
export function normal(v: string) {
  return v
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[\s-]+/g, "");
}
let cache: Promise<Product[]> | undefined;
export function catalog() {
  return (cache ??= products().catch((e) => {
    cache = undefined;
    throw e;
  }));
}
async function products() {
  if (!pocketBuild && apiConfig.backend === "mock" && process.env.NEXT_PUBLIC_CABINET_PREVIEW === "1") {
    const response = await fetch("/preview-catalog.json");
    if (response.ok) return (await response.json()) as Product[];
  }
  return getKits();
}
export function useBooks() {
  const [list, set] = useState<Product[]>([]),
    [failed, fail] = useState(false);
  useEffect(() => {
    let active = true;
    catalog()
      .then((rows) => {
        if (active) {
          set(rows);
          fail(!rows.length);
        }
      })
      .catch(() => {
        cache = undefined;
        if (active) fail(true);
      });
    return () => {
      active = false;
    };
  }, []);
  return useMemo(() => buildGuides(list, failed), [list, failed]);
}
export function buildGuides(list: Product[], failed = false) {
  const guides = new Map<string, Guide>();
  const kits = list.map((k) => {
    const lines = [...new Set(k.lines || kitLines(k))].filter((x) => x !== "其他系列");
    if (k.brand === "万代" && k.grade && lines.includes("高达")) lines.push(k.grade + " 高达");
    const item = {
      ...k,
      lines,
      terms: normal(
        [k.name, k.brand, k.productNo, k.grade, k.aliases, k.jan, k.scale, k.productType, ...lines].join(" "),
      ),
    };
    for (const line of new Set(lines)) {
      const name = (k.brand || "其他") + " / " + line;
      if (!guides.has(name)) guides.set(name, { name, items: [] });
      guides.get(name)!.items.push(item);
    }
    return item;
  });
  return { kits, guides, failed };
}
