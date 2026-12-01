import Link from "next/link";
import { redirect } from "next/navigation";
import BrowsePagination from "@/components/ui/BrowsePagination";
import BrowseSearch from "@/components/ui/BrowseSearch";
import { EmptyState } from "@/components/ui/States";
import TopBar from "@/components/ui/TopBar";
import NotificationsBadge from "@/features/notifications/NotificationsBadge";
import DesignerWorks from "@/features/modparts/DesignerWorks";
import ModPartCard from "@/features/modparts/ModPartCard";
import { listModPartsPage } from "@/lib/api/modparts";
import { buildConfig, featureFlags } from "@/lib/config";

export const metadata = { title: "改件作品" };

const views = [
  { key: "", label: "全部作品" },
  { key: "model", label: "含模型" },
  { key: "photos", label: "图文展示" },
  { key: "designers", label: "设计师" },
];

export default async function ModPartsPage({ searchParams }: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  if (!featureFlags.modPartsIndex) redirect("/build");
  const params = await searchParams;
  const query = typeof params.q === "string" ? params.q.trim().slice(0, 80) : "";
  const view = views.find((item) => item.key === params.view)?.key ?? "";
  const category = buildConfig.categories.find((item) => item !== "全部" && item === params.cat) ?? "";
  const parsedPage = typeof params.page === "string" ? Number(params.page) : 1;
  const page = Number.isSafeInteger(parsedPage) && parsedPage > 0 ? parsedPage : 1;
  const media = view === "model" || view === "photos" ? view : undefined;
  const designers = view === "designers";
  function href(nextView = view, nextCategory = category, nextPage = 1) {
    const next = new URLSearchParams();
    if (query) next.set("q", query);
    if (nextView) next.set("view", nextView);
    if (nextCategory) next.set("cat", nextCategory);
    if (nextPage > 1) next.set("page", String(nextPage));
    return next.size ? `/mod-parts?${next}` : "/mod-parts";
  }
  const results = await listModPartsPage({
    keyword: query, category, media, page: designers ? 1 : page,
    perPage: 24, strict: true,
  }).catch(() => null);

  return (
    <>
      <TopBar><NotificationsBadge /></TopBar>
      <div className="lm-page lm-browse lm-catalog">
        <h1 className="lm-title lm-catalog__heading">改件作品</h1>
        <BrowseSearch key={query} action="/mod-parts" query={query} placeholder="搜索改件、设计师、适配机体"
          filters={{ ...(view ? { view } : {}), ...(category ? { cat: category } : {}) }} />
        <nav className="lm-browse__tabs" aria-label="作品类型">
          {views.map((item) => (
            <Link key={item.key} className={`lm-tab ${view === item.key ? "lm-tab--active" : ""}`}
              href={href(item.key, item.key === "designers" ? "" : category)} aria-current={view === item.key ? "page" : undefined}>{item.label}</Link>
          ))}
        </nav>
        {!designers ? <nav className="lm-browse__categories lm-catalog__filters" aria-label="改件分类">
          {buildConfig.categories.map((item) => {
            const value = item === "全部" ? "" : item;
            return <Link key={item} className={`lm-chip ${category === value ? "lm-chip--active" : ""}`}
              href={href(view, value)} aria-current={category === value ? "page" : undefined}>{item}</Link>;
          })}
        </nav> : null}
        {!results ? (
          <EmptyState text="改件暂时无法加载" action={<a className="lm-btn lm-btn--secondary" href={href(view, category, page)}>重试</a>} />
        ) : designers ? (
          <section className="lm-col lm-col--loose" aria-label="近期发布的设计师">
            <DesignerWorks parts={results.parts} />
          </section>
        ) : results.parts.length ? (
          <div className="lm-grid-2col">
            {results.parts.map((part) => <ModPartCard key={part.id} part={part} />)}
          </div>
        ) : (
          <EmptyState text="没有符合条件的改件"
            action={query || view || category ? <Link href="/mod-parts" className="lm-btn lm-btn--secondary">清除筛选</Link> : undefined} />
        )}
        {results && !designers ? <BrowsePagination page={page} totalPages={results.totalPages}
          href={(next) => href(view, category, next)} /> : null}
      </div>
    </>
  );
}
