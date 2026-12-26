"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { certifiedDesignersUrl } from "@/lib/kitMarket";
import AvatarLink from "@/components/ui/AvatarLink";
import ExploreHeader from "@/components/ui/ExploreHeader";
import SearchInput from "@/components/ui/SearchInput";
import { EmptyState, ErrorBox, SkeletonRows } from "@/components/ui/States";
import { getPublishedModPartsByIds } from "@/lib/api/modparts";
import { modPartCoverPalette } from "@/lib/config";
import { pb } from "@/lib/pocketbase";
import type { ModPart } from "@/lib/types";
import { honors, Insignia, Seal } from "./DesignerBadges";
import ModPartCard from "./ModPartCard";
import { IconChevronLeft } from "@/components/ui/Icons";
import styles from "./Honors.module.css";

type Designer = { id: string; name: string; handle: string; avatar: string; codes: string };
type Feed<T> = { designers: Designer[]; works: T[]; more: boolean };
type Entry = { id: string; owner: string; rev: number };

async function load(q: string, page: number): Promise<Feed<ModPart>> {
  const feed = await pb().send<Feed<Entry>>("/api/lemo/designer-honors", {
    method: "GET", query: { q, page }, requestKey: null,
  });
  const parts = await getPublishedModPartsByIds(feed.works.map(w => w.id));
  const works = feed.works.flatMap(w => parts.filter(p => p.id === w.id && p.authorId === w.owner && p.rev === w.rev));
  return { ...feed, works };
}

export default function CertifiedDesigners({ discovery }: { discovery: string }) {
  const [searching, setSearching] = useState(false);
  const [q, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const [retry, refresh] = useState(0);
  const [feed, setFeed] = useState<Feed<ModPart>>();
  const [failed, setFailed] = useState(false);
  function search(value: string) { setQuery(value); setPage(1); }
  useEffect(() => {
    const update = () => refresh(i => i + 1);
    window.addEventListener("focus", update);
    return () => window.removeEventListener("focus", update);
  }, []);
  useEffect(() => {
    let live = true;
    setFailed(false);
    setFeed(undefined);
    const timer = setTimeout(() => {
      load(q.trim(), page).then(data => { if (live) setFeed(data); }).catch(error => {
        if (!live) return;
        if (error?.status === 404) setFeed({designers: [], works: [], more: false});
        else setFailed(true);
      });
    }, q ? 250 : 0);
    return () => { live = false; clearTimeout(timer); };
  }, [q, page, retry]);
  return <>
    <ExploreHeader partsHref={certifiedDesignersUrl(discovery)} open={searching} toggle={() => { search(""); setSearching(!searching); }} />
    <div className="lm-page lm-page--discovery">
      <div className={styles.titleBar}>
        <Link href={discovery} replace aria-label="返回改件"><IconChevronLeft size={20} /></Link>
        <h1><Seal size={20} />认证设计师</h1>
      </div>
      <div className={styles.content}>
        {searching && <SearchInput value={q} onChange={search} placeholder="搜索设计师、改件" ariaLabel="搜索设计师、改件" />}
        {failed ? <ErrorBox title="认证分区加载失败" desc="请稍后重试" onRetry={() => refresh(i=>i+1)} /> :
          !feed ? <SkeletonRows count={3} /> : <>
          {feed.designers.length > 0 && <div className={styles.directory}>
            {feed.designers.map(d => <div className={styles.person} key={d.id}>
              <AvatarLink handle={d.handle} name={d.name} size={56} artSize={24}
                cover={d.avatar ? { gradient: modPartCoverPalette[0], url: pb().files.getURL({ collectionName: "users", id: d.id }, d.avatar) } : undefined} />
              <Link href={"/u/"+encodeURIComponent(d.handle)} className="lm-ellipsis-1">{d.name || d.handle}</Link>
              <Insignia code={honors.find(h => h !== "certified" && d.codes.split(",").includes(h)) || "certified"} />
            </div>)}
          </div>}
          {feed.works.length ? <>
            <h2 className={styles.heading}>认证作品</h2>
            <div className={styles.grid}>{feed.works.map(part => <ModPartCard key={part.id} part={part} showLikeCount />)}</div>
          </> : <EmptyState icon={<Seal size={42} />}
            text={q || page > 1 ? "没有更多匹配的作品" : feed.designers.length ? "暂无认证作品" : "暂无认证设计师"}
            action={q ? <button className={styles.action} onClick={() => search("")}>清空搜索</button> :
              <Link className={styles.action} href={discovery}>去发现看看</Link>} />}
          {(page > 1 || feed.more) && <div className={styles.row}>
            <button className={styles.action} disabled={page === 1} onClick={() => setPage(page-1)}>上一页</button>
            <span>{page}</span>
            <button className={styles.action} disabled={!feed.more} onClick={() => setPage(page+1)}>下一页</button>
          </div>}
        </>}
      </div>
    </div>
  </>;
}
