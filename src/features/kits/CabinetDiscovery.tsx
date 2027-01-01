"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import Cover from "@/components/ui/Cover";
import { IconChevronRight } from "@/components/ui/Icons";
import { useCabinetKits } from "@/features/modparts/KitMarket";
import { modPartCover } from "@/features/modparts/ModPartCard";
import { kitsByIds } from "@/lib/api/kits/search";
import { listModPartsPage } from "@/lib/api/modparts/catalog";
import { kitPosts } from "@/lib/api/posts/queries";
import type { CoverStyle } from "@/lib/types";
import { tagKey } from "@/lib/siteTags";
import { siteKit } from "@lemo/cabinet/links";
import { fitsKit } from "@/lib/modPartFits";
import styles from "./discovery.module.css";

type Pick = { title: string; href: string; kind: string; kit: string; cover?: CoverStyle };

async function suggestions(ids: string[]) {
  const [notes, parts, kits] = await Promise.all([
    kitPosts(ids, null, 1, 6).catch(() => null),
    listModPartsPage({ kitIds: ids, perPage: 6, strict: true }).catch(() => null),
    kitsByIds(ids).catch(() => []),
  ]);
  const names = new Map(kits.map(kit => [kit.id, kit.name]));
  const entries: Pick[] = [];
  for (let i = 0; i < 6; i++) {
    const part = parts?.parts[i];
    const version = part?.kitIds.find(id => ids.includes(id)) ?? (part && kits.find(kit => fitsKit(part, kit))?.id);
    if (part && version) entries.push({
      title: part.title, href: "/mod-parts/" + encodeURIComponent(part.id),
      kind: part.effectPhotos[0]?.url.startsWith("/demo-parts/") ? "适配改件 · AI 示意" : "适配改件",
      kit: names.get(version) ?? "", cover: part.effectPhotos[0]?.url ? modPartCover(part) : undefined,
    });
    const note = notes?.items[i];
    const target = note?.kitId || ids.find(id => siteKit(id) && note?.siteTags?.includes(tagKey({kind:"kit",value:id})));
    if (note && target && ids.includes(target)) entries.push({
      title: note.title, href: "/posts/" + encodeURIComponent(note.id),
      kind: note.tags?.includes("教程") ? "制作教程" : "玩家作品",
      kit: names.get(target) ?? "", cover: note.covers?.find(c => c.url),
    });
  }
  return entries.slice(0, 6);
}

function Rail({ versions, inline }: { versions: string; inline: boolean }) {
  const [items, setItems] = useState<Pick[]>([]);
  useEffect(() => {
    let active = true;
    suggestions(JSON.parse(versions)).then(rows => { if (active) setItems(rows); });
    return () => { active = false; };
  }, [versions]);
  if (!items.length) return null;
  const title = inline ? "同款灵感" : "展柜同款";
  return (
    <section className={inline ? styles.inline : styles.home} aria-label={title}>
      <div className={styles.head}>
        <strong>{title}</strong>
        {!inline && <Link href="/cabinet">我的展柜 <IconChevronRight size={14} /></Link>}
      </div>
      <div className={styles.track}>
        {items.map(item => (
          <Link href={item.href} key={item.href} className={styles.item}>
            {item.cover && <Cover cover={item.cover} ratio="1-1" />}
            <span>
              <small className="lm-ellipsis-1">{item.kind}</small>
              <strong className="lm-ellipsis-2">{item.title}</strong>
              {!inline && item.kit && <small className="lm-ellipsis-1">{item.kit}</small>}
            </span>
          </Link>
        ))}
      </div>
    </section>
  );
}

export function ModelSuggestions({ id }: { id: string }) {
  return <Rail key={id} versions={JSON.stringify([id])} inline />;
}

export default function CabinetDiscovery() {
  const owned = useCabinetKits();
  if (!owned.size) return null;
  // 大展柜按天轮换，每次只查询一组型号，避免按每件藏品逐一请求。
  const ids = [...owned];
  const start = ids.length > 12 ? Math.floor(Date.now() / 86400000) * 12 % ids.length : 0;
  const versions = JSON.stringify(ids.slice(start).concat(ids.slice(0, start)).slice(0, 12));
  return <Rail key={versions} versions={versions} inline={false} />;
}
