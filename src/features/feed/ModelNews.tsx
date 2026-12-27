"use client";

import { businessApi } from "@/lib/edition/business";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useKitWatch } from "@/features/kits/useKitWatch";
import ChipRow from "@/components/ui/Chips";

import { newsSchema, newsTopics, type Brief } from "@/lib/modelSync";
import curated from "@/lib/modelBriefs.json";

const filters = ["全部", "追踪厂商", ...newsTopics].map(label => ({ key: label, label }));
const initial = newsSchema.array().parse(curated);

export default function ModelNews() {
  const { watch } = useKitWatch();
  const [topic, setTopic] = useState("全部");
  const [briefs, setBriefs] = useState<Brief[]>(initial);
  useEffect(() => {
    const controller = new AbortController();
    async function refresh() {
      const res = await fetch(businessApi("/api/model-sync"), { signal: controller.signal });
      if (!res.ok) return;
      const data = await res.json();
      const extra = newsSchema.array().parse(data.news);
      // 编辑稿优先，同一原帖只显示一次。
      const bySource = new Map([...extra, ...initial].map(item => [item.source, item]));
      if (!controller.signal.aborted) setBriefs([...bySource.values()].sort((a,b) => b.date.localeCompare(a.date)));
    }
    const update = () => { void refresh().catch(() => { /* 网络异常时保留最近列表 */ }); };
    update();
    window.addEventListener("focus", update);
    return () => { controller.abort(); window.removeEventListener("focus", update); };
  }, []);
  const items = briefs.filter(item => topic === "全部" || topic === item.topic ||
    (topic === "追踪厂商" && watch.brands.some(b => b.name === item.brand)));
  return (
    <section className="lm-news" aria-label="模型资讯">
      <header>
        <h2>模型资讯</h2>
        <Link href="/kits">模型资料库 ›</Link>
      </header>
      <ChipRow items={filters} activeKey={topic} onChange={setTopic} ariaLabel="资讯分类" />
      {topic === "追踪厂商" && <Link className="lm-library-entry" href="/kits/watch">{!items.length && "暂无相关资讯 · "}管理追踪厂商 ›</Link>}
      <div className="lm-news__list">
        {items.map(item => (
          <article key={item.source}>
            <time dateTime={item.date}>
              <strong>{item.date.slice(8)}</strong>
              {item.date.slice(0, 7).replace("-", ".")}
            </time>
            <div>
              <div className="lm-news__meta"><span>{item.topic}</span>{item.brand}</div>
              <h3>{item.title}</h3>
              {item.summary && <p>{item.summary}</p>}
              <footer>
                <a href={`https://www.sina.cn/news/detail/${item.source}.html`} target="_blank"
                  rel="noopener noreferrer" aria-label={item.title + "，查看品牌原文"}>品牌原文 ↗</a>
                {item.kitId && <Link href={"/kits/" + item.kitId}>查看型号 ›</Link>}
              </footer>
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}
