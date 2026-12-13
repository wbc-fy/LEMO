import Link from "next/link";
import { fitLabels } from "@/lib/config";
import { queryPartFits } from "@/lib/api/modparts/fits";

type Props = { page: number } & ({ partId: string; kitId?: never } | { kitId: string; partId?: never });

export default async function FitResults({ page, ...query }: Props) {
  const result = await queryPartFits(query, page);
  const reverse = !!query.kitId;
  return (
    <section className="lm-work__section" id="fit-results">
      <h2 className="lm-section-title">
        {reverse ? (result?.items[0]?.name ?? "机体") + " · 关联改件" : "机体适配记录"}
      </h2>
      {!result ? <p className="lm-meta">暂时无法核验，不能确认适配。</p> :
        !result.items.length ? <p className="lm-meta">本页暂无公开记录。</p> : null}
      {result?.items.map((row) => (
        <article key={row.partId + row.kitId} className="lm-fit lm-col">
          <Link className="lm-list-item" href={reverse ? "/mod-parts/" + row.partId : "/kits/" + row.kitId + "/fits"}>
            <strong className="lm-list-item__main">{reverse ? row.title : row.name}</strong>
            <span className="lm-meta">{reverse ? "查看作品" : "查看关联改件"} ›</span>
          </Link>
          <strong>{fitLabels[row.status]} · {row.test ? "实测记录" : "未经实测核验"}</strong>
          {row.conditions && <p>安装条件 · {row.conditions}</p>}
          <p className="lm-meta">
            作者 {row.handle ? <Link href={"/u/" + encodeURIComponent(row.handle)}>{row.author}</Link> : row.author}
            {" · "}{row.claim === "confirmed" ? "自报适配" : fitLabels[row.claim]}
          </p>
          {row.evidence && <p>作者提供的依据 · {row.evidence}</p>}
          {row.test && <p>实测 · {row.test.by} · {row.test.date}<br />{row.test.evidence}</p>}
        </article>
      ))}
      {page > 1 && <Link className="lm-btn" href={"?fitPage=" + (page - 1) + "#fit-results"}>上一页</Link>}
      {result?.hasMore && <Link className="lm-btn" href={"?fitPage=" + (page + 1) + "#fit-results"}>下一页</Link>}
    </section>
  );
}

export function fitPage(value?: string): number {
  return typeof value === "string" && /^([1-9]\d{0,3}|10000)$/.test(value) ? Number(value) : 1;
}
