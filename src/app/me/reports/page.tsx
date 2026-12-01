"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import ChipRow from "@/components/ui/Chips";
import TopBar from "@/components/ui/TopBar";
import { EmptyState, ErrorBox, SkeletonRows } from "@/components/ui/States";
import Sheet from "@/components/ui/Sheet";
import { IconFlag, IconChevronRight } from "@/components/ui/Icons";
import LoginPrompt from "@/features/auth/LoginPrompt";
import { useAuth } from "@/features/auth/useAuth";
import { getMyReports } from "@/lib/api";
import { q, rk } from "@/lib/api/core";
import { pb } from "@/lib/pocketbase";
import { reportReasonLabel, reportStatusMeta } from "@/lib/config";
import type { ReportRecord } from "@/lib/types";
import { timeAgo } from "@/lib/utils";

const filters = [
  { key: "all", label: "全部" },
  { key: "pending", label: "处理中" },
  { key: "closed", label: "已处理" },
];
const kindLabel = { post: "笔记", comment: "评论", message: "私信" };

function ReportList() {
  const [items, setItems] = useState<ReportRecord[] | null>(null);
  const [error, setError] = useState(false);
  const [retry, setRetry] = useState(0);
  const [filter, setFilter] = useState("all");
  const [selected, setSelected] = useState<ReportRecord | null>(null);
  const [publicPost, setPublicPost] = useState(false);

  useEffect(() => {
    let active = true;
    setError(false);
    void getMyReports({ strict: true }).then((data) => {
      if (active) setItems(data);
    }).catch(() => { if (active) setError(true); });
    return () => { active = false; };
  }, [retry]);

  function open(record: ReportRecord) {
    setPublicPost(false);
    setSelected(record);
  }

  useEffect(() => {
    if (!selected?.postId) return;
    let active = true;
    void pb().collection("posts").getFirstListItem(
      `legacyId=${q(selected.postId)} && status="published"`,
      { fields: "id", requestKey: rk() },
    ).then(() => { if (active) setPublicPost(true); }).catch(() => {});
    return () => { active = false; };
  }, [selected]);

  const visible = (items ?? []).filter((item) =>
    filter === "all" || (filter === "pending" ? item.status === "pending" : item.status !== "pending"));
  return (
    <>
      <ChipRow items={filters} activeKey={filter} onChange={setFilter} ariaLabel="举报状态" />
      {error ? <ErrorBox title="举报记录暂时无法加载" onRetry={() => setRetry((value) => value + 1)} /> : null}
      {!error && !items ? <SkeletonRows count={3} /> : null}
      {!error && items && !visible.length ? <EmptyState icon={<IconFlag size={36} />} text="当前没有举报记录" /> : null}
      <div className="lm-v31-report-list">
        {visible.map((item) => (
          <button type="button" key={item.id} className="lm-list-item" onClick={() => open(item)}>
            <span className="lm-list-item__main">
              <strong>{reportReasonLabel(item.reason)}</strong>
              <span className="lm-meta">{item.created ? `${timeAgo(item.created)} · ` : ""}{kindLabel[item.targetKind]}</span>
              {item.resultNote ? <span className="lm-meta lm-ellipsis-2">{item.resultNote}</span> : null}
            </span>
            <span className={`lm-badge lm-badge--${reportStatusMeta[item.status].tone}`}>{reportStatusMeta[item.status].label}</span>
            <IconChevronRight size={16} aria-hidden />
          </button>
        ))}
      </div>
      <Sheet open={!!selected} onClose={() => setSelected(null)} title="举报详情">
        {selected ? (
          <div className="lm-col lm-col--loose">
            <h2 className="lm-section-title">{reportReasonLabel(selected.reason)}</h2>
            <p className="lm-meta">{kindLabel[selected.targetKind]} · {reportStatusMeta[selected.status].label}</p>
            {selected.detail ? <p>{selected.detail}</p> : null}
            {selected.resultNote ? <p>{selected.resultNote}</p> : null}
            {publicPost ? <Link href={`/posts/${encodeURIComponent(selected.postId)}`} className="lm-btn lm-btn--secondary">查看相关笔记</Link> : null}
          </div>
        ) : null}
      </Sheet>
    </>
  );
}

export default function MyReportsPage() {
  const { user, loggedOut, ready } = useAuth();
  return (
    <>
      <TopBar title="举报记录" showBack backHref="/me" centerTitle />
      <div className="lm-page lm-task lm-col lm-col--loose lm-v31-reports">
        {!ready ? <SkeletonRows count={3} /> : loggedOut || !user
          ? <LoginPrompt title="登录后查看举报记录" />
          : <ReportList key={user.id} />}
      </div>
    </>
  );
}
