"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import Button from "@/components/ui/Button";
import { defaultTaste, explainBatch } from "@/features/feed/recommend";
import { addVisit, defaults, kitFeatures, postFeatures, profile, tuning, tuningKey, type Tuning, type Visit } from "@/lib/discovery";
import { useLabCatalog } from "./useLabCatalog";
import { displayKitTitle } from "@/lib/kitText";
import { apiConfig } from "@/lib/config";
import type { Kit, Post } from "@/lib/types";

const labels = { interest: "兴趣匹配", heat: "互动热度", freshness: "新鲜度", explore: "探索占比" };

export default function DiscoveryLab({ samples, examples }: { samples: Post[]; examples: Kit[] }) {
  const [weights, setWeights] = useState(defaults);
  const [seed, setSeed] = useState(42);
  const [visits, setVisits] = useState<Visit[]>([]);
  const [message, setMessage] = useState("调整后立即预览，模拟浏览不会写入真实记录。");
  const [query, setQuery] = useState("");
  const [posts, setPosts] = useState(samples);
  const [live, setLive] = useState(false);
  useEffect(() => setWeights(tuning()), []);
  const interests = useMemo(() => profile(visits, 0), [visits]);
  const rows = explainBatch(posts, defaultTaste, undefined, undefined, { seed, weights, interests });
  const lib = useLabCatalog(examples, query, interests, weights.interest, seed);
  const kits = lib.facets;
  function search(value: string) {
    setQuery(value);
    lib.setPage(0);
  }
  function preset(brand: string) {
    setVisits(kits.filter(k => k.brand === brand).slice(0, 3).map(k => ({
      id: "kit:"+k.id, keys: kitFeatures(k), at: 0,
    })));
    search("");
    setMessage("已切换为偏好" + brand + "的模拟用户。");
  }
  function simulate(id: string, keys: string[]) {
    setVisits(addVisit(visits, { id, keys, at: 0 }));
    setMessage("已模拟浏览，重复浏览同一条不会叠加。");
  }
  function save(reset: boolean) {
    try {
      if (reset) {
        sessionStorage.removeItem(tuningKey);
        setWeights(defaults);
        setSeed(42);
        setVisits([]);
        search("");
      } else sessionStorage.setItem(tuningKey, JSON.stringify(weights));
      setMessage(reset ? "已恢复默认参数，模拟记录已清空。" : "已应用到本标签页，重新打开广场或模型库即可查看。");
    } catch { setMessage("浏览器禁止存储，只能在本页预览。"); }
  }
  async function load() {
    try {
      const { getPlazaFeedPaged } = await import("@/lib/api/posts/queries");
      const page = await getPlazaFeedPaged();
      const items = page.items.filter(p => !p.isAd).slice(0,20);
      if (!items.length) return setMessage("当前广场没有可预览的帖子。");
      setPosts(items);
      setLive(true);
      setMessage("已读取广场首批内容，使用模拟偏好预览。");
    } catch { setMessage("广场读取失败，保留原来的预览。"); }
  }
  return <main className="lm-page lm-lab">
    <h1>推荐算法调试</h1>
    <div className="lm-lab__layout">
      <aside className="lm-lab__box">
        <h2>排序参数</h2>
        <p>前三项是默认分值的倍率，100% 表示原值。探索占比只调整广场。</p>
        {(Object.keys(labels) as (keyof Tuning)[]).map(key =>
          <label key={key}>{labels[key]} <strong>{weights[key]}%</strong>
            <input type="range" aria-label={labels[key]} min={0} max={key === "explore" ? 40 : 200} step={5}
              value={weights[key]} onChange={e => {
                setWeights({ ...weights, [key]: Number(e.target.value) });
                setMessage("正在预览，尚未应用到其他页面。");
              }} />
          </label>)}
        <div className="lm-lab__actions">
          <Button size="sm" onClick={() => save(false)}>应用到本标签页</Button>
          <Button size="sm" variant="secondary" onClick={() => save(true)}>恢复默认</Button>
        </div>
        <p role="status">{message}</p>
        <h2>模拟兴趣 · {visits.length} 条</h2>
        <div className="lm-lab__actions">
          {[...new Set(kits.map(k => k.brand).filter((v): v is string => !!v))].slice(0,2).map(brand =>
            <Button key={brand} size="sm" variant="soft" onClick={() => preset(brand)}>偏好{brand}</Button>)}
        </div>
        <p>{[...interests].sort((a,b) => b[1]-a[1]).slice(0,4).map(([k,v]) => k.split(":").pop()+" ×"+v).join(" · ") || "新用户，暂无浏览记录"}</p>
        <div className="lm-lab__actions">
          <Button size="sm" variant="secondary" onClick={() => setVisits([])}>清空模拟</Button>
          <Button size="sm" variant="secondary" onClick={() => setSeed(seed+1)}>换一批探索</Button>
        </div>
        <p>种子 {seed} · <Link href="/">去广场</Link> · <Link href="/kits">去模型库</Link></p>
      </aside>
      <div>
        <section className="lm-lab__box">
          <div className="lm-lab__actions">
            <h2>模型库 · {lib.total === undefined ? "待读取" : lib.total + " 个 · " + lib.source}</h2>
            {apiConfig.backend !== "mock" && <Button size="sm" variant="secondary" onClick={() => {
              lib.reload(!lib.sample);
              search("");
              setVisits([]);
            }}>{lib.sample ? "读取真实模型库" : "切换示例"}</Button>}
          </div>
          <input className="lm-lab__search" aria-label="搜索模型库" placeholder="搜索名称、型号或品番，清空后看推荐"
            value={query} maxLength={160} onChange={e => search(e.target.value)} />
          <p role="status">{lib.error || (lib.loading ? "正在读取模型…" : query.trim() && lib.kind ?
            {exact:"匹配结果", similar:"相近结果", suggested:"没有匹配，以下是推荐"}[lib.kind] + " · " + lib.count + " 个" :
            "按模拟兴趣和固定种子排序")}</p>
          {lib.error && <Button size="sm" variant="secondary" onClick={() => lib.reload(lib.sample)}>重新读取</Button>}
          {!lib.error && lib.models.map((k,i) => <article key={k.id}>
            <div><b>{lib.current * lib.size + i + 1} · {displayKitTitle(k)}</b>
              <p>{[k.brand,k.grade !== "other" && k.grade,k.machineCode,k.productNo,k.scale].filter(Boolean).join(" · ")}</p></div>
            <Button variant="soft" size="sm" onClick={() => simulate("kit:"+k.id,kitFeatures(k))}>模拟浏览</Button>
          </article>)}
          {lib.pages > 1 && !lib.error && <div className="lm-lab__actions">
            <Button size="sm" variant="secondary" disabled={!lib.current || lib.loading} onClick={() => lib.setPage(lib.current-1)}>上一页</Button>
            <span>{lib.current+1} / {lib.pages}</span>
            <Button size="sm" variant="secondary" disabled={lib.current+1 >= lib.pages || lib.loading} onClick={() => lib.setPage(lib.current+1)}>下一页</Button>
          </div>}
        </section>
        <section className="lm-lab__box">
          <div className="lm-lab__actions"><h2>广场 · {live ? "当前首批" : "示例帖子"}</h2>
            <Button size="sm" variant="secondary" onClick={load}>读取广场</Button></div>
          <p>新帖、探索和作者打散会改变最终顺序。模拟结果不含账号收藏与关注。</p>
          {rows.map((r,i) => <article key={r.post.id}>
            <div><strong>{i+1} · {r.source} · {r.score.toFixed(2)} 分</strong>
              <div><b>{r.post.title}</b></div>
              <p>兴趣 {r.interest.toFixed(2)} · 热度 {r.heat.toFixed(2)} · 新鲜 {r.freshness.toFixed(2)} · 精选 {r.featured}</p>
            </div>
            <Button variant="soft" size="sm" onClick={() => simulate("post:"+r.post.id,postFeatures(r.post))}>模拟浏览</Button>
          </article>)}
        </section>
      </div>
    </div>
  </main>;
}
