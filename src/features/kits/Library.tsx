"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import SearchInput from "@/components/ui/SearchInput";
import Button from "@/components/ui/Button";
import Sheet from "@/components/ui/Sheet";
import { IconBuild, IconChevronRight, IconPlus } from "@/components/ui/Icons";
import { useAuth } from "@/features/auth/useAuth";
import AddItemSheet from "@/features/cabinet/AddItemSheet";
import { useCabinetKits } from "@/features/modparts/KitMarket";
import { kitsByIds, searchKits, KIT_PAGE_SIZE } from "@/lib/api/modparts/kitSearch";
import { kitPosts } from "@/lib/api/posts/queries";
import { kitUrl } from "@/lib/kitMarket";
import { pb } from "@/lib/pocketbase";
import type { Kit, Post } from "@/lib/types";

const blank = { keyword: "", grade: "", brand: "", scale: "" };

function Art({ kit }: { kit: Kit }) {
  const [broken, setBroken] = useState(false);
  return <div className="lm-library-art" data-grade={kit.grade}>
    {kit.imageUrl && !broken ? <img src={kit.imageUrl} alt={kit.name} onError={() => setBroken(true)} /> :
      <><IconBuild size={26} /><b>{kit.grade && kit.grade !== "other" ? kit.grade : "KIT"}</b></>}
  </div>;
}

function Card({ kit, owned }: { kit: Kit; owned: boolean }) {
  return <Link className="lm-library-card" href={"/kits/" + encodeURIComponent(kit.id)}>
    <Art kit={kit} />
    <span className="lm-library-copy">
      <strong>{kit.name}</strong>
      <span>{[kit.brand,kit.scale,kit.machineCode].filter(Boolean).join(" · ")}</span>
      {kit.releaseDate && <small>{kit.releaseDate} 发售</small>}
      {owned && <em>已入柜</em>}
    </span>
    <IconChevronRight size={16} />
  </Link>;
}

function RequestKit({ initial, close }: { initial: string; close: () => void }) {
  const { user, isRemote, ready } = useAuth();
  const [title, setTitle] = useState(initial);
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit() {
    if (!user || !isRemote || busy) return;
    setBusy(true);
    try {
      await pb().collection("kit_requests").create({ ownerId: user.id, title: title.trim(), status: "pending" });
      setStatus("已提交，等待管理员核对");
      setTitle("");
    } catch { setStatus("未提交，请检查是否重复申请或稍后重试"); }
    finally { setBusy(false); }
  }
  return <Sheet open title="申请收录" onClose={close} className="lm-library-request">
    <div className="lm-col lm-col--loose">
      <label className="lm-field">商品名称与版本
        <input className="lm-input" maxLength={80} placeholder="例如 MG 自由高达 Ver.2.0" value={title} onChange={e => setTitle(e.target.value)} />
      </label>
      {ready && !isRemote ? <p className="lm-meta">当前为本地演示，无法提交收录申请。</p> :
        !user ? <Link className="lm-btn lm-btn--primary" href="/login?returnTo=/kits">登录后申请</Link> :
          <Button loading={busy} disabled={title.trim().length < 2} onClick={submit}>提交申请</Button>}
      <span role="status">{status}</span>
    </div>
  </Sheet>;
}

export function Library({ request }: { request?: string }) {
  const [query, setQuery] = useState(blank);
  const [page, setPage] = useState(1);
  const [rows, setRows] = useState<Kit[]>([]);
  const [total, setTotal] = useState(0);
  const [state, setState] = useState("loading");
  const [suggest, setSuggest] = useState(request);
  const [retry, setRetry] = useState(0);
  const owned = useCabinetKits();
  useEffect(() => {
    let active = true;
    setState("loading");
    if (page === 1) setRows([]);
    const timer = setTimeout(() => {
      searchKits(query, page).then(result => {
        if (!active) return;
        setRows(old => page === 1 ? result.items : [...old,...result.items]);
        setTotal(result.total);
        setState("ready");
      }).catch(() => { if (active) setState("error"); });
    }, 250);
    return () => { active = false; clearTimeout(timer); };
  }, [query,page,retry]);

  return <main className="lm-page lm-library">
    <div className="lm-library-head">
      <div><h1>查找型号</h1><p>查看不同版本的资料、改件和作品</p></div>
      <Button variant="soft" size="sm" onClick={() => setSuggest(query.keyword)}>申请收录</Button>
    </div>
    <SearchInput placeholder="搜型号、别名、厂商品番或条码" ariaLabel="搜索模型资料" value={query.keyword}
      onChange={v => { setPage(1); setQuery({ ...query, keyword:v.slice(0,60) }); }} />
    <div className="lm-library-tabs">
      {["","HG","RG","MG","MGEX","PG","other"].map(grade =>
        <button key={grade} type="button" className={"lm-chip" + (grade === query.grade ? " lm-chip--active" : "")}
          aria-pressed={grade === query.grade} onClick={() => { setPage(1); setQuery({ ...query, grade }); }}>
          {grade === "other" ? "其他" : grade || "全部"}
        </button>)}
    </div>
    <p role="status" className="lm-meta">{state === "loading" ? "查询中…" : state === "error" ? "暂时无法查询" : total ? "共 " + total + " 款" : "没有匹配的商品，试试其他名称或申请收录"}</p>
    <div className="lm-library-grid">{rows.map(k => <Card key={k.id} kit={k} owned={owned.has(k.id)} />)}</div>
    {state === "error" && <Button variant="soft" onClick={() => setRetry(n => n + 1)}>重试</Button>}
    {state === "ready" && total > page * KIT_PAGE_SIZE && <Button block variant="soft" onClick={() => setPage(p => p + 1)}>加载更多</Button>}
    {suggest !== undefined && <RequestKit initial={suggest} close={() => setSuggest(undefined)} />}
  </main>;
}

