import Link from "next/link";
import NoteCard from "@/components/post/NoteCard";
import BrowsePagination from "@/components/ui/BrowsePagination";
import BrowseSearch from "@/components/ui/BrowseSearch";
import BrowseFilterSheet from "@/components/ui/BrowseFilterSheet";
import Cover from "@/components/ui/Cover";
import { VerifyBadge } from "@/components/ui/Badges";
import { EmptyState } from "@/components/ui/States";
import TopBar from "@/components/ui/TopBar";
import ModelCard from "@/features/build/ModelCard";
import ModPartCard from "@/features/modparts/ModPartCard";
import { PartCoverStrip } from "@/features/modparts/PartCoverStrip";
import FollowButton from "@/features/profile/FollowButton";
import { getBuildModels } from "@/lib/api/build";
import { listModPartsPage } from "@/lib/api/modparts";
import { getPostsPaged } from "@/lib/api/posts/queries";
import { listDesigners } from "@/lib/api/designers";
import { featureFlags, modPartCategories } from "@/lib/config";

export const metadata = { title: "搜索", robots: { index: false, follow: true } };

const sections = [
  ...(featureFlags.modPartsIndex ? [{ key: "parts", label: "改件" }] : []),
  { key: "people", label: "设计师" },
  { key: "posts", label: "笔记" },
  { key: "models", label: "模型" },
];

export default async function SearchPage({ searchParams }: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const query = typeof params.q === "string" ? params.q.trim().slice(0, 80) : "";
  const type = sections.find((section) => section.key === params.type)?.key ?? "";
  const category = modPartCategories.find((item) => item !== "全部" && item === params.cat) ?? "";
  const parsedPage = typeof params.page === "string" ? Number(params.page) : 1;
  const page = type && Number.isSafeInteger(parsedPage) && parsedPage > 0 ? parsedPage : 1;
  const perPage = type ? 24 : 4;
  function href(nextType: string, nextPage = 1, nextCategory = category) {
    const next = new URLSearchParams();
    if (query) next.set("q", query);
    if (nextType) next.set("type", nextType);
    if (nextCategory && (!nextType || nextType === "parts")) next.set("cat", nextCategory);
    if (nextPage > 1) next.set("page", String(nextPage));
    return next.size ? `/search?${next}` : "/search";
  }
  const visible = (key: string) => !!query && (!type || type === key) && sections.some((item) => item.key === key);

  const [parts, people, posts, models] = await Promise.all([
    visible("parts") ? listModPartsPage({ keyword: query, category, page, perPage, strict: true }).catch(() => null) : null,
    visible("people") ? listDesigners({ keyword: query, page, perPage: type ? 12 : 2 }).catch(() => null) : null,
    visible("posts") ? (async () => {
      const result = await getPostsPaged({ keyword: query, page, perPage, sort: "newest", search: true });
      if (result.paged) return result;
      return { items: result.items.slice((page - 1) * perPage, page * perPage), totalPages: Math.ceil(result.items.length / perPage) };
    })().catch(() => null) : null,
    visible("models") ? getBuildModels().then((all) => {
      const term = query.toLowerCase();
      const matches = all.filter((model) => [model.name, model.series, model.category]
        .some((label) => label.toLowerCase().includes(term)));
      return { items: matches.slice((page - 1) * perPage, page * perPage), totalPages: Math.ceil(matches.length / perPage) };
    }) : null,
  ]);

  const groups = [
    { key: "people", count: people?.items.length, pages: people?.totalPages, cards: people?.items.map((user) => (
      <div key={user.id} className="lm-designer-entry">
        <div className="lm-designer-entry__header">
          <Link href={`/u/${encodeURIComponent(user.handle)}`} className="lm-browse__person">
            <Cover cover={user.avatar} height={48} artSize={20} />
            <span className="lm-col">
              <strong className="lm-ellipsis-1">{user.name || user.handle}</strong>
              <span className="lm-meta lm-ellipsis-1">{user.bio ? `${user.bio} · ` : ""}{user.workCount} 件作品</span>
            </span>
            {user.official ? <VerifyBadge /> : null}
          </Link>
          <FollowButton profileUserId={user.id} compact />
        </div>
        <PartCoverStrip parts={user.parts} />
      </div>
    )) },
    { key: "parts", count: parts?.parts.length, pages: parts?.totalPages, cards: parts?.parts.map((part) => <ModPartCard key={part.id} part={part} />) },
    { key: "posts", count: posts?.items.length, pages: posts?.totalPages, cards: posts?.items.map((post) => <NoteCard key={post.id} post={post} />) },
    { key: "models", count: models?.items.length, pages: models?.totalPages, cards: models?.items.map((model) => <ModelCard key={model.id} model={model} />) },
  ].filter((group) => visible(group.key));

  const allEmpty = groups.length > 0 && groups.every((group) => group.count === 0);

  return (
    <>
      <TopBar title="搜索" showBack className="lm-search-page__desktop-bar" />
      <div className="lm-page lm-browse lm-search-page">
        <h1 className="lm-sr-only">全站搜索</h1>
        <BrowseSearch key={type} action="/search" query={query} placeholder="搜索改件、设计师、笔记或模型"
          filters={{ ...(type ? { type } : {}), ...(category ? { cat: category } : {}) }} history inlineBack live />
        <nav className="lm-browse__tabs" aria-label="搜索类型">
          {[{ key: "", label: "综合" }, ...sections].map((section) => (
            <Link key={section.key} href={href(section.key)}
              className={`lm-tab ${type === section.key ? "lm-tab--active" : ""}`}
              aria-current={type === section.key ? "page" : undefined}>{section.label}</Link>
          ))}
        </nav>
        {!query ? <EmptyState text="输入关键词开始搜索" /> : null}
        {allEmpty ? <EmptyState text="没有匹配结果，试试其他关键词"
          action={type || category ? <Link className="lm-btn lm-btn--secondary" href={href("", 1, "")}>清除筛选</Link> : undefined} /> : null}
        {groups.map((group) => {
          const label = group.key === "parts" ? "改件作品" : sections.find((section) => section.key === group.key)?.label;
          if (group.count === 0 && (group.key !== "parts" || !category)) return null;
          return (
            <section key={group.key} className="lm-browse__section">
              <div className="lm-row--between">
                <h2 className="lm-section-title">{label}</h2>
                {group.key === "parts" ? (
                  <BrowseFilterSheet label={category || "筛选"} options={modPartCategories.map((label) => {
                    const value = label === "全部" ? "" : label;
                    return { label, href: href(type, 1, value), selected: category === value };
                  })} />
                ) : !type && (group.pages ?? 0) > 1 ? (
                  <Link className="lm-browse__more" href={href(group.key)}>查看全部 ›</Link>
                ) : null}
              </div>
              {group.count === undefined ? (
                <EmptyState text={`${label}暂时无法加载`} action={<a href={href(type, page)} className="lm-btn lm-btn--secondary">重试</a>} />
              ) : group.count === 0 ? <EmptyState text="该分类没有匹配的改件" /> : (
                <div className={group.key === "people" ? "lm-browse__people" : "lm-grid-2col"}>{group.cards}</div>
              )}
            </section>
          );
        })}
        {type ? <BrowsePagination page={page} totalPages={groups[0]?.pages ?? 0} href={(next) => href(type, next)} /> : null}
      </div>
    </>
  );
}
