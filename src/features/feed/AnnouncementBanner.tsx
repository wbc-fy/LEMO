"use client";

/**
 * 首页顶部公告横幅（批次7）—— 展示管理员在 /admin 发布的最新一条置顶公告。
 *
 * 数据来源：app/page.tsx（RSC）服务端匿名读 getActiveAnnouncement()（listRule="" 公开），
 *   作为 prop 传入。本组件只负责「可关闭 + 关闭记忆」的客户端交互。
 *
 * 为什么 mount 后才显示：关闭记忆存 localStorage（服务端读不到）。若 SSR 直接渲染横幅，
 *   已关闭用户每次刷新都会先看到横幅再消失（闪屏）。故首帧（SSR + 客户端初始）一律
 *   不渲染，挂载后读 localStorage 判定——未关闭才 setVisible(true)。这样：
 *   ① 无水合不匹配（服务端与客户端初始都为 null）；② 已关闭用户零闪屏；
 *   ③ 新公告对未关闭用户挂载后淡入（可接受，公告本就是低频内容）。
 *
 * 关闭记忆按公告 id 独立（`lemo.announcement.dismissed:<id>`）：关掉 A 公告后，
 *   管理员改发 B 公告（新 id）仍会展示（不是「关过一次就永久不看公告」）。
 */
import { useEffect, useState } from "react";
import { IconClose, IconMegaphone } from "@/components/ui/Icons";
import type { Announcement } from "@/lib/types";

const dismissKey = (id: string) => `lemo.announcement.dismissed:${id}`;

export default function AnnouncementBanner({ announcement }: { announcement: Announcement | null }) {
  const [visible, setVisible] = useState(false);
  /* 移动端首屏：公告正文默认只露 3 行，长文点「展开全文」再读完（法务文案仍可完整阅读） */
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    if (!announcement?.id) return;
    let dismissed = false;
    try {
      dismissed = window.localStorage.getItem(dismissKey(announcement.id)) === "1";
    } catch {
      /* 隐私模式 localStorage 抛错 → 按未关闭处理（照常展示） */
    }
    if (!dismissed) setVisible(true);
  }, [announcement]);

  if (!announcement || !visible) return null;

  const body = announcement.body ?? "";
  const longBody = body.length > 60;

  const onClose = () => {
    try {
      window.localStorage.setItem(dismissKey(announcement.id), "1");
    } catch {
      /* 写失败仍关闭本次（下次刷新可能复现，可接受） */
    }
    setVisible(false);
  };

  return (
    <div
      className="lm-row lm-announce"
      role="region"
      aria-label="站点公告"
      style={{
        gap: 10,
        alignItems: "flex-start",
        margin: "0 0 12px",
        padding: "10px 14px",
        borderRadius: 14,
        background: "var(--lemo-primary-soft, #EAF0FC)",
        border: "1px solid color-mix(in srgb, var(--lemo-action-background) 22%, transparent)",
      }}
    >
      <span
        aria-hidden
        style={{
          flex: "none", width: 30, height: 30, borderRadius: 9, marginTop: 1,
          display: "inline-flex", alignItems: "center", justifyContent: "center",
          background: "var(--lemo-action-background)", color: "#fff",
        }}
      >
        <IconMegaphone size={17} strokeWidth={2} />
      </span>
      <span className="lm-col" style={{ flex: 1, minWidth: 0, gap: 2 }}>
        <b style={{ fontSize: 14, color: "var(--lemo-text)" }}>{announcement.title}</b>
        {body ? (
          <span
            className={`lm-announce__body${!expanded ? " lm-ellipsis-3" : ""}`}
            style={{ fontSize: 13, color: "var(--lemo-text-secondary)", whiteSpace: "pre-wrap" }}
          >
            {body}
          </span>
        ) : null}
        {longBody ? (
          <button
            type="button"
            className="lm-announce__toggle"
            aria-expanded={expanded}
            onClick={() => setExpanded((v) => !v)}
          >
            {expanded ? "收起" : "展开全文"}
          </button>
        ) : null}
      </span>
      <button
        type="button"
        className="lm-icon-btn"
        aria-label="关闭公告"
        onClick={onClose}
        style={{ flex: "none", display: "inline-flex", alignItems: "center", justifyContent: "center" }}
      >
        <IconClose size={15} strokeWidth={2} />
      </button>
    </div>
  );
}
