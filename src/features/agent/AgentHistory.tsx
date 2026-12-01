"use client";

/** DeepSeek 式历史：桌面左侧栏 / 移动抽屉；按时间分组 + 搜索 + 重命名 + 删除 + 新对话。 */
import { useMemo, useState } from "react";
import { useAgentStore, type ConversationRow } from "./agentStore";

function groupLabel(updated: string, now: number): string {
  const t = new Date(updated).getTime();
  if (!Number.isFinite(t)) return "更早";
  const day = 86_400_000;
  const startOfToday = new Date(now).setHours(0, 0, 0, 0);
  if (t >= startOfToday) return "今天";
  if (t >= startOfToday - day) return "昨天";
  if (t >= startOfToday - 7 * day) return "7 天内";
  if (t >= startOfToday - 30 * day) return "30 天内";
  return "更早";
}

const ORDER = ["今天", "昨天", "7 天内", "30 天内", "更早"];

export default function AgentHistory({ variant }: { variant: "sidebar" | "drawer" }) {
  const conversations = useAgentStore((s) => s.conversations);
  const conversationId = useAgentStore((s) => s.conversationId);
  const loadConversation = useAgentStore((s) => s.loadConversation);
  const deleteConversation = useAgentStore((s) => s.deleteConversation);
  const renameConversation = useAgentStore((s) => s.renameConversation);
  const newChat = useAgentStore((s) => s.newChat);
  const setHistOpen = useAgentStore((s) => s.setHistOpen);

  const [query, setQuery] = useState("");
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [draft, setDraft] = useState("");

  const groups = useMemo(() => {
    const now = Date.now();
    const q = query.trim().toLowerCase();
    const filtered = q ? conversations.filter((c) => (c.title || "").toLowerCase().includes(q)) : conversations;
    const map = new Map<string, ConversationRow[]>();
    for (const c of filtered) {
      const label = groupLabel(c.updated, now);
      const arr = map.get(label) ?? [];
      arr.push(c);
      map.set(label, arr);
    }
    return ORDER.filter((l) => map.has(l)).map((l) => ({ label: l, items: map.get(l) ?? [] }));
  }, [conversations, query]);

  const closeIfDrawer = () => {
    if (variant === "drawer") setHistOpen(false);
  };

  return (
    <div className={variant === "sidebar" ? "lm-agent__sidebar" : "lm-agent__histpanel"}>
      <div className="lm-agent__histtop">
        <button
          type="button"
          className="lm-btn lm-btn--sm lm-agent__newchat"
          onClick={() => {
            newChat();
            closeIfDrawer();
          }}
        >
          ＋ 新对话
        </button>
        {variant === "drawer" ? (
          <button type="button" className="lm-agent__histclose" aria-label="关闭历史" onClick={() => setHistOpen(false)}>
            ×
          </button>
        ) : null}
      </div>
      <input
        className="lm-agent__histsearch"
        placeholder="搜索历史会话"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        aria-label="搜索历史会话"
      />
      <div className="lm-agent__histlist">
        {groups.length === 0 ? (
          <p className="lm-agent__histempty">{query ? "没有匹配的会话" : "还没有历史会话"}</p>
        ) : (
          groups.map((g) => (
            <div key={g.label}>
              <p className="lm-agent__histgroup">{g.label}</p>
              {g.items.map((c) =>
                renamingId === c.id ? (
                  <div key={c.id} className="lm-agent__histrow">
                    <input
                      className="lm-agent__histrename"
                      value={draft}
                      autoFocus
                      onChange={(e) => setDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          void renameConversation(c.id, draft);
                          setRenamingId(null);
                        } else if (e.key === "Escape") setRenamingId(null);
                      }}
                      aria-label="重命名会话"
                    />
                    <button
                      type="button"
                      className="lm-agent__histact"
                      onClick={() => {
                        void renameConversation(c.id, draft);
                        setRenamingId(null);
                      }}
                    >
                      存
                    </button>
                    <button type="button" className="lm-agent__histact" onClick={() => setRenamingId(null)}>
                      消
                    </button>
                  </div>
                ) : (
                  <div key={c.id} className="lm-agent__histrow">
                    <button
                      type="button"
                      className={c.id === conversationId ? "lm-agent__histitem lm-agent__histitem--active" : "lm-agent__histitem"}
                      onClick={() => {
                        void loadConversation(c.id);
                        closeIfDrawer();
                      }}
                    >
                      {c.title || "未命名会话"}
                    </button>
                    <button
                      type="button"
                      className="lm-agent__histact"
                      aria-label={`重命名 ${c.title}`}
                      onClick={() => {
                        setRenamingId(c.id);
                        setDraft(c.title || "");
                      }}
                    >
                      ✎
                    </button>
                    <button
                      type="button"
                      className="lm-agent__histact"
                      aria-label={`删除 ${c.title}`}
                      onClick={() => void deleteConversation(c.id)}
                    >
                      ×
                    </button>
                  </div>
                ),
              )}
            </div>
          ))
        )}
      </div>
    </div>
  );
}