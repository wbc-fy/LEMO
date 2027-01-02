import Link from "next/link";
import Cover from "@/components/ui/Cover";
import { size, type Results, type Entry } from "@/lib/api/tagHub";
import s from "./page.module.css";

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
  return item.external ? <a href={item.href} target="_blank" rel="noopener noreferrer nofollow">{body}</a>
    : <Link prefetch={false} href={item.href}>{body}</Link>;
}

export default function TagResults({ result, index, base, kind, label }: {
  result: Results | null; index: number; base: string; kind: string; label: string;
}) {
  const href = (n: number) => base + "&tab=" + kind + "&page=" + n;
  return <>
      {!result ? <p className={s.empty}>加载失败，<a href={href(index)}>重试</a></p> :
        result.items.length ? <div className={s.grid} data-tag-results={kind}>{result.items.map(item => <Card key={item.href} item={item} />)}</div>
        : <p className={s.empty}>暂无相关{label}</p>}
      <TagPager index={index} base={base} kind={kind} count={result?.total ?? 0} />
  </>;
}

export function TagPager({index,base,kind,count}:{index:number;base:string;kind:string;count:number}) {
  const total = Math.ceil(count / size);
  const href = (n: number) => base + "&tab=" + kind + "&page=" + n;
  return (index > 1 || total > 1) && <nav aria-label="分页" className={s.pages}>
    {index > 1 && <Link href={href(Math.max(1, Math.min(total, index - 1)))}>上一页</Link>}
    {total >= index && <span>{index} / {total}</span>}
    {index < total && <Link href={href(index + 1)}>下一页</Link>}
  </nav>;
}
