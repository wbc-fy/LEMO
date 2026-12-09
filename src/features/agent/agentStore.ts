import { create } from "zustand";
import { pb } from "@/lib/pocketbase";
import { normalizeClientCitations, type CitationSource } from "@/lib/knowledge/citation-types";
import { uid } from "@/lib/utils";
import { mascotReact, useMascotStore } from "@/features/mascot/mascotStore";
import { readEntryContext } from "./entry";

export type ToolCard = { name: string; result: unknown | null };
export type UiMessage = {
  id: string;
  role: "user" | "assistant";
  content: string;
  status: string;
  tools: ToolCard[];
  /** 单条 assistant 消息自己的引用；旧消息/无证据为 [] */
  citations: CitationSource[];
};
export type ConversationRow = { id: string; title: string; updated: string; lastMessageAt?: string };
export type AgentState = {
  exp: number;
  level: number;
  name: string;
  into: number;
  per: number;
  progress: number;
  mood: string;
  chatCount: number;
  /** 服务端 LEMO_AGENT_ENABLED；false 时页面仍可看历史/工具箱，但发消息会 503 */
  enabled?: boolean;
};

type SendOpts = { reuseLastUser?: boolean; regenerate?: boolean };

type AgentStore = {
  messages: UiMessage[];
  streaming: boolean;
  conversationId: string | null;
  error: string | null;
  conversations: ConversationRow[];
  histOpen: boolean;
  state: AgentState | null;
  setHistOpen: (v: boolean) => void;
  send: (text: string, opts?: SendOpts) => Promise<void>;
  stop: () => void;
  regenerate: () => Promise<void>;
  newChat: () => void;
  loadConversation: (cid: string) => Promise<void>;
  deleteConversation: (cid: string) => Promise<void>;
  renameConversation: (cid: string, title: string) => Promise<void>;
  refreshHistory: () => Promise<void>;
  fetchState: () => Promise<void>;
  dismissError: () => void;
};

/** 客户端总死线：fetch 黑洞挂起时也要落定，否则 streaming 永真、后续发送全静默 */
const CLIENT_TIMEOUT_MS = 65_000;

let controller: AbortController | null = null;

function authHeader(): Record<string, string> {
  const token = pb().authStore.token;
  return token ? { Authorization: `Bearer ${token}` } : {};
}

