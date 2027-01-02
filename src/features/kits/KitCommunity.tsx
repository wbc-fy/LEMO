"use client";
import { capabilities } from "@/lib/edition/capabilities";
import { communitySections } from "./siteListing";
import { communityPrefix } from "./communityPrefix";
import KitTags from "@/features/kitTags/KitTags";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { modPartCover } from "@/lib/modPartCover";
import Cover from "@/components/ui/Cover";
import { IconChevronRight, IconShare, IconWrench } from "@/components/ui/Icons";
import { listModPartsPage } from "@/lib/api/modparts/catalog";
import { kitPosts } from "@/lib/api/posts/queries";
import { kitUrl } from "@/lib/kitMarket";
import { canPreviewModPart } from "@/lib/modPartAvailability";
import { formatCount } from "@/lib/utils";
import type { CoverStyle, Kit } from "@/lib/types";

const allSections = communitySections.map(section=>section.title);
type Section = typeof allSections[number];
const sections:Section[] = !capabilities.discussion ? allSections.filter(key => key === "适配改件") : allSections;
type Entry = { href: string; title: string; subtitle: string; cover?: CoverStyle };
const pageSize = 4;

async function loadPage(kit: Kit, section: Section, page: number, perPage: number) {
  const kitId = kit.id;
  if (section === "适配改件") {
    const result = await listModPartsPage({ kitId, currentKit: kit, page, perPage, strict: true });
    return {
      totalItems: result.totalItems,
      totalPages: result.totalPages,
      entries: result.parts.map(part => ({
        href: "/mod-parts/" + encodeURIComponent(part.id),
        title: part.title,
        subtitle: [part.effectPhotos[0]?.url.startsWith("/demo-parts/") && "AI 示意", part.authorName, part.category, canPreviewModPart(part) && "3D 体验"].filter(Boolean).join(" · "),
        cover: part.effectPhotos[0]?.url ? modPartCover(part) : undefined,
      })),
    };
  }
  const result = await kitPosts(kitId, section === "制作教程", page, perPage);
  return {
    totalItems: result.totalItems,
    totalPages: result.totalPages,
    entries: result.items.map(post => ({
      href: "/posts/" + encodeURIComponent(post.id),
      title: post.title,
      subtitle: post.authorName + " · " + formatCount(post.likes ?? 0) + " 人赞过",
      cover: post.covers?.find(cover => cover.url),
    })),
  };
}

type Pager = {index:number; size:number; render:(total:number)=>React.ReactNode};

