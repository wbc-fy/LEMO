"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import Button from "@/components/ui/Button";
import Cover from "@/components/ui/Cover";
import { IconMore, IconPlus, IconSearch } from "@/components/ui/Icons";
import { EmptyState } from "@/components/ui/States";
import { useToast } from "@/components/ui/Toast";
import TopBar from "@/components/ui/TopBar";
import { authoringCover } from "@/features/modparts/authoringPresentation";
import { deleteModPart, fetchJobSummaries, listMyModPartsResult, retryModJob, setModPartStatus, type ModJobSummary } from "@/lib/api/modparts";
import { featureFlags } from "@/lib/config";
import { canPreviewModPart } from "@/lib/modPartAvailability";
import { persistedUserId } from "@/lib/pocketbase";
import type { ModPart } from "@/lib/types";

const FILTERS = { all: "全部", published: "已发布", draft: "草稿", hidden: "已下架" } as const;
type Filter = keyof typeof FILTERS;
const uploadOpen = featureFlags.modPartsIndex && featureFlags.modPartsUpload;
const writeHref = "/publish/mod-part";

function fileStatus(part: ModPart, job?: ModJobSummary) {
  if (job?.status === "failed") return "文件加工失败";
  if (job?.status === "swept") return "模型文件已清理";
  if (job?.status === "pending" || job?.status === "running") return "文件加工中";
  if (canPreviewModPart(part)) return "3D 可体验";
  return part.glbKey ? "模型暂不可体验" : "图文展示";
}

