"use client";

/**
 * 公告面板（批次7）：发布/置顶/删除全站公告。
 *
 * 首页联动：首页 RSC 匿名读**最新一条 pinned=true** 公告（getActiveAnnouncement）
 * → 顶部横幅展示（可关闭，关闭记忆按公告 id 存 localStorage——改发新公告（新 id）
 * 会重新对所有人展示）。发布/置顶变更后，用户下次访问首页即生效（RSC 服务端渲染取数）。
 *
 * 表单取舍：标题+正文+置顶勾选的轻量表单，不上 react-hook-form（同 WordsPanel 理由）。
 * maxLength 为 UI 层约定（DB text 字段未设限）：标题 60 / 正文 500。
 */
import { confirmAction } from "@/components/ui/ActionDialog";
import { useCallback, useEffect, useState } from "react";
import Button from "@/components/ui/Button";
import { IconMegaphone, IconTrash } from "@/components/ui/Icons";
import { EmptyState, ErrorBox, SkeletonRows } from "@/components/ui/States";
import { useToast } from "@/components/ui/Toast";
import {
  deleteAnnouncement,
  listAnnouncementsAdmin,
  publishAnnouncement,
  toggleAnnouncementPin,
} from "@/lib/api";
import type { Announcement } from "@/lib/types";
import { timeAgo } from "@/lib/utils";
import { errText, isNotFound } from "./shared";

const TITLE_MAX = 60;
const BODY_MAX = 500;

export default function AnnouncementsPanel() {
  const toast = useToast();
  const [list, setList] = useState<Announcement[] | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [pinned, setPinned] = useState(true);
  const [publishing, setPublishing] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      setList(await listAnnouncementsAdmin());
    } catch (err) {
      setError(errText(err));
      setList(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const onPublish = async () => {
    const t = title.trim();
    if (!t) {
      toast.show("请填写公告标题", "info");
      return;
    }
    setPublishing(true);
    try {
      const a = await publishAnnouncement(t, body, pinned);
      setList((l) => [a, ...(l ?? [])]);
      setTitle("");
      setBody("");
      toast.show(pinned ? "已发布——首页顶部横幅将展示本公告" : "已发布（未置顶，不上首页横幅）", "success");
    } catch (err) {
      toast.show(`发布失败：${errText(err)}`, "error", () => void onPublish());
    } finally {
      setPublishing(false);
    }
  };

  const onTogglePin = async (a: Announcement) => {
    const next = !a.pinned;
    try {
      await toggleAnnouncementPin(a.id, next);
      setList((l) => l?.map((x) => (x.id === a.id ? { ...x, pinned: next } : x)) ?? l);
      toast.show(next ? "已置顶——首页横幅展示最新一条置顶公告" : "已取消置顶", "success");
    } catch (err) {
      toast.show(`操作失败：${errText(err)}`, "error", () => void onTogglePin(a));
    }
  };

  const onDelete = async (a: Announcement) => {
    if (!await confirmAction("删除公告", `确认删除公告「${a.title}」？若其在首页横幅展示中，删除后用户下次访问首页即下线。`)) return;
    setDeletingId(a.id);
    try {
      await deleteAnnouncement(a.id);
      setList((l) => l?.filter((x) => x.id !== a.id) ?? l);
      toast.show("已删除公告", "success");
    } catch (err) {
      if (isNotFound(err)) {
        setList((l) => l?.filter((x) => x.id !== a.id) ?? l);
        toast.show("公告已不存在，已从列表移除", "info");
      } else {
        toast.show(`删除失败：${errText(err)}`, "error");
      }
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div className="lm-col" style={{ gap: 12 }}>
      <p className="lm-meta" style={{ margin: 0 }}>
        公告以首页顶部横幅展示（最新一条置顶公告；用户可关闭，关闭只记住该条）。正文为纯文本，支持换行。
      </p>

      {/* 发布表单 */}
      <section className="lm-card lm-col" style={{ gap: 10, padding: 14 }}>
        <h3 className="lm-section-title" style={{ margin: 0 }}>发布新公告</h3>
        <label className="lm-field">
          <span className="lm-field__label">标题（必填，{TITLE_MAX} 字以内）</span>
          <input
            className="lm-input"
            type="text"
            value={title}
            maxLength={TITLE_MAX}
            placeholder="如：本周六 22:00 服务器维护"
            onChange={(e) => setTitle(e.target.value)}
          />
        </label>
        <label className="lm-field">
          <span className="lm-field__label">正文（选填，纯文本，{BODY_MAX} 字以内）</span>
          <textarea
            className="lm-textarea"
            value={body}
            maxLength={BODY_MAX}
            placeholder="公告详情，预计影响与恢复时间…"
            onChange={(e) => setBody(e.target.value)}
          />
        </label>
        <label className="lm-row" style={{ gap: 8, alignItems: "center", cursor: "pointer" }}>
          <input type="checkbox" checked={pinned} onChange={(e) => setPinned(e.target.checked)} />
          <span style={{ fontSize: 13 }}>置顶（在首页顶部横幅展示）</span>
        </label>
        <Button
          icon={<IconMegaphone size={16} strokeWidth={2} />}
          loading={publishing}
          onClick={() => void onPublish()}
          style={{ alignSelf: "flex-start" }}
        >
          发布公告
        </Button>
      </section>

      {loading && !list ? (
        <SkeletonRows count={3} />
      ) : error ? (
        <ErrorBox title="公告列表加载失败" desc={error} onRetry={() => void load()} />
      ) : !list?.length ? (
        <EmptyState
          icon={<IconMegaphone size={40} strokeWidth={1.5} />}
          text="还没有公告——发布第一条，全站用户在首页看到"
        />
      ) : (
        <section className="lm-col" style={{ gap: 8 }}>
          <h3 className="lm-section-title" style={{ margin: 0 }}>已发布公告（共 {list.length} 条）</h3>
          <ul className="lm-col" style={{ gap: 10, listStyle: "none", margin: 0, padding: 0 }}>
            {list.map((a) => (
              <li key={a.id} className="lm-card lm-card--pad lm-col" style={{ gap: 8 }}>
                <div className="lm-row lm-row--between" style={{ gap: 8 }}>
                  <span className="lm-row" style={{ gap: 6, minWidth: 0, alignItems: "center" }}>
                    <b className="lm-ellipsis-1" style={{ fontSize: 14 }}>{a.title}</b>
                    {a.pinned ? <span className="lm-badge lm-badge--success">置顶中</span> : null}
                  </span>
                  <span className="lm-meta" style={{ flex: "none" }}>{timeAgo(a.created)}</span>
                </div>
                {a.body ? (
                  <p className="lm-meta lm-admin-clamp2" style={{ margin: 0 }}>{a.body}</p>
                ) : null}
                <div className="lm-row" style={{ gap: 8, justifyContent: "flex-end" }}>
                  <Button size="sm" variant="secondary" onClick={() => void onTogglePin(a)}>
                    {a.pinned ? "取消置顶" : "置顶"}
                  </Button>
                  <button
                    type="button"
                    className="lm-icon-btn"
                    aria-label={`删除公告 ${a.title}`}
                    disabled={deletingId === a.id}
                    onClick={() => void onDelete(a)}
                    style={{ display: "inline-flex", alignItems: "center", color: "var(--lemo-danger)" }}
                  >
                    <IconTrash size={16} strokeWidth={1.8} />
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
