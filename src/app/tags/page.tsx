import Link from "next/link";
import { notFound } from "next/navigation";
import TopBar from "@/components/ui/TopBar";
import Cover from "@/components/ui/Cover";
import { IconChevronRight } from "@/components/ui/Icons";
import { siteTag, tagHref, type SiteTag } from "@/lib/siteTags";
import { isFitScope } from "@/lib/modPartFits";
import { kitsByIds } from "@/lib/api/modparts/kitSearch";
import { getModPartPublic } from "@/lib/api/modparts/catalog";
import { size, taggedModels, taggedParts, taggedPosts, type Entry } from "@/lib/api/tagHub";
import type { Kit } from "@/lib/types";
import s from "./page.module.css";

export const metadata = { title: "站内标签" };
const tabs = [["posts", "帖子"], ["models", "藏品"], ["parts", "改件"]] as const;
const types = { brand: "品牌", line: "产品线", kit: "具体型号", part: "站内改件", market: "市场收录" };

async function describeTag(tag: SiteTag): Promise<{ title: string; kit?: Kit; href?: string } | null> {
  const { kind, value } = tag;
  if (kind === "kit") {
    const [kit] = await kitsByIds([value]);
    return kit ? { title: kit.name, kit, href: "/kits/" + value } : null;
  }
  if (kind === "part") {
    const part = await getModPartPublic(value);
    return part && (!part.status || part.status === "published") ? { title: part.title, href: "/mod-parts/" + value } : null;
  }
  if (kind === "market") {
    const { marketByIds } = await import("@/features/modparts/MarketParts");
    const [item] = marketByIds([value]);
    return item ? { title: item.title } : null;
  }
  if (kind === "line" && !isFitScope(value)) return null;
  return { title: value };
}

function Card({ item }: { item: Entry }) {
  const body = <>
    <div className={s.thumb}>
      {item.cover || item.image
        ? <Cover ratio="1-1" cover={item.cover ?? { url: item.image, gradient: ["#f5f5f5", "#fafafa"] }} artSize={28} />
        : <span>{item.title.slice(0, 36)}</span>}
    </div>
    <div className={s.caption}>
      <strong className="lm-ellipsis-2">{item.title}</strong>
      <small className="lm-ellipsis-1">{item.by}{item.external && " ↗"}</small>
    </div>
  </>;
  return item.external ? <a href={item.href} target="_blank" rel={item.via ? "noopener noreferrer nofollow sponsored" : "noopener noreferrer nofollow"}>{body}</a>
    : <Link prefetch={false} href={item.href}>{body}</Link>;
}

type Params = Record<string, string | string[] | undefined>;
export default async function TagPage({ searchParams }: { searchParams: Promise<Params> }) {
  const { type, value, tab, page } = await searchParams;
  const tag = typeof type === "string" && typeof value === "string" ? siteTag(type, value) : null;
  if (!tag) notFound();
  const current = tabs.find(([name]) => name === tab) ?? tabs[0];
  const index = typeof page === "string" && /^[1-9]\d{0,4}$/.test(page) ? Number(page) : 1;
  const base = tagHref(tag.kind, tag.value);
  const href = (n: number) => base + "&tab=" + current[0] + "&page=" + n;
  const info = await describeTag(tag);
  if (!info) notFound();
  const load = () => current[0] === "posts" ? taggedPosts(tag, index)
    : current[0] === "models" ? taggedModels(tag, index) : taggedParts(tag, index, info.kit);
  const result = await load().catch(() => null);
  const total = Math.ceil((result?.total ?? 0) / size);
  return <>
    <TopBar showBack title="站内标签" />
    <div className={"lm-page " + s.root}>
      <header className={s.heading}>
        <small>{types[tag.kind]}</small>
        <h1><span>#</span>{info.title}</h1>
        {info.href && <Link href={info.href}>{tag.kind === "kit" ? "型号资料" : "改件详情"}<IconChevronRight size={14} /></Link>}
      </header>
      <nav aria-label="标签内容" className={s.tabs}>
        {tabs.map(([name, label]) => <Link key={name} prefetch={false} replace href={base + "&tab=" + name}
          aria-current={name === current[0] ? "page" : undefined}>{label}</Link>)}
      </nav>
      {!result ? <p className={s.empty}>加载失败，<a href={href(index)}>重试</a></p> :
        result.items.length ? <div className={s.grid} data-tag-results={current[0]}>{result.items.map(item => <Card key={item.href} item={item} />)}</div>
        : <p className={s.empty}>暂无相关{current[1]}</p>}
      {(index > 1 || total > 1) && <nav aria-label="分页" className={s.pages}>
        {index > 1 && <Link href={href(Math.max(1, Math.min(total, index - 1)))}>上一页</Link>}
        {total >= index && <span>{index} / {total}</span>}
        {index < total && <Link href={href(index + 1)}>下一页</Link>}
      </nav>}
    </div>
  </>;
}
