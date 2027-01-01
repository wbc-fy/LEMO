"use client";
import { businessApi } from "@/lib/edition/business";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { apiConfig } from "@/lib/config";
import type { LookCard, LookMemory, LookResponse } from "@/lib/kitLooks";
import { useSiteCatalog } from "./useSiteCatalog";
import { siteKit } from "@lemo/cabinet/links";
import { kitHref } from "@/lib/siteTags";
import styles from "./similar.module.css";

export function useSimilarKits(id?: string) {
  const read = useCallback(async () => id ? (await import("./catalogLooks")).catalogLooks(id) : [], [id]);
  const matches = useSiteCatalog(id && siteKit(id) ? read : null);
  const [data, set] = useState<{
    id: string;
    memory: LookMemory;
    items: LookCard[];
  }>();
  useEffect(() => {
    set(undefined);
    if (!id || siteKit(id) || apiConfig.backend === "mock") return;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 6000);
    // 只查询正在展示的公开型号，绝不逐条回传历史。
    fetch(businessApi("/api/kits/similar?id=" + encodeURIComponent(id)), {
      signal: controller.signal,
      credentials: "omit",
      referrerPolicy: "no-referrer",
    })
      .then(async (response) => {
        if (!response.ok) return;
        const result: LookResponse = await response.json();
        if (
          controller.signal.aborted ||
          result.id !== id ||
          !result.items?.length
        )
          return;
        const matches = result.items.map(({ id, key, strength }) => ({
          id,
          key,
          strength,
        }));
        set({
          id,
          items: result.items.slice(0, 4),
          memory: { source: result.source, bank: result.bank, matches },
        });
      })
      .catch(() => {})
      .finally(() => clearTimeout(timer));
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [id]);
  if (id && siteKit(id)) return {id, items: matches ?? [], memory: undefined};
  return data?.id === id ? data : undefined;
}
function Match({ item }: { item: LookCard }) {
  const [failed, set] = useState(false);
  return (
    <Link href={kitHref(item.id)} prefetch={false} className={styles.card}>
      <span className={styles.art}>
        {item.image && !failed ? (
          <img
            src={item.image}
            alt=""
            loading="lazy"
            onError={() => set(true)}
          />
        ) : (
          item.brand
        )}
      </span>
      <span className={styles.brand}>{item.brand}</span>
      <strong>{item.name}</strong>
      <span className={styles.reason}>
        {item.verified.length
          ? "共同特征 · " + item.verified.slice(0, 2).join("、")
          : "图库外观相近"}
      </span>
      {item.image && !failed && item.credit && (
        <small>图源 · {item.credit}</small>
      )}
    </Link>
  );
}
export function SimilarKits({ items }: { items?: LookCard[] }) {
  if (!items?.length) return null;
  return (
    <section
      className={"lm-product-panel " + styles.panel}
      aria-label="跨品牌相似款"
    >
      <h2>其他品牌的相似款</h2>
      <p>按图库外观或已核验特征推荐。配件和规格请查看各款详情。</p>
      <div className={styles.grid}>
        {items.map((item) => (
          <Match key={item.id} item={item} />
        ))}
      </div>
    </section>
  );
}
