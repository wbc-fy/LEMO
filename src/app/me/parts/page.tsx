"use client";

import { capabilities } from "@/lib/edition/capabilities";
import { canPublish } from "@/lib/phoneGate";
import { confirmAction } from "@/components/ui/ActionDialog";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { navigateFromLayer, useBackLayer } from "@/components/ui/useBackLayer";
import { Suspense, useEffect, useRef, useState } from "react";
import Button from "@/components/ui/Button";
import Cover from "@/components/ui/Cover";
import { IconMore } from "@/components/ui/Icons";
import SearchInput from "@/components/ui/SearchInput";
import { EmptyState } from "@/components/ui/States";
import TopBar from "@/components/ui/TopBar";
import { useToast } from "@/components/ui/Toast";
import { modPartCover } from "@/lib/modPartCover";
import { deleteModPart, loadJobSummaries, loadMyModParts, setModPartStatus, type ModJobSummary } from "@/lib/api/modparts";
import { featureFlags } from "@/lib/config";
import { canPreviewModPart } from "@/lib/modPartAvailability";
import { useAuth } from "@/features/auth/useAuth";
import { persistedUserId, sessionUserId } from "@/lib/pocketbase";
import type { ModPart } from "@/lib/types";

const statusLabels = {
  published: "已发布",
  draft: "草稿",
  pending: "待审",
  hidden: "下架",
} as const;
type Status = keyof typeof statusLabels;
type Filter = "all" | Status;
const filters: { key: Filter; label: string }[] = [
  { key: "all", label: "全部" },
  { key: "published", label: statusLabels.published },
  { key: "draft", label: statusLabels.draft },
  { key: "pending", label: statusLabels.pending },
  { key: "hidden", label: statusLabels.hidden },
];

function fileLabel(part: ModPart, job?: ModJobSummary) {
  if (!part.glbKey) return part.effectPhotos.length ? "图文展示" : "暂无图片或 3D 模型";
  if (job?.status === "failed") return "文件加工失败";
  if (job?.status === "pending" || job?.status === "running") return "文件加工中";
  if (job?.status === "swept") return "模型文件已清理";
  if (canPreviewModPart(part)) return "3D 可体验";
  return "模型文件已上传，暂无加工状态";
}

export default function MyPartsPage() {
  const { ready, isLoggedIn, user } = useAuth();
  const owner = !ready ? undefined : isLoggedIn ? sessionUserId() : null;
  return (
    <Suspense fallback={(
      <>
        <TopBar title="我的投稿" showBack backHref="/me" />
        <section className="lm-page lm-own-parts" aria-label="我的投稿列表" aria-busy="true">
          <p className="lm-meta" role="status">正在读取投稿…</p>
        </section>
      </>
    )}>
      <MySubmissions key={owner ?? "guest"} owner={owner}
        canManage={capabilities.memberPartPublishing || (!!owner && user?.id === owner && user.isAdmin === true)} />
    </Suspense>
  );
}

