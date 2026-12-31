import type PocketBase from "pocketbase";
import { create } from "zustand";
import type { AgentState } from "./progress";
import type { EntryContext } from "./entry";
import { PHOTO_MARK, CABINET_MARK } from "./memory";
import { replyExpression } from "./kaomoji";

export type ToolCard = { name: string; result: unknown | null };
export type UiMessage<CitationSource> = {
  id: string;
  role: "user" | "assistant";
  content: string;
  status: string;
  tools: ToolCard[];
  /** 单条 assistant 消息自己的引用；旧消息/无证据为 [] */
  citations: CitationSource[];
};
export type ConversationRow = { id: string; title: string; updated: string; lastMessageAt?: string };
type SendOpts<CitationSource> = {
  image?: string;
  cabinet?: { keyword: string };
  reuseLastUser?: boolean;
  regenerate?: boolean;
  /** regenerate：成功后要移除的旧 assistant 消息 id（成功前保留可恢复） */
  replaceIds?: string[];
  /** regenerate：失败/取消时恢复的完整消息快照（含旧回答与引用） */
  restoreOnFailure?: UiMessage<CitationSource>[];
};

type AgentStore<CitationSource> = {
  owner: string;
  syncOwner: (owner: string) => void;
  messages: UiMessage<CitationSource>[];
  streaming: boolean;
  conversationId: string | null;
  error: string | null;
  conversations: ConversationRow[];
  histOpen: boolean;
  state: AgentState | null;
  setHistOpen: (v: boolean) => void;
  send: (text: string, opts?: SendOpts<CitationSource>) => Promise<void>;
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

type ChatDependencies<CitationSource> = {
  pb: () => PocketBase;
  toolToken: () => string | null;
  sharedAccount: () => boolean;
  cabinetSummary: (keyword: string) => Promise<{ keyword: string }>;
  businessApi: (path: string) => string;
  uid: (prefix: string) => string;
  timeoutSignal: (ms: number) => AbortSignal;
  normalizeClientCitations: (raw: unknown) => CitationSource[];
  readEntryContext: () => EntryContext | undefined;
  readAgentState: () => Promise<AgentState | undefined>;
  mascotReact: (mood: string | null, ms?: number) => void;
};

// 请求、会话版本和待删记录都属于这一份 store，不能跨实例复用。
export function createConversationStore<CitationSource>({
  pb, toolToken, sharedAccount, cabinetSummary, businessApi, uid, timeoutSignal,
  normalizeClientCitations, readEntryContext, readAgentState, mascotReact,
}: ChatDependencies<CitationSource>) {
  let controller: AbortController | null = null;
  /** 会话/生成生命周期：历史加载、新会话、发送都会推进；过期异步响应必须丢弃。 */
  let lifecycle = 0;
  /** 切号和成功删除会使尚未返回的历史快照失效。 */
  let historyVersion = 0;
  const deleting = new Set<string>();

  /** PocketBase 记录 id：15 位字母数字。重新生成只有收到此形态且非空 messageId 才允许替换。 */
  const PERSISTED_MESSAGE_ID = /^[a-zA-Z0-9]{15}$/;

  function isValidPersistedMessageId(value: unknown): value is string {
    return typeof value === "string" && PERSISTED_MESSAGE_ID.test(value);
  }

  function authHeader(): Record<string, string> {
    const token = pb().authStore.token;
    return token ? { Authorization: `Bearer ${token}` } : {};
  }

  return create<AgentStore<CitationSource>>((set, get) => ({
    owner: "",
    syncOwner: owner => {
      if (owner === get().owner) return;
      // 账号切换使对话、附件、旧请求和历史列表一起失效。
      lifecycle++;
      historyVersion++;
      controller?.abort();
      mascotReact(null);
      set({ owner, messages: [], streaming:false, conversationId:null, error:null,
        conversations:[], histOpen:false, state:null });
    },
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
      if (s.conversationId && deleting.has(s.conversationId)) {
        set({ error: "正在删除该会话，请稍后再试" });
        return;
      }
      if (!pb().authStore.isValid) {
        set({ error: "请先登录后再和小乐对话" });
        return;
      }
      const life = ++lifecycle;
      const label = (opts?.image ? PHOTO_MARK : "") + (opts?.cabinet ? CABINET_MARK : "");
      const userMsg: UiMessage<CitationSource> = { id: uid("msg"), role: "user", content: label + text.trim(), status: "done", tools: [], citations: [] };
      const botMsg: UiMessage<CitationSource> = { id: uid("msg"), role: "assistant", content: "", status: "streaming", tools: [], citations: [] };
      set({
        messages: opts?.reuseLastUser ? [...s.messages, botMsg] : [...s.messages, userMsg, botMsg],
        streaming: true,
        error: null,
      });
      mascotReact("thinking", 0);

      const ctrl = new AbortController();
      controller = ctrl;
      let timedOut = false;
      const deadline = window.setTimeout(() => {
        timedOut = true;
        ctrl.abort();
      }, CLIENT_TIMEOUT_MS);

      /* SSE 必须绑定具体 assistant 消息 id；不能依赖"数组最后一项"（历史/生成交错时会写错消息）。 */
      const patchBot = (patch: Partial<UiMessage<CitationSource>> | ((m: UiMessage<CitationSource>) => Partial<UiMessage<CitationSource>>)) =>
        set((st) => ({
          messages: st.messages.map((m) =>
            m.id === botMsg.id ? { ...m, ...(typeof patch === "function" ? patch(m) : patch) } : m,
          ),
        }));

      let replyTail = "";
      let failed = false;
      let httpFailed = false;
      let persistFailed = false;
      let doneReceived = false;
      let failureMessage = "";
      const markFailure = (message: string, status: "error" | "aborted" = "error") => {
        failed = true;
        failureMessage = message;
        patchBot({ status });
        if (life !== lifecycle) return;
        set({ error: message });
        mascotReact("confused");
      };

      try {
        // 仅在本人主动附带展柜时读取。两张委托票始终留在各自的请求路径。
        let cabinet = opts?.cabinet;
        if (cabinet && sharedAccount()) {
          const site = pb().authStore.token, tools = toolToken(), keyword = cabinet.keyword.trim();
          try {
            if (!tools) throw Error();
            const summary = await cabinetSummary(keyword);
            if (site !== pb().authStore.token || tools !== toolToken()) throw Error();
            cabinet = summary;
          } catch {
            if (life === lifecycle) markFailure("无法核对当前展柜，请刷新后重新附上");
            return;
          }
          if (life !== lifecycle || ctrl.signal.aborted) return;
        }
        const res = await fetch(businessApi("/api/agent/chat"), {
          method: "POST",
          headers: { "Content-Type": "application/json", ...authHeader() },
          body: JSON.stringify({
            conversationId: get().conversationId,
            requestId: uid("req"),
            message: text.trim(),
            image: opts?.image,
            cabinet,
            /* 只有上一轮已落库（会话存在）才走 regenerate 服务端语义；
               首次发送失败时没有 user 行可复用，仍按普通发送补上 */
            regenerate: Boolean(opts?.regenerate && get().conversationId),
            context: readEntryContext(),
          }),
          signal: ctrl.signal,
        });
        if (!res.ok || !res.body) {
          const body = (await res.json().catch(() => null)) as { error?: string } | null;
          httpFailed = true;
          markFailure(body?.error ?? "小乐暂时无法回答");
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
            if (life !== lifecycle) return;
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
              if (life === lifecycle) set({ conversationId: String(j.conversationId ?? "") || null });
            } else if (event === "text_delta") {
              const delta = String(j.text ?? "");
              replyTail = (replyTail + delta).slice(-40);
              patchBot((m) => ({ content: m.content + delta }));
              // 只在可能收到完整颜文字时检查末尾，支持跨片段的表情。
              if (!failed && !doneReceived && /[)）]\s*$/u.test(delta)) {
                const face = replyExpression(replyTail);
                if (face) mascotReact(face, 0);
              }
            } else if (event === "tool_start") {
              patchBot((m) => ({ tools: [...m.tools, { name: String(j.name), result: null }] }));
            } else if (event === "tool_result") {
              patchBot((m) => ({
                tools: m.tools.map((t) => (t.name === j.name && t.result === null ? { ...t, result: j.result } : t)),
              }));
            } else if (event === "citations") {
              /* 可选事件：旧服务端不发、旧客户端忽略都不影响正文；只落到当前这条 assistant。 */
              patchBot({ citations: normalizeClientCitations(j.citations) });
            } else if (event === "error") {
              markFailure(String(j.message ?? "小乐开了个小差"));
            } else if (event === "done") {
              if (failed) continue;
              const messageId = j.messageId;
              /* 重新生成必须收到合法且非空的 PB messageId（15 位字母数字）才允许替换旧回答；
                 缺失/空白/非法 id 一律按失败处理，恢复旧回答。 */
              if (opts?.regenerate && !isValidPersistedMessageId(messageId)) {
                persistFailed = true;
                markFailure("重新生成未成功落库，已保留上一次回答");
                continue;
              }
              doneReceived = true;
              patchBot({ status: "done" });
              mascotReact(replyExpression(replyTail) ?? "answer");
              void get().refreshHistory();
              void get().fetchState();
            }
          }
        }
        if (!failed) {
          if (opts?.regenerate && !doneReceived) {
            markFailure("重新生成中断，已保留上一次回答");
          } else {
            patchBot((m) => (m.status === "streaming" ? { status: "done" } : {}));
          }
        }
      } catch {
        if (timedOut) markFailure(opts?.restoreOnFailure ? "响应超时，已保留上一次回答" : "响应超时，请重试");
        else if (ctrl.signal.aborted) {
          markFailure(opts?.restoreOnFailure ? "已停止生成，已保留上一次回答" : "", "aborted");
        } else markFailure(opts?.restoreOnFailure ? "网络异常，已保留上一次回答" : "网络异常，请重试");
      } finally {
        window.clearTimeout(deadline);
        if (controller === ctrl) controller = null;
        if (life === lifecycle) {
          if (failed && opts?.restoreOnFailure) {
            /* 重新生成失败/取消：恢复旧回答及其引用，不完成替换。 */
            set({
              messages: opts.restoreOnFailure,
              error: failureMessage || "重新生成失败，已保留上一次回答",
              streaming: false,
            });
          } else {
            if (httpFailed) {
              /* 普通发送 HTTP 失败：移除空占位，保留用户消息（沿用旧行为）。 */
              set((st) => ({ messages: st.messages.filter((m) => m.id !== botMsg.id) }));
            }
            if (!failed && opts?.replaceIds?.length) {
              /* 只有新回答成功才移除旧 assistant；引用随旧消息一起消失。 */
              const replace = new Set(opts.replaceIds);
              set((st) => ({ messages: st.messages.filter((m) => !replace.has(m.id)) }));
            }
            if (!failed) set({ error: null });
            set({ streaming: false });
          }
          if (persistFailed) set({ error: failureMessage || "重新生成失败，已保留上一次回答" });
        }
        if (life === lifecycle && !failed && !doneReceived) mascotReact(null);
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
      if (lastUser.content.startsWith(PHOTO_MARK) || lastUser.content.startsWith(CABINET_MARK)) {
        set({ error: "图片和展柜仅授权一次，请重新附上资料后发送" });
        return;
      }
      /* 重新生成期间旧回答与引用保留在 messages 里（可恢复）；只有 done 成功才移除。
         新增的 streaming assistant 追加在后面，SSE 按新消息 id 更新，不会串到旧回答。 */
      const replaceIds = msgs
        .slice(idx + 1)
        .filter((m) => m.role === "assistant")
        .map((m) => m.id);
      set({ error: null });
      await get().send(lastUser.content, {
        reuseLastUser: true,
        regenerate: true,
        replaceIds,
        restoreOnFailure: msgs,
      });
    },

    newChat: () => {
      if (get().streaming) return;
      mascotReact(null);
      lifecycle += 1;
      set({ messages: [], conversationId: null, error: null, histOpen: false });
    },

    loadConversation: async (cid) => {
      if (get().streaming) return;
      /* 请求世代：两个历史请求乱序返回、历史加载与生成交错时，过期响应不得覆盖新状态。 */
      mascotReact(null);
      const life = ++lifecycle;
      const version = historyVersion;
      try {
        const res = await fetch(businessApi(`/api/agent/history?id=${cid}`), { headers: authHeader() });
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
        if (life !== lifecycle || version !== historyVersion || get().streaming) return;
        if (!body.ok) {
          set({ error: "历史读取失败" });
          return;
        }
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
        if (life === lifecycle && version === historyVersion) set({ error: "历史读取失败" });
      }
    },

    deleteConversation: async (cid) => {
      if (get().streaming || deleting.has(cid)) return;
      const owner = get().owner;
      const version = historyVersion;
      deleting.add(cid);
      try {
        const response = await fetch(businessApi(`/api/agent/history?id=${encodeURIComponent(cid)}`), {
          method: "DELETE", headers: authHeader(), signal: timeoutSignal(20_000),
        });
        if (!response.ok || (await response.json())?.ok !== true) throw Error("未确认删除");
        if (owner !== get().owner) return;
        historyVersion++;
        set(s => ({ conversations: s.conversations.filter(row => row.id !== cid) }));
        if (get().conversationId === cid) get().newChat();
        await get().refreshHistory();
      } catch {
        if (owner === get().owner && version === historyVersion) set({ error: "未能确认删除，请刷新后重试" });
      } finally {
        deleting.delete(cid);
      }
    },

    refreshHistory: async () => {
      const owner = get().owner;
      const version = historyVersion;
      try {
        const res = await fetch(businessApi("/api/agent/history"), { headers: authHeader() });
        const body = (await res.json()) as { ok: boolean; conversations?: ConversationRow[] };
        if (owner === get().owner && version === historyVersion && body.ok) set({ conversations: body.conversations ?? [] });
      } catch {
        /* 历史列表失败不挡对话 */
      }
    },

    renameConversation: async (cid, title) => {
      try {
        const res = await fetch(businessApi(`/api/agent/history?id=${cid}`), {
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
      try {
        const body = await readAgentState();
        if (!body) return;
        set({ state: body });
        /* 不写桌宠全局心情：/agent 的状态卡自己按 state.mood 兜底；
           否则离开本页后桌宠会一直停在 happy，永不休眠 */
      } catch {
        /* 状态读取失败不挡对话 */
      }
    },
  }));
}