export default function MyPartsPage() {
  const { show: toast } = useToast();
  const [loggedIn, setLoggedIn] = useState<boolean | null>(null);
  const [rows, setRows] = useState<ModPart[] | null>(null);
  const [jobs, setJobs] = useState<Record<string, ModJobSummary>>({});
  const [loadError, setLoadError] = useState("");
  const [reload, setReload] = useState(0);
  const [filter, setFilter] = useState<Filter>("all");
  const [query, setQuery] = useState("");
  const [openMenu, setOpenMenu] = useState("");
  const [busyId, setBusyId] = useState("");
  const busyRef = useRef(false);

  useEffect(() => { setLoggedIn(Boolean(persistedUserId())); }, []);
  useEffect(() => {
    if (!loggedIn) return;
    let active = true;
    setLoadError("");
    void listMyModPartsResult().then((result) => {
      if (!active) return;
      if (result.ok && result.data) setRows(result.data);
      else setLoadError(result.error || "投稿读取失败，请重试");
    });
    void fetchJobSummaries().then((summaries) => {
      if (active && summaries.length) setJobs(Object.fromEntries(summaries.map((job) => [job.partId, job])));
    });
    return () => { active = false; };
  }, [loggedIn, reload]);

  const run = async (id: string, work: () => Promise<void>) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusyId(id);
    try {
      await work();
    } catch (error) {
      toast(error instanceof Error ? error.message : "操作失败，请重试", "error");
    } finally {
      setBusyId("");
      busyRef.current = false;
    }
  };

  const act = (id: string, status: "draft" | "published") => run(id, async () => {
    if (status === "draft" && !window.confirm("撤回这件作品并转为草稿？")) return;
    const result = await setModPartStatus(id, status);
    if (!result.ok) throw new Error(result.error || "作品状态更新失败");
    setRows((previous) => previous?.map((part) => part.id === id ? { ...part, status } : part) ?? null);
    setOpenMenu("");
    toast(status === "published" ? "作品已发布" : "已撤回为草稿");
  });

  const remove = (part: ModPart) => run(part.id, async () => {
    if (!window.confirm(`确定删除「${part.title}」吗？删除后不可恢复。`)) return;
    const result = await deleteModPart(part.id);
    if (!result.ok) throw new Error(result.error || "删除失败");
    setRows((previous) => previous?.filter((row) => row.id !== part.id) ?? null);
    setOpenMenu("");
    toast("作品已删除");
  });

  const retry = (job: ModJobSummary) => run(job.partId, async () => {
    await retryModJob(job.jobId);
    setJobs((previous) => ({ ...previous, [job.partId]: { ...job, status: "pending", nextStep: "正在等待重新加工" } }));
    setReload((value) => value + 1);
    toast("已重新提交加工");
  });

  const counts = { all: 0, published: 0, draft: 0, hidden: 0 };
  for (const part of rows ?? []) {
    counts.all += 1;
    counts[part.status ?? "draft"] += 1;
  }
  const search = query.trim().toLocaleLowerCase();
  const visible = rows?.filter((part) => (filter === "all" || (part.status ?? "draft") === filter) &&
    (!search || part.title.toLocaleLowerCase().includes(search))) ?? [];

  return (
    <>
      <TopBar title="我的投稿" showBack backHref="/me">
        {loggedIn && uploadOpen ? <Link className="lm-icon-btn" href={writeHref} aria-label="新建作品"><IconPlus size={22} aria-hidden /></Link> : null}
      </TopBar>
      <div className="lm-page lm-task lm-v31-creator lm-v31-composer">
        {loggedIn === null || (loggedIn && rows === null && !loadError) ? <p className="lm-meta" role="status">正在读取投稿…</p> : null}
        {loggedIn === false ? <EmptyState text="登录后才能看到自己的投稿。" action={<Link className="lm-btn lm-btn--primary" href="/login">去登录</Link>} /> : null}
        {loadError ? (
          <div className="lm-v31-creator__notice" role="alert">
            <p>{loadError}</p>
            <Button type="button" size="sm" variant="secondary" onClick={() => setReload((value) => value + 1)}>重试</Button>
          </div>
        ) : null}
        {loggedIn && rows ? (
          <>
            {rows.length ? (
              <>
                <div className="lm-v31-creator__tabs" aria-label="投稿状态">
                  {(Object.keys(FILTERS) as Filter[]).map((item) => (
                    <button key={item} type="button" aria-pressed={filter === item} onClick={() => { setFilter(item); setOpenMenu(""); }}>
                      {FILTERS[item]} {counts[item]}
                    </button>
                  ))}
                </div>
                <label className="lm-search lm-v31-creator__search">
                  <IconSearch size={17} aria-hidden />
                  <input className="lm-search__input" type="search" aria-label="搜索我的作品" placeholder="搜索我的作品" value={query} onChange={(event) => setQuery(event.currentTarget.value)} />
                </label>
                {visible.length ? (
                  <ul className="lm-v31-creator__list">
                    {visible.map((part) => {
                      const status = part.status ?? "draft";
                      const detailHref = `/mod-parts/${part.id}`;
                      const manageHref = `${writeHref}?draftId=${encodeURIComponent(part.id)}`;
                      const job = jobs[part.id];
                      const opened = openMenu === part.id;
                      const primaryHref = status === "published" || !uploadOpen ? detailHref : manageHref;
                      return (
                        <li key={part.id}>
                          <div className="lm-v31-creator__row">
                            <Link href={primaryHref} className="lm-v31-creator__item">
                              <Cover ratio="1-1" cover={authoringCover(part)} artSize={24} />
                              <span className="lm-v31-creator__copy">
                                <strong className="lm-ellipsis-1">{part.title}</strong>
                                <span className="lm-meta">{FILTERS[status]} · {fileStatus(part, job)}</span>
                                {job?.status === "failed" || job?.status === "swept" ? <span className="lm-meta">{job.nextStep}</span> : null}
                                {status === "hidden" ? <span className="lm-meta">平台已下架，重新发布前需运营复核。</span> : null}
                              </span>
                            </Link>
                            <button type="button" className="lm-icon-btn" aria-expanded={opened} aria-label={`${part.title}的更多操作`}
                              onClick={() => setOpenMenu(opened ? "" : part.id)}><IconMore size={20} aria-hidden /></button>
                          </div>
                          {opened ? (
                            <div className="lm-v31-creator__menu">
                              {uploadOpen && status === "published" ? <Link href={manageHref} className="lm-btn lm-btn--sm lm-btn--secondary">编辑作品</Link> : null}
                              {uploadOpen && !part.glbKey && status !== "hidden" ? <Link href={manageHref + "&model=1"} className="lm-btn lm-btn--sm lm-btn--secondary">补传模型</Link> : null}
                              {canPreviewModPart(part) ? <Link href={`/me/parts/${part.id}/place`} className="lm-btn lm-btn--sm lm-btn--secondary">编辑摆位</Link> : null}
                              {job?.status === "failed" && (job.failKind === "transient" || job.failKind === "internal") ? (
                                <Button type="button" size="sm" variant="secondary" loading={busyId === part.id} onClick={() => void retry(job)}>重试加工</Button>
                              ) : null}
                              {status !== "hidden" ? <Button type="button" size="sm" variant="secondary" disabled={Boolean(busyId)}
                                onClick={() => void act(part.id, status === "draft" ? "published" : "draft")}>
                                {status === "draft" ? "发布作品" : "撤回为草稿"}
                              </Button> : null}
                              <Button type="button" size="sm" variant="danger" disabled={Boolean(busyId)} onClick={() => void remove(part)}>删除</Button>
                            </div>
                          ) : null}
                        </li>
                      );
                    })}
                  </ul>
                ) : <EmptyState text={search ? "没有找到匹配的作品。" : "这个状态下还没有作品。"} />}
              </>
            ) : <EmptyState text="还没有投稿。你可以先发布图文作品，再补充 3D 模型。" />}
            {uploadOpen ? <div className="lm-v31-compose-actions"><Link href={writeHref} className="lm-btn lm-btn--primary lm-btn--block lm-v3-publish__submit">新建作品</Link></div> : null}
          </>
        ) : null}
      </div>
    </>
  );
}