function SubmissionMenu({ title, children }: { title: string; children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLElement>(null);
  const router = useRouter();
  function close() {
    setOpen(false);
    trigger.current?.focus({ preventScroll: true });
  }
  useBackLayer(open, close);
  return (
    <details className="lm-own-parts__more" open={open}
      onKeyDown={event => { if (open && event.key === "Escape") close(); }}
      onClick={event => {
        const link = (event.target as Element).closest("a");
        if (!link || event.metaKey || event.ctrlKey || event.shiftKey) return;
        event.preventDefault();
        navigateFromLayer(link.pathname + link.search, router);
      }}>
      <summary ref={trigger} className="lm-icon-btn" aria-label={"更多操作：" + title}
        onClick={event => {
          // 原生 toggle 异步派发，快速返回时可能还没登记历史层。
          event.preventDefault();
          setOpen(!open);
        }}><IconMore size={20} /></summary>
      {children}
    </details>
  );
}

function MySubmissions({ owner, canManage }: { owner?: string | null; canManage: boolean }) {
  const uploadOpen = canManage && featureFlags.modPartsUpload;
  const router = useRouter();
  const statusParam = useSearchParams().get("status");
  const filter = filters.find(({ key }) => key === statusParam)?.key ?? "all";
  const { show: toast } = useToast();
  const [rows, setRows] = useState<ModPart[] | null>(null);
  const [jobs, setJobs] = useState<Record<string, ModJobSummary>>({});
  const loggedIn = owner === undefined ? null : !!owner;
  const [attempt, setAttempt] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadingJobs, setLoadingJobs] = useState(true);
  const [error, setError] = useState("");
  const [jobError, setJobError] = useState(false);
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState("");
  const busyRef = useRef(false);

  useEffect(() => {
    if (!loggedIn) return;
    let active = true;
    setLoading(true);
    setLoadingJobs(true);
    setError("");
    void loadMyModParts(!capabilities.memberPartPublishing ? { all: true } : undefined).then((result) => {
      if (!active) return;
      if (result.data) setRows(result.data);
      else setError(result.error || "投稿加载失败，请重试。");
      setLoading(false);
    });
    void loadJobSummaries().then((list) => {
      if (!active) return;
      if (list) setJobs(Object.fromEntries(list.map((job) => [job.partId, job])));
      setJobError(list === null);
      setLoadingJobs(false);
    });
    return () => { active = false; };
  }, [loggedIn, attempt]);

  async function changeWork(part: ModPart, action: "draft" | "published" | "delete") {
    if (busyRef.current || loading || (!canManage && action !== "delete")) return;
    if (action === "delete" && !await confirmAction("删除作品", "确定删除「" + part.title + "」吗？删除后不可恢复。")) return;
    if (!owner || sessionUserId() !== owner || persistedUserId() !== owner || part.authorId !== owner)
      return toast("账号已变化，请重新打开投稿列表。", "error");
    busyRef.current = true;
    setBusy(part.id + action);
    try {
      if (action === "delete") {
        const result = await deleteModPart(part.id);
        if (!result.ok) return toast(result.error || "删除未完成，请重试。", "error");
        setRows((current) => current?.filter((row) => row.id !== part.id) ?? null);
        toast("已删除", "success");
        return;
      }
      if ((action === "published") && !(await canPublish())) return;
      const result = await setModPartStatus(part.id, action, part.rev);
      if (!result.ok) {
        setError((result.error || "状态更新失败。") + " 请刷新列表确认作品状态后再操作。");
        return;
      }
      setRows((current) => current?.map((row) => row.id === part.id
        ? { ...row, status: result.data?.pending ? "pending" : action, rev: result.data?.rev ?? row.rev }
        : row) ?? null);
      toast(result.data?.pending ? "已提交审核，通过后公开" : action === "published" ? "作品已发布" : "已撤回为草稿", "success");
    } finally {
      busyRef.current = false;
      setBusy("");
    }
  }

  const all = rows ?? [];
  const counts: Record<Filter, number> = { all: all.length, published: 0, draft: 0, pending: 0, hidden: 0 };
  for (const part of all) counts[part.status ?? "draft"]++;
  useEffect(() => {
    if (!counts.pending) return;
    const refresh = () => {
      if (document.visibilityState === "visible" && !busyRef.current && !loading) setAttempt((value) => value + 1);
    };
    document.addEventListener("visibilitychange", refresh);
    return () => document.removeEventListener("visibilitychange", refresh);
  }, [counts.pending, loading]);
  const keyword = query.trim().toLowerCase();
  const visible = all.filter((part) =>
    (filter === "all" || (part.status ?? "draft") === filter)
    && [part.title, part.category, part.fitText].some((text) => text?.toLowerCase().includes(keyword))
  );

  return (
    <>
      <TopBar title="我的投稿" showBack backHref="/me">
        {loggedIn && uploadOpen ? <Link className="lm-btn lm-btn--primary" href="/publish/mod-part">新建作品</Link> : null}
      </TopBar>
      <section className="lm-page lm-own-parts" aria-label="我的投稿列表" aria-busy={loggedIn ? loading : undefined}>
        {loggedIn === false ? (
          <EmptyState text="登录后才能查看自己的投稿。" action={<Link className="lm-btn lm-btn--primary" href="/login?returnTo=%2Fme%2Fparts">去登录</Link>} />
        ) : null}
        {loggedIn === null || (loggedIn && loading && rows === null) ? <p className="lm-meta" role="status">正在读取投稿…</p> : null}
        {error ? (
          <div className="lm-own-parts__notice">
            <p role="alert">{error}</p>
            <Button type="button" variant="soft" disabled={Boolean(busy) || loading} onClick={() => setAttempt((value) => value + 1)}>刷新列表</Button>
          </div>
        ) : null}
        {jobError && all.some((part) => part.glbKey) ? (
          <div className="lm-own-parts__notice lm-own-parts__job-notice">
            <p role="alert">加工状态刷新失败。</p>
            <Button type="button" variant="soft" disabled={Boolean(busy) || loadingJobs} onClick={() => setAttempt((value) => value + 1)}>重试刷新加工状态</Button>
          </div>
        ) : null}
        {rows !== null ? (
          <>
            <div className="lm-own-parts__filters" role="group" aria-label="按作品状态筛选">
              {filters.map(({ key, label }) => (
                <button key={key} type="button" aria-pressed={key === filter} onClick={() => {
                  if (key !== filter) router.replace(key === "all" ? "/me/parts" : "/me/parts?status=" + key, { scroll: false });
                }}>
                  {label} <span>{counts[key]}</span>
                </button>
              ))}
            </div>
            <SearchInput value={query} onChange={setQuery} placeholder="搜索我的作品" ariaLabel="搜索我的作品" />
            {!canManage && all.length > 0 && <div className="lm-own-parts__notice">
              <span className="lm-meta">可在更多操作中删除本人作品。若要申请下架并保留文件，请选择其他个人信息。</span>
              <Link className="lm-btn lm-btn--soft" href="/me/privacy/rights">提交申请 ›</Link>
            </div>}
            {canManage && counts.pending > 0 && (filter === "pending" || filter === "all") && !error && (
              <div className="lm-own-parts__notice">
                <span className="lm-meta">待审作品已收到，通过后公开，无需重复提交。</span>
                <Button variant="soft" disabled={loading || !!busy} onClick={() => setAttempt((value) => value + 1)}>
                  刷新审核状态
                </Button>
              </div>
            )}
            {!visible.length ? (
              <EmptyState text={all.length ? "没有符合条件的作品。" : "你还没有投稿。"}
                action={!all.length && uploadOpen ? <Link className="lm-btn lm-btn--primary" href="/publish/mod-part">新建作品</Link> : undefined} />
            ) : (
              <ul className="lm-own-parts__list">
                {visible.map((part) => {
                  const id = encodeURIComponent(part.id);
                  const status = part.status ?? "draft";
                  const editHref = "/publish/mod-part?draftId=" + id;
                  const detailHref = "/mod-parts/" + id;
                  const mainHref = status === "published" ? detailHref : uploadOpen ? editHref : "";
                  const job = part.glbKey ? jobs[part.id] : undefined;
                  return (
                    <li key={part.id} className="lm-own-parts__item">
                      <Cover cover={modPartCover(part)} height={64} artSize={26} className="lm-own-parts__cover" />
                      <div className="lm-own-parts__details">
                        {part.rightsReview==="match"&&<p className="lm-meta">文件待复核，请在版权中心查看通知。</p>}
                        {canManage&&status==="published"&&part.glbKey&&(!part.usageGrant||part.rightsReview==="legacy")&&<Link className="lm-product-link" href={editHref}>{part.rightsReview==="legacy"?"文件停发中，补签后请等待人工复核":"补充作品来源和用途授权"}</Link>}
                        <h2>{mainHref ? <Link href={mainHref}>{part.title}</Link> : part.title}</h2>
                        <p><span className="lm-own-parts__status" data-status={status}>{statusLabels[status]}</span></p>
                        <p className="lm-meta">{fileLabel(part, job)}</p>
                        {canManage && status === "draft" && <p className="lm-meta">发布后，公开图文可能由阿里云 AI 或人工审核。</p>}
                        {status === "hidden" ? <p className="lm-meta">平台已下架，需运营复核。</p> : null}
                        {job?.status === "failed" ? <p className="lm-meta">{job.nextStep}</p> : null}
                      </div>
                      <div className="lm-own-parts__actions">
                        {mainHref ? (
                          <Link className="lm-btn lm-btn--soft" href={mainHref}>{status === "published" ? "查看作品" : "继续编辑"}</Link>
                        ) : null}
                        <SubmissionMenu title={part.title}>
                          <div className="lm-own-parts__options">
                            {uploadOpen && status === "published" ? <a href={editHref}>{part.glbKey ? "编辑作品" : "编辑 / 补传 3D"}</a> : null}
                            {canManage && part.glbKey ? <a href={"/me/parts/" + id + "/place"}>编辑摆位</a> : null}
                            {canManage && status === "draft" && (part.glbKey || part.effectPhotos?.length) ? (
                              <Link href={editHref}>确认授权并上架</Link>
                            ) : null}
                            {canManage && (status === "published" || status === "pending") ? <button type="button" disabled={Boolean(busy) || loading} onClick={() => void changeWork(part, "draft")}>撤回为草稿</button> : null}
                            {part.glbKey && (!canPreviewModPart(part) || job?.status === "failed") ? (
                              <button type="button" disabled={loading || loadingJobs || Boolean(busy)} onClick={() => setAttempt((value) => value + 1)}>刷新加工状态</button>
                            ) : null}
                            <button type="button" className="lm-own-parts__delete" disabled={Boolean(busy) || loading} onClick={() => void changeWork(part, "delete")}>删除作品</button>
                          </div>
                        </SubmissionMenu>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </>
        ) : null}
      </section>
    </>
  );
}