function Results({ kit, section, report, pager, visible=true }: {
  kit:Kit; section:Section; visible?:boolean; report?:(section:Section,count:number)=>void; pager?:Pager;
}) {
  const index = pager?.index;
  const size = pager?.size;
  const [entries, setEntries] = useState<Entry[]>([]);
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const more = !pager && page * pageSize < total;
  const [attempt, setAttempt] = useState(0);
  const [status, setStatus] = useState<"loading" | "ready" | "failed">("loading");

  useEffect(() => {
    let active = true;
    // 页码变化时重新取得当前可见前缀，避免下架或插入引发偏移。大列表分批读取。
    async function refresh() {
      // 原标签链接携带页码，沿用指定页和每页条数，读取与展现共用档案面板。
      if (index && size) {
        const result = await loadPage(kit, section, index, size);
        if (!active) return;
        const expected = Math.max(0,Math.min(size,result.totalItems-(index-1)*size));
        if (result.entries.length!==expected || new Set(result.entries.map(item=>item.href)).size!==expected)
          throw Error("同款内容正在更新，请重试");
        setEntries(result.entries);
        setTotal(result.totalItems);
        return;
      }
      const limit = page * pageSize;
      const result = await communityPrefix<Entry>(limit,
        (page, size) => loadPage(kit, section, page, size), () => active);
      if (!active || !result) return;
      setEntries(result.entries);
      report?.(section, result.total);
      setTotal(result.total);
    }
    refresh().then(() => {
      if (!active) return;
      setStatus("ready");
    }).catch(() => {
      if (!active) return;
      if (page === 1) report?.(section, -1);
      setStatus("failed");
    });
    return () => { active = false; };
  }, [kit, section, page, attempt, report, index, size]);
  const id = kit.id;

  if (!visible) return null;
  const parts = section === "适配改件";
  return <>
    {entries.map(item => (
      <Link className="lm-kit-entry" key={item.href} href={item.href}>
        {item.cover ? <Cover cover={item.cover} ratio="1-1" /> : parts && (
          <span className="lm-kit-tool"><IconWrench size={21} /></span>
        )}
        <span className="lm-kit-entry-copy">
          <strong className="lm-ellipsis-2">{item.title}</strong>
          <small className="lm-meta lm-ellipsis-1">{item.subtitle}</small>
        </span>
        <IconChevronRight size={16} />
      </Link>
    ))}
    {status === "loading" && <p className="lm-meta" role="status">正在加载{section}…</p>}
    {status === "failed" && (
      <div className="lm-library-head">
        <p role="alert">{section}暂时无法加载</p>
        <button className="lm-product-link" type="button" onClick={() => {
          setStatus("loading");
          setAttempt(n => n + 1);
        }}>重试</button>
      </div>
    )}
    {status === "ready" && !entries.length && !more && (
      <p className="lm-meta" role="status">{parts ? "暂无适配改件" : section === "制作教程"
        ? "暂无教程"
        : "暂无作品"}</p>
    )}
    {status === "ready" && pager?.render(total)}
    <div className="lm-kit-community-foot">
      {status === "ready" && more && <button type="button" className="lm-product-link" onClick={() => {
        setStatus("loading");
        setPage(n => n + 1);
      }}>加载更多</button>}
      {report && (parts ? <Link className="lm-product-link" href={kitUrl(id)}>去改件市场 <IconChevronRight size={15} /></Link> :
        <Link className="lm-product-link" href={"/publish?kit=" + encodeURIComponent(id)}><IconShare size={16} />分享作品</Link>)}
    </div>
  </>;
}

export function KitSectionList({kit,section,pager}:{kit:Kit;section:Section;pager?:Pager}) {
  if (!sections.includes(section)) return null;
  return <Results key={kit.id+section+(pager?.index ?? "")} kit={kit} section={section} pager={pager} />;
}

// 详情带分页标签导航时只加载当前标签，不再并行渲染另一份同款列表。
export default function KitCommunity({ kit, children }: { kit: Kit; children?: React.ReactNode }) {
  return <><KitTags key={kit.id} id={kit.id} />{children ?? <CommunityPanel key={kit.id} kit={kit} />}</>;
}

function CommunityPanel({kit}:{kit:Kit}) {
  const [selected, setSection] = useState<Section>();
  const [counts, setCounts] = useState<Partial<Record<Section, number>>>({});
  const report = useCallback((key: Section, count: number) => {
    setCounts(prev => ({ ...prev, [key]: count }));
  }, []);
  const section = selected ?? sections.find(key => counts[key] === undefined || counts[key]! > 0) ?? sections[0];
  return (
    <section className="lm-product-panel lm-product-community" aria-label={!capabilities.discussion ? "适配改件" : "同款交流"}>
      <div className="lm-kit-switch" role="group" aria-label="查看同款内容">
        {sections.map(label => (
          <button type="button" key={label} aria-pressed={section === label}
            onClick={() => setSection(label)}>
            {label}{(counts[label] ?? 0) > 0 && <span> {formatCount(counts[label]!)}</span>}
          </button>
        ))}
      </div>
      {/* 仅挂载当前或已查看的栏目，切回时保留翻页进度。 */}
      {sections.map(label => (section===label || counts[label]!==undefined) &&
        <Results key={label} kit={kit} section={label} report={report} visible={section===label} />)}
    </section>
  );
}