export function KitDetail({ id }: { id: string }) {
  const [kit, setKit] = useState<Kit>();
  const [message, setMessage] = useState("正在读取资料…");
  const [siblings, setSiblings] = useState<Kit[]>([]);
  const [posts, setPosts] = useState<Post[]>();
  const [open, setOpen] = useState(false);
  const [added, setAdded] = useState(false);
  const { user, ready } = useAuth();
  const owned = useCabinetKits();
  useEffect(() => {
    let active = true;
    kitsByIds([id]).then(([item]) => {
      if (!active) return;
      if (!item) { setMessage("未找到这个商品版本"); return; }
      setKit(item);
      if (item.machineCode) searchKits({ ...blank, machineCode:item.machineCode },1)
        .then(r => { if (active) setSiblings(r.items.filter(k => k.id !== id)); }).catch(() => {});
    }).catch(() => { if (active) setMessage("资料暂时无法加载，请刷新重试"); });
    kitPosts(id).then(result => { if (active) setPosts(result); }).catch(() => {});
    return () => { active = false; };
  }, [id]);
  if (!kit) return <main className="lm-page lm-library"><p role="status">{message}</p><Link href="/kits">返回模型库</Link></main>;
  const facts = [
    ["机体编号", kit.machineCode], ["商品版本",kit.version], ["厂商品番",kit.productNo],
    ["已知 JAN 条码", kit.jan], ["日本发售日", kit.releaseDate],
    ["日本含税标价", kit.priceJpy ? Number(kit.priceJpy).toLocaleString("zh-CN") + " 日元" : ""],
    ["别名",kit.aliases],
  ].filter(([,v]) => v);
  const sources = [["厂商商品页与图片",kit.sourceUrl],["官方说明书",kit.manualUrl],["条码参考",kit.janUrl]];
  return <main className="lm-page lm-library">
    <Link className="lm-library-entry" href="/kits">‹ 全部模型</Link>
    <section className="lm-library-hero">
      <Art kit={kit} />
      <div className="lm-library-copy">
        <span>{[kit.brand, kit.grade !== "other" && kit.grade, kit.scale].filter(Boolean).join(" · ")}</span>
        <h1>{kit.name}</h1>
        {kit.englishName && <p>{kit.englishName}</p>}
      </div>
    </section>
    <div className="lm-library-actions">
      {ready && !user ? <Link className="lm-btn lm-btn--primary" href={"/login?returnTo=/kits/"+id}>登录后入柜</Link> :
        <Button disabled={!ready} icon={<IconPlus size={17} />} onClick={() => setOpen(true)}>{added || owned.has(id) ? "再入一盒" : "加入展柜"}</Button>}
      <Link className="lm-btn lm-btn--soft" href={kitUrl(id)}>适配改件</Link>
    </div>
    <div className="lm-library-head">
      <Link className="lm-library-entry" href={"/publish?kit="+id}>分享作品</Link>
      {added && <Link role="status" href="/cabinet" className="lm-library-entry">已保存，查看展柜 →</Link>}
    </div>
    {user && open && <AddItemSheet open ownerId={user.id} author={user.name} initialKit={kit} onAdded={() => setAdded(true)} onClose={() => setOpen(false)} />}
    {kit.intro && <p>{kit.intro}</p>}
    {facts.length > 0 && <dl className="lm-library-facts">
      {facts.map(([key,v]) => <div key={key}><dt>{key}</dt><dd>{v}</dd></div>)}
    </dl>}
    {kit.jan && <p className="lm-meta">再版包装的条码可能不同。标价为资料采集时的日本官网价格，不代表实际成交价。</p>}
    <div className="lm-library-sources">
      {sources.map(([label,url]) => url?.startsWith("https://") && <a key={label} href={url} rel="noopener noreferrer" target="_blank">{label} ↗</a>)}
    </div>
    {!!siblings.length && <section><h2>同机体的其他版本</h2>
      <div className="lm-library-grid">{siblings.map(k => <Card key={k.id} kit={k} owned={owned.has(k.id)} />)}</div>
    </section>}
    <section>
      <h2>玩家作品与教程</h2>
      {!posts?.length && <p className="lm-meta">{posts ? "还没有公开作品，分享制作过程时可添加 #教程。" : "暂未加载到社区内容"}</p>}
      {posts?.map(p => <Link key={p.id} href={"/posts/"+encodeURIComponent(p.id)} className="lm-kit-row">
        {p.tags?.includes("教程") ? "教程 · " : ""}{p.title}<IconChevronRight size={16} />
      </Link>)}
    </section>
  </main>;
}
