"use client";

/**
 * 消息气泡（批次12）—— mine 右对齐主色 / peer 左对齐白底（messages.css）。
 * 操作菜单（⋯）：隐藏（window.confirm 双保险——破坏性影响告知「仅从我这侧
 * 移除，对方仍可见」；全仓删除场景 confirm 先例）+ 举报（仅对端消息；
 * ReportSheet 由 ChatPane 统一挂载——模态同层全局约束，气泡内不开 Sheet）。
 * 菜单 click-outside 关闭（document 监听，挂载期才绑）；桌面 ⋯ 行 hover 浮现、
 * 移动端常显（触控无 hover，CSS 媒体查询分工）。
 */
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { PrivateMessageRow } from "@/lib/types";
import { cn } from "@/lib/utils";

interface MessageBubbleProps {
  message: PrivateMessageRow;
  /** 是否我发出的（决定对齐与气泡配色；由 ChatPane 按 senderId===uid 判定传入） */
  mine: boolean;
  avatar?: ReactNode;
  /** 隐藏（confirm 已在本组件完成，回调只管执行） */
  onHide: (id: string) => void;
  /** 举报（仅 peer 消息展示入口；ChatPane 打开 ReportSheet） */
  onReport: (id: string) => void;
}

export default function MessageBubble({ message, mine, avatar, onHide, onReport }: MessageBubbleProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const rowRef = useRef<HTMLDivElement>(null);

  /* click-outside 关闭菜单（⋯ 按钮自身 click 已 stopPropagation 不冲突） */
  useEffect(() => {
    if (!menuOpen) return;
    const onDocClick = (e: MouseEvent) => {
      if (rowRef.current && !rowRef.current.contains(e.target as Node)) setMenuOpen(false);
    };
    document.addEventListener("click", onDocClick);
    return () => document.removeEventListener("click", onDocClick);
  }, [menuOpen]);

  const moreBtn = (
    <button
      type="button"
      className="lm-msg-more"
      aria-label="消息操作"
      aria-haspopup="menu"
      aria-expanded={menuOpen}
      onClick={(e) => {
        e.stopPropagation();
        setMenuOpen((v) => !v);
      }}
    >
      ⋯
    </button>
  );

  return (
    <div
      ref={rowRef}
      className={cn("lm-msg-row", mine ? "lm-msg-row--mine" : "lm-msg-row--peer")}
    >
      {mine ? moreBtn : null}
      {avatar ? <span className="lm-v31-chat-avatar" aria-hidden>{avatar}</span> : null}
      <div className={cn("lm-msg-bubble", mine ? "lm-msg-bubble--mine" : "lm-msg-bubble--peer")}>
        {message.text}
      </div>
      {!mine ? moreBtn : null}
      {menuOpen ? (
        <div
          className={cn("lm-msg-menu", mine ? "lm-msg-menu--mine" : "lm-msg-menu--peer")}
          role="menu"
        >
          <button
            type="button"
            role="menuitem"
            className="lm-msg-menu__danger"
            onClick={() => {
              setMenuOpen(false);
              if (
                window.confirm(
                  "隐藏这条消息？仅从你这侧的聊天记录中移除，对方仍可见（双方独立隐藏）。"
                )
              ) {
                onHide(message.id);
              }
            }}
          >
            隐藏
          </button>
          {!mine ? (
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setMenuOpen(false);
                onReport(message.id);
              }}
            >
              举报
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
