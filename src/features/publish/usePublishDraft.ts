"use client";

import { sessionAccess } from "@/lib/edition/access";

import { useCallback, useEffect, useRef, useState } from "react";
import type { UseFormReset } from "react-hook-form";
import { useRouter } from "next/navigation";
import { useToast } from "@/components/ui/Toast";
import { featureFlags, forumEnabled } from "@/lib/config";
import { getCurrentUser } from "@/lib/api/users";
import {
  clearPostDraft, dropServerDraft, isDraftOnServer, postDraftOwnerId, readPostDraft, saveDraftPost, writePostDraft,
} from "@/lib/api/posts/drafts";
import type { PublishFormValues } from "@/lib/formSchemas";
import type { Post, PostDraftSnapshot } from "@/lib/types";
import { timeAgo, uid } from "@/lib/utils";
import { buildDraftPost, categoryOfTags, draftSig, postToForm, type DraftAuthor } from "./draftModel";

/* 自动草稿两档防抖（批次14）：本机快照要快到能接住崩溃/杀进程，服务器草稿要稳到
   不把作者每敲一个字变成一次 PATCH（也免得敏感词钩子被反复触发） */
const DRAFT_LOCAL_MS = 1500;
const DRAFT_SERVER_MS = 20000;

type DraftOptions = PublishFormValues & {
  editId: string | null;
  editingReady?: boolean;
  postsReturn: string | null;
  category: string;
  reset: UseFormReset<PublishFormValues>;
  setCategory: (category: string) => void;
};

