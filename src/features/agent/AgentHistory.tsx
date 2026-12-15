"use client";

/**
 * DeepSeek 式历史：桌面左侧栏 / 移动抽屉；按时间分组 + 搜索 + 重命名 + 删除 + 新对话。
 * - 时间按 PB 空格日期归一化后再分组（parsePBDate，Safari 兼容）
 * - 删除二次确认；回答进行中禁用切换/删除，避免把旧流写进新会话
 * - 操作按钮视觉小、热区补到 44px（触控下限）
 */
import { confirmAction } from "@/components/ui/ActionDialog";
import { useMemo, useState } from "react";
import { IconClose, IconEdit, IconPlus, IconTrash } from "@/components/ui/Icons";
import { cn, parsePBDate } from "@/lib/utils";
import AgentStateCard from "./AgentStateCard";
import { useAgentStore, type ConversationRow } from "./agentStore";

const ORDER = ["今天", "昨天", "7 天内", "30 天内", "更早"];

function groupLabel(ts: string, startOfToday: number): string {
  const t = parsePBDate(ts);
  if (!Number.isFinite(t)) return "更早";
  const day = 86_400_000;
  if (t >= startOfToday) return "今天";
  if (t >= startOfToday - day) return "昨天";
  if (t >= startOfToday - 7 * day) return "7 天内";
  if (t >= startOfToday - 30 * day) return "30 天内";
  return "更早";
}

export default function AgentHistory({ variant }: { variant: "sidebar" | "drawer" }) {
  const conversations = useAgentStore((s) => s.conversations);
  const conversationId = useAgentStore((s) => s.conversationId);
  const streaming = useAgentStore((s) => s.streaming);
  const loadConversation = useAgentStore((s) => s.loadConversation);
  const deleteConversation = useAgentStore((s) => s.deleteConversation);
  const renameConversation = useAgentStore((s) => s.renameConversation);
  const newChat = useAgentStore((s) => s.newChat);

  const [query, setQuery] = useState("");
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [draft, setDraft] = useState("");

  const groups = useMemo(() => {
    const startOfToday = new Date().setHours(0, 0, 0, 0);
    const q = query.trim().toLowerCase();
    const filtered = q ? conversations.filter((c) => (c.title || "").toLowerCase().includes(q)) : conversations;
    const sorted = [...filtered].sort(
      (a, b) => (parsePBDate(b.lastMessageAt || b.updated) || 0) - (parsePBDate(a.lastMessageAt || a.updated) || 0),
    );
    const map = new Map<string, ConversationRow[]>();
    for (const c of sorted) {
      const label = groupLabel(c.lastMessageAt || c.updated, startOfToday);
      const arr = map.get(label) ?? [];
      arr.push(c);
      map.set(label, arr);
    }
    return ORDER.filter((l) => map.has(l)).map((l) => ({ label: l, items: map.get(l) ?? [] }));
  }, [conversations, query]);

  const saveRename = (c: ConversationRow) => {
    const title = draft.trim();
    setRenamingId(null);
    if (!title || title === c.title) return;
    void renameConversation(c.id, title);
  };

  const confirmDelete = async (c: ConversationRow) => {
    if (typeof window === "undefined") return;
    if (await confirmAction("删除会话", `删除「${c.title || "未命名会话"}」？该会话的消息会一并删除，无法恢复。`)) {
      void deleteConversation(c.id);
    }
  };

  return (
    <div className={cn("lm-agenthist", `lm-agenthist--${variant}`)}>
      <div className="lm-agenthist__top">
        <button
          type="button"
          className="lm-btn lm-btn--primary lm-btn--sm lm-agenthist__new"
          disabled={streaming}
          onClick={() => newChat()}
        >
          <IconPlus size={16} strokeWidth={2.2} />
          新对话
        </button>
      </div>
      <input
        className="lm-agenthist__search"
        placeholder="搜索历史会话"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        aria-label="搜索历史会话"
      />
      {streaming ? <p className="lm-agenthist__note">回答中，暂不能切换会话</p> : null}
      <div className="lm-agenthist__list">
        {groups.length === 0 ? (
          <p className="lm-agenthist__empty">{query ? "没有匹配的会话" : "还没有历史会话，先聊一句吧"}</p>
        ) : (
          groups.map((g) => (
            <div key={g.label} className="lm-agenthist__group">
              <p className="lm-agenthist__grouplabel">{g.label}</p>
              {g.items.map((c) =>
                renamingId === c.id ? (
                  <div key={c.id} className="lm-agenthist__row">
                    <input
                      className="lm-agenthist__rename"
                      value={draft}
                      autoFocus
                      maxLength={60}
                      aria-label="重命名会话"
                      onChange={(e) => setDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          saveRename(c);
                        } else if (e.key === "Escape") {
                          setRenamingId(null);
                        }
                      }}
                    />
                    <button
                      type="button"
                      className="lm-agenthist__act"
                      aria-label="保存名称"
                      disabled={!draft.trim()}
                      onClick={() => saveRename(c)}
                    >
                      存
                    </button>
                    <button type="button" className="lm-agenthist__act" aria-label="取消重命名" onClick={() => setRenamingId(null)}>
                      消
                    </button>
                  </div>
                ) : (
                  <div key={c.id} className={cn("lm-agenthist__row", c.id === conversationId && "lm-agenthist__row--active")}>
                    <button
                      type="button"
                      className="lm-agenthist__item"
                      title={c.title || "未命名会话"}
                      disabled={streaming}
                      onClick={() => void loadConversation(c.id)}
                    >
                      {c.title || "未命名会话"}
                    </button>
                    <button
                      type="button"
                      className="lm-agenthist__act"
                      aria-label={`重命名 ${c.title || "未命名会话"}`}
                      disabled={streaming}
                      onClick={() => {
                        setRenamingId(c.id);
                        setDraft(c.title || "");
                      }}
                    >
                      <IconEdit size={15} strokeWidth={1.8} />
                    </button>
                    <button
                      type="button"
                      className="lm-agenthist__act lm-agenthist__act--danger"
                      aria-label={`删除 ${c.title || "未命名会话"}`}
                      disabled={streaming}
                      onClick={() => confirmDelete(c)}
                    >
                      <IconTrash size={15} strokeWidth={1.8} />
                    </button>
                  </div>
                ),
              )}
            </div>
          ))
        )}
      </div>
      {variant === "sidebar" ? (
        <div className="lm-agenthist__foot">
          <AgentStateCard />
        </div>
      ) : null}
      {variant === "drawer" ? (
        <button type="button" className="lm-agenthist__close" aria-label="关闭历史" onClick={() => useAgentStore.getState().setHistOpen(false)}>
          <IconClose size={18} strokeWidth={2} />
        </button>
      ) : null}
    </div>
  );
}