export const useAgentStore = create<AgentStore>((set, get) => ({
  messages: [],
  streaming: false,
  conversationId: null,
  error: null,
  conversations: [],
  histOpen: false,
  state: null,
  setHistOpen: (histOpen) => set({ histOpen }),
  dismissError: () => set({ error: null }),

  send: async (text, opts) => {
    const s = get();
    if (s.streaming || !text.trim()) return;
    if (!pb().authStore.isValid) {
      set({ error: "请先登录后再和小乐对话" });
      return;
    }
    const userMsg: UiMessage = { id: uid("msg"), role: "user", content: text.trim(), status: "done", tools: [], citations: [] };
    const botMsg: UiMessage = { id: uid("msg"), role: "assistant", content: "", status: "streaming", tools: [], citations: [] };
    set({
      messages: opts?.reuseLastUser ? [...s.messages, botMsg] : [...s.messages, userMsg, botMsg],
      streaming: true,
      error: null,
    });
    useMascotStore.getState().setMood("thinking");

    const ctrl = new AbortController();
    controller = ctrl;
    let timedOut = false;
    const deadline = window.setTimeout(() => {
      timedOut = true;
      ctrl.abort();
    }, CLIENT_TIMEOUT_MS);

    const patchLast = (patch: Partial<UiMessage> | ((m: UiMessage) => Partial<UiMessage>)) =>
      set((st) => ({
        messages: st.messages.map((m, i) =>
          i === st.messages.length - 1 ? { ...m, ...(typeof patch === "function" ? patch(m) : patch) } : m,
        ),
      }));

    try {
      const res = await fetch("/api/agent/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...authHeader() },
        body: JSON.stringify({
          conversationId: get().conversationId,
          requestId: uid("req"),
          message: text.trim(),
          /* 只有上一轮已落库（会话存在）才走 regenerate 服务端语义；
             首次发送失败时没有 user 行可复用，仍按普通发送补上 */
          regenerate: Boolean(opts?.regenerate && get().conversationId),
          context: readEntryContext(),
        }),
        signal: ctrl.signal,
      });
      if (!res.ok || !res.body) {
        const body = (await res.json().catch(() => null)) as { error?: string } | null;
        set((st) => ({ messages: st.messages.slice(0, -1), error: body?.error ?? "小乐暂时无法回答", streaming: false }));
        mascotReact("confused");
        return;
      }
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buf = "";
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += decoder.decode(value, { stream: true });
        const chunks = buf.split("\n\n");
        buf = chunks.pop() ?? "";
        for (const chunk of chunks) {
          let event = "message";
          let data = "";
          for (const line of chunk.split("\n")) {
            if (line.startsWith("event: ")) event = line.slice(7).trim();
            else if (line.startsWith("data: ")) data = line.slice(6);
          }
          if (!data) continue;
          let j: Record<string, unknown>;
          try {
            j = JSON.parse(data);
          } catch {
            continue;
          }
          if (event === "start") {
            set({ conversationId: String(j.conversationId ?? "") || null });
          } else if (event === "text_delta") {
            patchLast((m) => ({ content: m.content + String(j.text ?? "") }));
          } else if (event === "tool_start") {
            patchLast((m) => ({ tools: [...m.tools, { name: String(j.name), result: null }] }));
          } else if (event === "tool_result") {
            patchLast((m) => ({
              tools: m.tools.map((t) => (t.name === j.name && t.result === null ? { ...t, result: j.result } : t)),
            }));
          } else if (event === "citations") {
            /* 可选事件：旧服务端不发、旧客户端忽略都不影响正文；只落到当前这条 assistant。 */
            patchLast({ citations: normalizeClientCitations(j.citations) });
          } else if (event === "error") {
            patchLast({ status: "error" });
            set({ error: String(j.message ?? "小乐开了个小差") });
            mascotReact("confused");
          } else if (event === "done") {
            patchLast({ status: "done" });
            mascotReact("answer");
            void get().refreshHistory();
            void get().fetchState();
          }
        }
      }
      patchLast((m) => (m.status === "streaming" ? { status: "done" } : {}));
    } catch {
      if (timedOut) {
        patchLast({ status: "error" });
        set({ error: "响应超时，请重试" });
      } else if (ctrl.signal.aborted) {
        patchLast({ status: "aborted" });
      } else {
        patchLast({ status: "error" });
        set({ error: "网络异常，请重试" });
      }
      mascotReact("confused");
    } finally {
      window.clearTimeout(deadline);
      if (controller === ctrl) controller = null;
      set({ streaming: false });
      const mood = useMascotStore.getState().mood;
      if (mood === "thinking") useMascotStore.getState().setMood("idle");
    }
  },

  stop: () => controller?.abort(),

  regenerate: async () => {
    const msgs = get().messages;
    let idx = -1;
    for (let i = msgs.length - 1; i >= 0; i--) {
      if (msgs[i].role === "user") {
        idx = i;
        break;
      }
    }
    if (idx < 0 || get().streaming) return;
    const lastUser = msgs[idx];
    set({ messages: msgs.slice(0, idx + 1), error: null });
    await get().send(lastUser.content, { reuseLastUser: true, regenerate: true });
  },

  newChat: () => {
    if (get().streaming) return;
    set({ messages: [], conversationId: null, error: null, histOpen: false });
  },

  loadConversation: async (cid) => {
    if (get().streaming) return;
    try {
      const res = await fetch(`/api/agent/history?id=${cid}`, { headers: authHeader() });
      const body = (await res.json()) as {
        ok: boolean;
        messages?: {
          id: string;
          role: string;
          content: string;
          status: string;
          toolResults?: ToolCard[];
          citations?: unknown;
        }[];
      };
      if (!body.ok) return;
      set({
        conversationId: cid,
        histOpen: false,
        error: null,
        messages: (body.messages ?? [])
          .filter((m) => m.role === "user" || m.role === "assistant")
          .map((m) => ({
            id: m.id,
            role: m.role as "user" | "assistant",
            content: m.content ?? "",
            status: m.status ?? "done",
            tools: (m.toolResults ?? []).map((t) => ({ name: t.name, result: t.result })),
            citations: normalizeClientCitations(m.citations),
          })),
      });
    } catch {
      set({ error: "历史读取失败" });
    }
  },

  deleteConversation: async (cid) => {
    if (get().streaming) return;
    try {
      await fetch(`/api/agent/history?id=${cid}`, { method: "DELETE", headers: authHeader() });
      if (get().conversationId === cid) get().newChat();
      await get().refreshHistory();
    } catch {
      set({ error: "删除失败" });
    }
  },

  refreshHistory: async () => {
    try {
      const res = await fetch("/api/agent/history", { headers: authHeader() });
      const body = (await res.json()) as { ok: boolean; conversations?: ConversationRow[] };
      if (body.ok) set({ conversations: body.conversations ?? [] });
    } catch {
      /* 历史列表失败不挡对话 */
    }
  },

  renameConversation: async (cid, title) => {
    try {
      const res = await fetch(`/api/agent/history?id=${cid}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", ...authHeader() },
        body: JSON.stringify({ title }),
      });
      if (res.ok) await get().refreshHistory();
      else set({ error: "重命名失败" });
    } catch {
      set({ error: "重命名失败" });
    }
  },

  fetchState: async () => {
    if (!pb().authStore.isValid) return;
    try {
      const res = await fetch("/api/agent/state", { headers: authHeader() });
      const body = (await res.json()) as { ok: boolean } & AgentState;
      if (!body.ok) return;
      set({ state: body });
      /* 不写桌宠全局心情：/agent 的状态卡自己按 state.mood 兜底；
         否则离开本页后桌宠会一直停在 happy，永不休眠 */
    } catch {
      /* 状态读取失败不挡对话 */
    }
  },
}));