export function usePublishDraft({
  editId, editingReady = true, postsReturn, reset, setCategory, title, content, dest, category, coverIdx, kitId = "", siteTags,
}: DraftOptions) {
  const router = useRouter();
  const toast = useToast();
  // 始终使用开始编辑时的账号。晚到的查询与定时器不能把旧文字写到新账号的键里。
  const [ownerId] = useState(postDraftOwnerId);
  // 国际新稿先完成快照核对再开放编辑，防止稍后 reset 或切换到账号草稿时覆盖首笔输入。
  const [restored, setRestored] = useState(false);
  const restoringDraft = sessionAccess.waitForDraftOwner && featureFlags.postDraftAutosave && !editId && !restored;
  const isOwner = useCallback(() => ownerId === postDraftOwnerId(), [ownerId]);
  const [draftNotice, setDraftNotice] = useState<{ text: string; pending: boolean } | null>(null);
  const [draftState, setDraftState] = useState("");
  const [savingDraft, setSavingDraft] = useState(false);
  const draftRef = useRef<{ legacyId: string; serverDraft: boolean; pushedSig: string }>({
    legacyId: "",
    serverDraft: false,
    pushedSig: "",
  });
  const valuesRef = useRef({ title: "", content: "", dest: "", category: "", kitId: "", siteTags: undefined as string[] | undefined, coverIdx: 0 });
  const pendingSnapRef = useRef<PostDraftSnapshot | null>(null);
  const authorRef = useRef<DraftAuthor | null>(null);
  const serverEligibleRef = useRef(true);
  const draftBlockedRef = useRef(false);
  const draftWriteRef = useRef<Promise<void> | null>(null);
  const timersRef = useRef<{
    local: ReturnType<typeof setTimeout> | null;
    server: ReturnType<typeof setTimeout> | null;
  }>({ local: null, server: null });

  /** 当前填写内容 → 本机快照。标题与正文都空 = 没有可恢复的东西，返回 null 不写空壳 */
  const buildSnapshot = useCallback((): PostDraftSnapshot | null => {
    if (!isOwner() || draftBlockedRef.current || pendingSnapRef.current) return null;
    // 直达编辑页时先等稿件和权限核对完成，避免待审核稿或上一页残留文字覆盖本机草稿。
    if (!editingReady || restoringDraft) return null;
    const v = valuesRef.current;
    if (!v.title.trim() && !v.content.trim()) return null;
    if (!draftRef.current.legacyId) draftRef.current.legacyId = uid("draft");
    return {
      legacyId: draftRef.current.legacyId,
      kitId: v.kitId,
      siteTags: v.siteTags,
      title: v.title,
      content: v.content,
      dest: v.dest || "发现",
      category: v.category,
      coverIdx: v.coverIdx,
      savedAt: new Date().toISOString(),
      serverDraft: draftRef.current.serverDraft,
    };
  }, [editingReady, restoringDraft, isOwner]);

  const flushLocalDraft = useCallback(() => {
    if (!featureFlags.postDraftAutosave) return;
    const snap = buildSnapshot();
    if (!snap) return;
    const saved = writePostDraft(ownerId, snap);
    const serverCurrent = draftRef.current.serverDraft && draftRef.current.pushedSig === draftSig(snap);
    setDraftState(serverCurrent
      ? "文字已存草稿箱"
      : saved ? "文字已暂存本机" : "暂存失败，请勿离开");
  }, [buildSnapshot, ownerId]);

  /** 服务器草稿层（尽力而为）：标题空的不建（草稿箱里会是一片空白，发布也必填标题）；
   *  目标行不是草稿的一律不写（API 层还会再判一次，两道门同一语义） */
  const pushServerDraft = useCallback(async () => {
    if (!featureFlags.postDraftAutosave || draftBlockedRef.current || draftWriteRef.current) return;
    const v = valuesRef.current;
    if (!v.title.trim() || !serverEligibleRef.current) return;
    const sig = draftSig(v);
    if (sig === draftRef.current.pushedSig) return;
    const snap = buildSnapshot();
    if (!snap) return;
    setSavingDraft(true);
    const write = (async () => {
      const result = await saveDraftPost(buildDraftPost(snap, ownerId, authorRef.current)).catch(() => ({ ok: false }));
      if (!isOwner() || draftRef.current.legacyId !== snap.legacyId) return;
      if (result.ok) {
        draftRef.current.serverDraft = true;
        draftRef.current.pushedSig = sig;
      }
      // 发布等待本次写入结束并清理草稿。期间不覆盖发布状态。
      if (draftBlockedRef.current) return;
      const local = buildSnapshot();
      const stored = local && writePostDraft(ownerId, local);
      setDraftState(
        result.ok && sig === draftSig(valuesRef.current)
          ? "文字已存草稿箱"
          : stored ? "文字已暂存本机" : "暂存失败，请勿离开"
      );
    })();
    draftWriteRef.current = write;
    try {
      await write;
    } finally {
      draftWriteRef.current = null;
      setSavingDraft(false);
    }
  }, [isOwner, buildSnapshot, ownerId]);

  /** 快照回填表单（图片状态机不吃快照——图片本来就不进草稿） */
  const applyDraftSnapshot = useCallback(
    (snap: PostDraftSnapshot) => {
      reset({ kitId: snap.kitId, siteTags: snap.siteTags, title: snap.title, content: snap.content, dest: forumEnabled ? snap.dest : "发现", coverIdx: snap.coverIdx });
      setCategory(snap.category);
    },
    [reset, setCategory]
  );

  /* 字段变化 → 两档防抖落盘。cleanup 兼作 clearTimeout，每敲一个字就作废上一轮
     定时器——这就是防抖本体，不需要额外的脏标记 */
  useEffect(() => {
    if (!featureFlags.postDraftAutosave) return;
    valuesRef.current = { title, content, dest, category, coverIdx, kitId, siteTags };
    if (!draftBlockedRef.current) setDraftState(title.trim() || content.trim() ? "文字待暂存" : "");
    const t = timersRef.current;
    if (t.local) clearTimeout(t.local);
    if (t.server) clearTimeout(t.server);
    t.local = setTimeout(flushLocalDraft, DRAFT_LOCAL_MS);
    t.server = setTimeout(() => void pushServerDraft(), DRAFT_SERVER_MS);
    return () => {
      if (t.local) clearTimeout(t.local);
      if (t.server) clearTimeout(t.server);
    };
  }, [category, content, coverIdx, kitId, siteTags, dest, flushLocalDraft, pushServerDraft, title]);

  /* pagehide 只补最后一脚：优雅退出才有信号，崩溃/杀进程不触发——所以真正的兜底
     是上面那两档定时写，这里只是把最后几秒的输入也带上（服务器那趟大概率被掐，
     但本机快照一定落得住） */
  useEffect(() => {
    const flush = () => {
      flushLocalDraft();
      void pushServerDraft();
    };
    window.addEventListener("pagehide", flush);
    // WebView 后退是站内导航，可能不会触发 pagehide。先同步保住防抖窗口内的文字。
    const hide = () => { if (document.hidden) flushLocalDraft(); };
    const leaving = () => { if (location.pathname !== "/publish") flushLocalDraft(); };
    window.addEventListener("popstate", leaving);
    document.addEventListener("visibilitychange", hide);
    return () => {
      window.removeEventListener("pagehide", flush);
      window.removeEventListener("popstate", leaving);
      document.removeEventListener("visibilitychange", hide);
    };
  }, [flushLocalDraft, pushServerDraft]);

  /* 作者身份预取：草稿行也要带 authorName/头像（与提交路径同款兜底） */
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const me = await getCurrentUser().catch(() => null);
      if (!cancelled && me && me.id === ownerId) authorRef.current = { id: me.id, name: me.name, handle: me.handle, avatar: me.avatar };
    })();
    return () => {
      cancelled = true;
    };
  }, [ownerId]);

  /* 新建态挂载：本机有快照就自动回填。快照声称服务器已有草稿行时先探一次——
     探到就整页切到 ?edit=<id>（内容从行里读，也不会另建一条重复行），
     探不到（那次写入其实没成）就照本机快照继续填 */
  useEffect(() => {
    if (sessionAccess.waitForDraftOwner && editId) setRestored(false);
    if (!isOwner() || editId || !featureFlags.postDraftAutosave) return;
    const snap = readPostDraft(ownerId);
    if (!snap) {
      if (sessionAccess.waitForDraftOwner) setRestored(true);
      return;
    }
    draftRef.current = { legacyId: snap.legacyId, serverDraft: snap.serverDraft, pushedSig: "" };
    const restoredText = `已恢复草稿${snap.savedAt ? `（${timeAgo(snap.savedAt)}）` : ""} · 仅恢复文字`;
    if (!snap.serverDraft) {
      applyDraftSnapshot(snap);
      setDraftNotice({ text: restoredText, pending: false });
      if (sessionAccess.waitForDraftOwner) setRestored(true);
      return;
    }
    let cancelled = false;
    void (async () => {
      const live = await isDraftOnServer(snap.legacyId);
      if (cancelled || !isOwner() || draftRef.current.legacyId !== snap.legacyId) return;
      if (live) {
        router.replace("/publish?edit=" + encodeURIComponent(snap.legacyId) + (postsReturn ? "&from=my-posts" : ""));
        return;
      }
      draftRef.current.serverDraft = false;
      writePostDraft(ownerId, { ...snap, serverDraft: false });
      applyDraftSnapshot(snap);
      setDraftNotice({ text: restoredText, pending: false });
      if (sessionAccess.waitForDraftOwner) setRestored(true);
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editId]);

  /** 「使用本机版本继续」（编辑态发现本机快照比服务器新时不静默覆盖线上内容） */
  const onUseLocalDraft = () => {
    const snap = pendingSnapRef.current;
    if (!snap || !isOwner()) return;
    applyDraftSnapshot(snap);
    pendingSnapRef.current = null;
    setDraftNotice({ text: "已恢复本机文字", pending: false });
  };

  /** 丢弃草稿：清本机快照 + 删服务器影子行，并换一个新 id（否则接着打字会把
   *  刚删的那条又 upsert 回来）。表单里已经填的东西不动——丢的是"草稿"这份存档 */
  const onDiscardDraft = () => {
    const shadow = draftRef.current.serverDraft ? draftRef.current.legacyId : "";
    if (!isOwner()) return;
    clearPostDraft(ownerId);
    if (shadow) void dropServerDraft(shadow);
    draftRef.current = { legacyId: uid("draft"), serverDraft: false, pushedSig: "" };
    pendingSnapRef.current = null;
    setDraftNotice(null);
    setDraftState("");
  };

  const onDiscardPendingSnapshot = () => {
    if (!isOwner() || JSON.stringify(readPostDraft(ownerId)) !== JSON.stringify(pendingSnapRef.current)) {
      toast.show("本机草稿已变化，请重新打开编辑页。", "error");
      return;
    }
    clearPostDraft(ownerId);
    pendingSnapRef.current = null;
    setDraftNotice(null);
    setDraftState("");
  };

  const attachDraft = useCallback((found: Post) => {
    if (!isOwner()) return;
    const form = postToForm(found);
    const serverDraftSig = draftSig({ ...form, category: categoryOfTags(found.tags) });
    draftRef.current = {
      legacyId: found.id,
      serverDraft: found.status === "draft",
      pushedSig: serverDraftSig,
    };
    serverEligibleRef.current =
      found.status !== "published" && found.status !== "pending" && found.status !== "removed";
    /* 本机若还留着一份与服务器不同的未提交内容（编辑已发布帖时不会有服务器草稿，
       这一层就是唯一的兜底），不静默覆盖线上内容——给「用本机版本继续 / 丢弃」 */
    const snap = readPostDraft(ownerId);
    if (
      snap &&
      snap.legacyId === found.id &&
      draftSig(snap) !== serverDraftSig
    ) {
      pendingSnapRef.current = snap;
      setDraftNotice({
        text: `本机有未同步的文字（${timeAgo(snap.savedAt)}）`,
        pending: true,
      });
    }
  }, [isOwner, ownerId]);

  function pauseDraft() {
    /* 提交期间停自动草稿并作废待发的定时器：否则发布成功后那发 20s 延迟写会把
       刚删掉的影子草稿再 upsert 回来（幽灵草稿），或把半提交状态写进草稿行 */
    draftBlockedRef.current = true;
    const pendingTimers = timersRef.current;
    if (pendingTimers.local) clearTimeout(pendingTimers.local);
    if (pendingTimers.server) clearTimeout(pendingTimers.server);
    return draftWriteRef.current;
  }

  function resumeDraft() {
    draftBlockedRef.current = false;
    flushLocalDraft();
  }

  return {
    ownerId, isOwner, draftNotice, draftState, savingDraft, restoringDraft, attachDraft, flushLocalDraft, pushServerDraft,
    onUseLocalDraft, onDiscardDraft, onDiscardPendingSnapshot, pauseDraft, resumeDraft,
    hasPendingDraft: () => Boolean(pendingSnapRef.current),
    shadowDraftId: () => draftRef.current.serverDraft ? draftRef.current.legacyId : "",
  };
}
