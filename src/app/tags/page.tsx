import { capabilities } from "@/lib/edition/capabilities";
import Link from "next/link";
import { notFound } from "next/navigation";
import TopBar from "@/components/ui/TopBar";
import { catalogAccess } from "@/lib/edition/access";
import { siteKit } from "@lemo/cabinet/links";
import { communitySections } from "@/features/kits/siteListing";
import TagResults from "./TagResults";
import SiteKit, { FamilyResults, PartModels } from "./SiteKit";
import { IconChevronRight } from "@/components/ui/Icons";
import { siteTag, tagHref, type SiteTag } from "@/lib/siteTags";
import { isFitScope } from "@/lib/modPartFits";
import { kitsByIds } from "@/lib/api/kits/search";
import { getModPartPublic } from "@/lib/api/modparts/catalog";
import { taggedModels, taggedParts, taggedPosts } from "@/lib/api/tagHub";
import type { Kit } from "@/lib/types";
import s from "./page.module.css";

export const metadata = { title: "站内标签" };
const tabs = [["posts", "帖子"], ["models", "藏品"], ["parts", "改件"]] as const;
const loadMarket = () => import("@/features/modparts/MarketParts");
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
    const { marketByIds } = await loadMarket();
    const [item] = marketByIds([value]);
    return item ? { title: item.title } : null;
  }
  if (kind === "line" && !isFitScope(value)) return null;
  return { title: value };
}

type Params = Record<string, string | string[] | undefined>;
export default async function TagPage({ searchParams }: { searchParams: Promise<Params> }) {
  const { type, value, tab, page } = await searchParams;
  if (typeof type !== "string" || typeof value !== "string") notFound();
  const index = typeof page === "string" && /^[1-9]\d{0,4}$/.test(page) ? Number(page) : 1;
  if (type === "kit" && siteKit(value)) {
    if (!catalogAccess.acceptsKit(value)) notFound();
    const kitTabs = [...tabs, ...communitySections.filter(row=>row.key!=="parts").map(({key,label})=>[key,label] as const)];
    const current = kitTabs.find(([name]) => name === tab) ?? tabs[1];
    return <SiteKit key={value + "/" + index + current[0]} reference={value} index={index} current={current} tabs={kitTabs} />;
  }
  const tag = siteTag(type, value);
  if (!tag) notFound();
  const visible = !capabilities.communityPosts ? tabs.filter(([name]) => name !== "posts") : tabs;
  const current = visible.find(([name]) => name === tab) ?? visible[0];
  const base = tagHref(tag.kind, tag.value);
  const info = await describeTag(tag);
  if (!info) notFound();
  const load = () => current[0] === "posts" ? taggedPosts(tag, index)
    : current[0] === "models" ? taggedModels(tag, index) : taggedParts(tag, index, loadMarket, info.kit);
  const pairedPart = catalogAccess.siteCatalog && tag.kind === "part" && current[0] === "models";
  const result = pairedPart ? null : await load().catch(() => null);
  const content = <TagResults result={result} index={index} base={base} kind={current[0]} label={current[1]} />;
  return <>
    <TopBar showBack title="站内标签" />
    <div className={"lm-page " + s.root}>
      <header className={s.heading}>
        <small>{types[tag.kind]}</small>
        <h1><span>#</span>{info.title}</h1>
        {info.href && <Link href={info.href}>{tag.kind === "kit" ? "型号资料" : "改件详情"}<IconChevronRight size={14} /></Link>}
      </header>
      <nav aria-label="标签内容" className={s.tabs}>
        {visible.map(([name, label]) => <Link key={name} prefetch={false} replace href={base + "&tab=" + name}
          aria-current={name === current[0] ? "page" : undefined}>{label}</Link>)}
      </nav>
      {pairedPart ? <PartModels key={value + "/" + index} id={value} index={index} />
        : catalogAccess.siteCatalog && (tag.kind === "brand" || tag.kind === "line")
          ? <FamilyResults tag={tag} index={index} current={current}>{content}</FamilyResults> : content}
    </div>
  </>;
}
