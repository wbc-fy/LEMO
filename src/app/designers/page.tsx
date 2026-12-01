import Link from "next/link";
import BrowsePagination from "@/components/ui/BrowsePagination";
import BrowseSearch from "@/components/ui/BrowseSearch";
import Cover from "@/components/ui/Cover";
import { VerifyBadge } from "@/components/ui/Badges";
import { EmptyState } from "@/components/ui/States";
import TopBar from "@/components/ui/TopBar";
import { PartCoverStrip } from "@/features/modparts/PartCoverStrip";
import FollowButton from "@/features/profile/FollowButton";
import { listDesigners, type DesignerSort } from "@/lib/api/designers";

export const metadata = { title: "设计师索引" };
const sorts: { key: DesignerSort; label: string; description: string }[] = [
  { key: "recommended", label: "推荐", description: "认证作者优先，其次按公开作品数量排列" },
  { key: "recent", label: "最新", description: "按最近公开作品的时间排列" },
  { key: "works", label: "作品数", description: "按公开作品数量排列" },
];

export default async function DesignersPage({ searchParams }: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const keyword = typeof params.q === "string" ? params.q.trim().slice(0, 80) : "";
  const sort = sorts.find((item) => item.key === params.sort) ?? sorts[0];
  const inputPage = Number(params.page ?? 1);
  const page = Number.isSafeInteger(inputPage) && inputPage > 0 && inputPage <= 100000 ? inputPage : 1;
  function href(order = sort.key, nextPage = 1) {
    const query = new URLSearchParams();
    if (keyword) query.set("q", keyword);
    if (order !== "recommended") query.set("sort", order);
    if (nextPage > 1) query.set("page", String(nextPage));
    return query.size ? `/designers?${query}` : "/designers";
  }
  const data = await listDesigners({ keyword, sort: sort.key, page }).catch(() => null);
  return (
    <>
      <TopBar title="设计师" showBack backHref="/mod-parts" />
      <div className="lm-page lm-browse lm-v31-designers">
        <h1 className="lm-sr-only">设计师索引</h1>
        <BrowseSearch key={keyword} action="/designers" query={keyword} placeholder="搜索设计师、工作室" filters={{ sort: sort.key }} />
        <nav className="lm-browse__tabs" aria-label="设计师排序">
          {sorts.map((item) => (
            <Link key={item.key} href={href(item.key)} title={item.description}
              className={`lm-tab${sort.key === item.key ? " lm-tab--active" : ""}`}
              aria-current={sort.key === item.key ? "page" : undefined}>{item.label}</Link>
          ))}
        </nav>
        {!data ? <EmptyState text="设计师列表暂时无法加载" action={<a className="lm-btn lm-btn--secondary" href={href(sort.key, page)}>重试</a>} />
          : data.items.length ? (
            <div className="lm-designer-directory">
              {data.items.map((designer) => (
                <article key={designer.id} className="lm-designer-entry">
                  <div className="lm-designer-entry__header">
                    <Link href={`/u/${encodeURIComponent(designer.handle)}`} className="lm-browse__person">
                      <Cover cover={designer.avatar} height={48} />
                      <span className="lm-col">
                        <strong className="lm-ellipsis-1">{designer.name || designer.handle} {designer.official ? <VerifyBadge /> : null}</strong>
                        <span className="lm-meta lm-ellipsis-1">{designer.bio ? `${designer.bio} · ` : ""}{designer.workCount} 件作品</span>
                      </span>
                    </Link>
                    <FollowButton profileUserId={designer.id} compact />
                  </div>
                  <PartCoverStrip parts={designer.parts} />
                </article>
              ))}
            </div>
          ) : <EmptyState text={keyword ? "没有匹配的设计师" : "暂无公开发布作品的设计师"} />
        }
        {data ? <BrowsePagination page={page} totalPages={data.totalPages} href={(next) => href(sort.key, next)} /> : null}
      </div>
    </>
  );
}
