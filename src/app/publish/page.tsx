"use client";

/** 笔记发布与编辑。图片由现有多图状态机维护，草稿分别保存到本机和服务器。 */
import { editorPictures } from "@/lib/api/privatePictures";
import { zodResolver } from "@hookform/resolvers/zod";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { blankRights, declaration, Declaration } from "@/features/copyright/Declaration";
import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { useForm } from "react-hook-form";
import ChipRow from "@/components/ui/Chips";
import Button from "@/components/ui/Button";
import CoverFocusPicker from "@/components/ui/CoverFocusPicker";
import NoteBody from "@/components/post/NoteBody";
import Sheet from "@/components/ui/Sheet";
import PostGallery from "@/features/feed/PostGallery";
import { noteArtCovers, noteArtNames, selectableCovers } from "@/lib/noteCovers";
import TopBar from "@/components/ui/TopBar";
import { useToast } from "@/components/ui/Toast";
import MultiPhotoPicker from "@/features/cabinet/MultiPhotoPicker";
import { usePhotoEditState } from "@/features/cabinet/usePhotoEditState";
import {
  clearPostDraft,
  currentOwnerId,
  dropServerDraft,
  getCurrentUser,
  getPostById,
  isDraftOnServer,
  postDraftOwnerId,
  publishPost,
  readPostDraft,
  saveDraftPost,
  savePost,
  writePostDraft,
} from "@/lib/api";
import { featureFlags, forumEnabled, forumBoards, postCategories, storageKeys, uploadConfig } from "@/lib/config";
import dynamic from "next/dynamic";
import { IconChevronRight } from "@/components/ui/Icons";
import { useKitRecords } from "@/features/modparts/KitSelector";
import { useTagNames } from "@/features/cabinet/CollectionTagLinks";
import entry from "@/features/cabinet/entry.module.css";
import { productTags } from "@/lib/collectionTags";
import { readSelection, selectionKeys } from "@/lib/siteTags";
import { PUBLISH_DEFAULT, publishFormSchema, type PublishFormValues } from "@/lib/formSchemas";
import type { CoverStyle, Post, PostDraftSnapshot } from "@/lib/types";
import { timeAgo, uid } from "@/lib/utils";
import { shouldSubmitOnEnter } from "@/lib/keyboard";

const TagPicker = dynamic(() => import("@/features/cabinet/CollectionTagPicker"), { loading: () => <p>加载中…</p> });

/** 旧草稿使用 0–5，保留原索引；未主动选图的文字帖不自动添加插画。 */
const LEGACY_COVERS: CoverStyle[] = [
  { gradient: ["#ff2442", "#ff8fa3"], emoji: "📸" },
  { gradient: ["#2e65cf", "#7aa5f0"], emoji: "🤖" },
  { gradient: ["#b45309", "#e8a04c"], emoji: "🛠️" },
  { gradient: ["#257a55", "#6fc79a"], emoji: "🎨" },
  { gradient: ["#6b46c1", "#b794f4"], emoji: "✨" },
  { gradient: ["#3f3f46", "#a1a1aa"], emoji: "⚙️" },
];

const COVER_PRESETS = [...LEGACY_COVERS, ...noteArtCovers];

/** 发布目标：发现（广场精选流）或论坛各板块 */
const DEST_ITEMS = [
  { key: "发现", label: "发现（广场）" },
  ...forumBoards.map((b) => ({ key: b, label: b })),
];

/* 自动草稿两档防抖（批次14）：本机快照要快到能接住崩溃/杀进程，服务器草稿要稳到
   不把作者每敲一个字变成一次 PATCH（也免得敏感词钩子被反复触发） */
const DRAFT_LOCAL_MS = 1500;
const DRAFT_SERVER_MS = 20000;

/** 可编辑字段拼成内容指纹：与上次落盘一致就不必再写服务器 */
function draftSig(v: {
  title: string;
  content: string;
  dest: string;
  category: string;
  kitId?: string;
  siteTags?: string[];
  coverIdx: number;
}): string {
  return JSON.stringify([v.title, v.content, v.dest, v.category, v.coverIdx, v.kitId || "", v.siteTags ?? []]);
}

/** 从正文提取 #话题 作为标签（最多 5 个，去重） */
function extractTags(text: string): string[] {
  const tags = [...text.matchAll(/#([^#\s]+)/g)].map((m) => m[1]);
  return [...new Set(tags)].slice(0, 5);
}

/** 分类 chip → 写库标签：**只落白名单里的第一个（规范值）**。
 *  别名（如「机甲娘」归「机娘」）是读取端的宽容，不是写入端的形态——写入统一规范值，
 *  将来改别名表不用回改历史数据。 */
function categoryTag(category: string): string[] {
  /* 「其他」是读取端的兜底分类（config 里 tags 为空），写入端不给它落标签 */
  const hit = postCategories.find((c) => c.key === category && c.tags.length > 0);
  const first: string | undefined = hit?.tags[0];
  return first ? [first] : [];
}

/** 已有标签 → 分类 chip 初值（编辑预填）：命中任一类别名即算该类，多类命中取白名单靠前者 */
function categoryOfTags(tags?: string[]): string {
  const list = tags ?? [];
  return postCategories.find((c) => c.tags.some((t) => list.includes(t)))?.key ?? "";
}

/** 分类标签并入正文 #话题：分类排在前。
 *  **上限随分类放宽一格（5 → 6）**：extractTags 的 5 个上限是给作者的话题预算，
 *  分类是系统加的规范值，不该占作者的额度——否则正文打满 5 个话题时，第 5 个会被
 *  静默挤掉（作者看不出少了什么）。去重后总数自然收敛：作者自己打了 #机甲 又选了
 *  「机甲」分类时仍是一个。 */
function mergeCategoryTags(category: string, content: string): string[] {
  const cat = categoryTag(category);
  return [...new Set([...cat, ...extractTags(content)])].slice(0, 5 + (cat.length ? 1 : 0));
}

/** Post → 表单初值（编辑预填）：广场帖映射回"发现"，插画按标识匹配，旧封面按渐变起色匹配。
 *  批次14 多图：图片不进 RHF 表单——`photos.init(post.photos, covers[0].url)` 在编辑
 *  加载效果里喂状态机（AddItemSheet 批次13④ 同款），customCoverDataUrl 键已退役。 */
function postToForm(p: Post): PublishFormValues {
  const coverIdx = COVER_PRESETS.findIndex(
    (c) => p.covers?.[0]?.noteArt ? c.noteArt === p.covers[0].noteArt : c.gradient[0] === p.covers?.[0]?.gradient?.[0]
  );
  return {
    kitId: p.kitId,
    siteTags: p.siteTags,
    title: p.title,
    content: p.excerpt ?? "",
    dest: p.board === "广场" || (!forumEnabled && p.status === "draft") ? "发现" : p.board,
    coverIdx: coverIdx >= 0 ? coverIdx : 0,
  };
}

function PublishForm() {
  const router = useRouter();
  const toast = useToast();
  const searchParams = useSearchParams();
  /* 批次3 编辑态：?edit=<id> 非空即编辑模式（PostManage 入口跳转而来） */
  const editId = searchParams.get("edit");
  const requestedKit = searchParams.get("kit") ?? "";
  const isEdit = Boolean(editId);
  const postsReturn = searchParams.get("from") === "my-posts" ? "/me/posts" : null;
  const [original, setOriginal] = useState<Post | null>(null);
  const [loadError, setLoadError] = useState("");
  const {
    register,
    handleSubmit,
    watch,
    setValue,
    setFocus,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<PublishFormValues>({
    resolver: zodResolver(publishFormSchema),
    defaultValues: !editId && /^[a-zA-Z0-9_-]{1,64}$/.test(requestedKit)
      ? { ...PUBLISH_DEFAULT, kitId: requestedKit } : PUBLISH_DEFAULT,
    reValidateMode: "onChange", // 报错后边改边消错
  });
  const busyRef = useRef(false);
  const newPostIdRef = useRef("");
  const topicInput = useRef<HTMLInputElement>(null);
  const [topic, setTopic] = useState("");
  const [topicError, setTopicError] = useState("");
  const [submitError, setSubmitError] = useState("");
  const [pendingPhotos, setPendingPhotos] = useState<{
    retry: () => Promise<boolean>;
    successHref: string;
    savedHref: string;
    published: boolean;
    pending: boolean;
  } | null>(null);
  const [uploadStage, setUploadStage] = useState("");
  const [retryingPhotos, setRetryingPhotos] = useState(false);
  /* 批次14 多图（旧批次5⑤ 单图 photoFile/clearPhoto 三态整体退役）：状态机与展柜
     藏品共用 usePhotoEditState——keep/remove/add 三集合 + 封面选中键的一致性规则
     （删封面自动回落首图、离线 local 项不可删不可选封面、终态索引换算）只在 hook
     一处，两处消费方各写一遍必漂移。mime/5MB/9 张上限也在 hook 内拦（服务端
     FileField 白名单守底），报错经 onError 走 toast。 */
  const photos = usePhotoEditState({ onError: (m) => toast.show(m, "error") });
  const selectedCoverKey = photos.effectiveCoverKey();
  const coverEntry = photos.entries.find((entry) => entry.key === selectedCoverKey);
  const [focusByPhoto, setFocusByPhoto] = useState<Record<string, [number, number]>>({});
  const focus = coverEntry ? focusByPhoto[coverEntry.key] : undefined;

  /* 分类标签（config.postCategories；"" = 不分类）。刻意做成组件 state 而不是
     react-hook-form 字段：它最终落成 tags 数组的一项，不是独立入参，进 form 就要
     动 formSchemas/zod（红线：formSchemas 禁 z.preprocess），收益为零。 */
  const [category, setCategory] = useState<string>("");

  const kitId = watch("kitId") ?? "";
  const [selectedKit] = useKitRecords([kitId]);
  const siteTags = watch("siteTags");
  const selection = readSelection(siteTags);
  const names = useTagNames("", selection.modPartIds, selection.marketPartIds);
  const tagLabels = [selection.brand, selection.productLine.split(" · ")[1],
    kitId && (selectedKit?.id === kitId ? selectedKit.name : "已选型号"),
    ...[...selection.modPartIds, ...selection.marketPartIds].map(id => names[id] || "已选改件")].filter(Boolean);
  useEffect(() => {
    if (siteTags === undefined && selectedKit && selectedKit.id === kitId) {
      setValue("siteTags", selectionKeys({ ...productTags(selectedKit), modPartIds: [], marketPartIds: [] }));
    }
  }, [siteTags, selectedKit, kitId, setValue]);
  const [rights,setRights]=useState(blankRights);
  const dest = watch("dest");
  const coverIdx = watch("coverIdx");
  const art = noteArtCovers[coverIdx - LEGACY_COVERS.length];
  const artIndex = selectableCovers.indexOf(art);
  const title = watch("title");
  const content = watch("content");

  const topics = extractTags(content);
  const [panel, setPanel] = useState<"preview" | "discard" | "tags" | null>(null);
  const closePanel = () => setPanel(null);

  function addTopic() {
    const name = topic.trim().replace(/^[#＃]+/, "");
    if (!/^[^#＃\s]{1,30}$/u.test(name)) {
      setTopicError("话题限 1–30 字，不能含空格或 #");
      return;
    }
    if (topics.includes(name)) {
      setTopic("");
      setTopicError("");
      return;
    }
    const next = [content.trimEnd(), "#" + name].filter(Boolean).join("\n");
    if (topics.length >= 5 || next.length > 1000) {
      setTopicError(topics.length >= 5 ? "最多 5 个话题" : "添加后将超出 1000 字，请缩短正文");
      return;
    }
    setValue("content", next, { shouldDirty: true, shouldValidate: true });
    setTopic("");
    setTopicError("");
  }


  /* ---------- 批次14 自动草稿（本机快照 + 服务器草稿行双写） ----------
     draftRef：本次撰写的稳定 id + 「服务器是否确有这行」+ 上次落盘指纹；
     valuesRef：让防抖回调和 pagehide 都读到最新值（不在闭包里吃旧 state）；
     draftBlockedRef：提交期间挡住写——否则发布成功后那个 20s 定时器会把刚删掉的
     影子草稿再写回来，留下一条内容相同的幽灵草稿。 */
  const ownerId = postDraftOwnerId();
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
  const authorRef = useRef<{ id: string; name: string; handle: string; avatar: CoverStyle } | null>(null);
  const serverEligibleRef = useRef(true);
  const draftBlockedRef = useRef(false);
  const draftWriteRef = useRef<Promise<void> | null>(null);
  const timersRef = useRef<{
    local: ReturnType<typeof setTimeout> | null;
    server: ReturnType<typeof setTimeout> | null;
  }>({ local: null, server: null });

  /** 当前填写内容 → 本机快照。标题与正文都空 = 没有可恢复的东西，返回 null 不写空壳 */
  const buildSnapshot = useCallback((): PostDraftSnapshot | null => {
    if (draftBlockedRef.current || pendingSnapRef.current) return null;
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
  }, []);

  /** 快照 → 草稿行载荷。featured 恒 false：草稿不该进广场精选，发布时才由表单定 */
  const buildDraftPost = useCallback(
    (snap: PostDraftSnapshot): Post => {
      const now = new Date().toISOString();
      const me = authorRef.current;
      return {
        id: snap.legacyId,
        kitId: snap.kitId,
        siteTags: snap.siteTags,
        board: snap.dest === "发现" ? "广场" : snap.dest,
        kind: "gallery",
        title: snap.title.trim(),
        authorId: me?.id ?? ownerId,
        authorName: me?.name || me?.handle || "朱雀流",
        authorAvatar: me?.avatar ?? COVER_PRESETS[1],
        time: now,
        lastReplyTime: now,
        likes: 0,
        views: 0,
        excerpt: snap.content.trim() || undefined,
        covers: [COVER_PRESETS[snap.coverIdx] ?? COVER_PRESETS[0]],
        tags: mergeCategoryTags(snap.category, snap.content),
        comments: [],
        featured: false,
      };
    },
    [ownerId]
  );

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
      const result = await saveDraftPost(buildDraftPost(snap)).catch(() => ({ ok: false }));
      if (draftRef.current.legacyId !== snap.legacyId) return;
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
  }, [buildDraftPost, buildSnapshot, ownerId]);

  /** 快照回填表单（图片状态机不吃快照——图片本来就不进草稿） */
  const applyDraftSnapshot = useCallback(
    (snap: PostDraftSnapshot) => {
      reset({ kitId: snap.kitId, siteTags: snap.siteTags, title: snap.title, content: snap.content, dest: forumEnabled ? snap.dest : "发现", coverIdx: snap.coverIdx });
      setCategory(snap.category);
    },
    [reset]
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
      if (!cancelled && me) authorRef.current = { id: me.id, name: me.name, handle: me.handle, avatar: me.avatar };
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  /* 新建态挂载：本机有快照就自动回填。快照声称服务器已有草稿行时先探一次——
     探到就整页切到 ?edit=<id>（内容从行里读，也不会另建一条重复行），
     探不到（那次写入其实没成）就照本机快照继续填 */
  useEffect(() => {
    if (editId || !featureFlags.postDraftAutosave) return;
    const snap = readPostDraft(postDraftOwnerId());
    if (!snap) return;
    draftRef.current = { legacyId: snap.legacyId, serverDraft: snap.serverDraft, pushedSig: "" };
    const restoredText = `已恢复草稿${snap.savedAt ? `（${timeAgo(snap.savedAt)}）` : ""} · 仅恢复文字`;
    if (!snap.serverDraft) {
      applyDraftSnapshot(snap);
      setDraftNotice({ text: restoredText, pending: false });
      return;
    }
    let cancelled = false;
    void (async () => {
      const live = await isDraftOnServer(snap.legacyId);
      if (cancelled) return;
      if (live) {
        router.replace("/publish?edit=" + encodeURIComponent(snap.legacyId) + (postsReturn ? "&from=my-posts" : ""));
        return;
      }
      draftRef.current.serverDraft = false;
      writePostDraft(postDraftOwnerId(), { ...snap, serverDraft: false });
      applyDraftSnapshot(snap);
      setDraftNotice({ text: restoredText, pending: false });
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editId]);

  /** 「使用本机版本继续」（编辑态发现本机快照比服务器新时不静默覆盖线上内容） */
  const onUseLocalDraft = () => {
    const snap = pendingSnapRef.current;
    if (!snap) return;
    applyDraftSnapshot(snap);
    pendingSnapRef.current = null;
    setDraftNotice({ text: "已恢复本机文字", pending: false });
  };

  /** 丢弃草稿：清本机快照 + 删服务器影子行，并换一个新 id（否则接着打字会把
   *  刚删的那条又 upsert 回来）。表单里已经填的东西不动——丢的是"草稿"这份存档 */
  const onDiscardDraft = () => {
    const shadow = draftRef.current.serverDraft ? draftRef.current.legacyId : "";
    closePanel();
    clearPostDraft(ownerId);
    if (shadow) void dropServerDraft(shadow);
    draftRef.current = { legacyId: uid("draft"), serverDraft: false, pushedSig: "" };
    pendingSnapRef.current = null;
    setDraftNotice(null);
    setDraftState("");
  };

  const onDiscardPendingSnapshot = () => {
    if (JSON.stringify(readPostDraft(ownerId)) !== JSON.stringify(pendingSnapRef.current)) {
      toast.show("本机草稿已变化，请重新打开编辑页。", "error");
      return;
    }
    clearPostDraft(ownerId);
    pendingSnapRef.current = null;
    setDraftNotice(null);
    setDraftState("");
  };

  /* 编辑模式：取帖 → 归属校验 → 预填（getPostById 内部 remoteBoot 已确保会话就绪） */
  useEffect(() => {
    if (!editId) return;
    const pictures = new AbortController();
    setLoadError("");
    let cancelled = false;
    (async () => {
      const found = await getPostById(editId).catch(() => undefined);
      if (cancelled) return;
      if (!found) {
        setLoadError("帖子不存在或已被删除");
        return;
      }
      if (found.authorId !== currentOwnerId()) {
        setLoadError("只能编辑自己发布的帖子");
        return;
      }
      const previews = found.status && found.status !== "published" && found.photos
        ? await editorPictures(found.photos, pictures.signal) : found.photos;
      if (cancelled) return;
      setOriginal(found);
      reset(postToForm(found));
      /* 批次14：图片喂状态机（AddItemSheet 同款）——existing 项吃 640x0 thumb url；
         本地副本/mock 帖无 photos 但有 covers[0].url → 造一条 local 只读展示项
         （不可删不可设封面，提交时不进 keep/remove，服务端本无此图可保可删） */
      photos.init(previews, found.covers?.[0]?.noteArt ? undefined : found.covers?.[0]?.url, found.covers?.[0]?.photo);
      const existingCover = found.covers[0];
      const coverKey = existingCover?.photo ?? found.photos?.[0]?.filename;
      setFocusByPhoto(coverKey && existingCover?.focus ? { [coverKey]: existingCover.focus } : {});
      // 分类 chip 从已有标签反推（含别名命中），否则编辑一次就把分类丢了
      setCategory(categoryOfTags(found.tags));
      /* 自动草稿接线：这条行本身就是撰写目标（legacyId 沿用，绝不另起一条），
         只有 status=draft 才允许自动写服务器（已发布/待审/回收站的行不能让半截
         内容被自动贴上去——saveDraftPost 里还有同一道门，两处语义一致）。
         pushedSig 用行里的现值起底，刚打开就触发一次"内容没变的写"没有意义。 */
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
      const snap = readPostDraft(postDraftOwnerId());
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
    })();
    return () => {
      cancelled = true;
      pictures.abort();
    };
    // 仅在编辑目标变化时执行
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editId, reset]);

  const onPublish = handleSubmit(async (data) => {
    if (busyRef.current || pendingPhotos || pendingSnapRef.current || (isEdit && original?.id !== editId)) return;
    const rightsPayload=data.dest==="发现"?declaration(rights):undefined;
    if(data.dest==="发现"&&!rightsPayload){setSubmitError("请选择创作来源、填写许可依据并确认授权。");return;}
    setSubmitError("");
    /* 人机闸门已于 2026-10-24 摘掉（只留注册一处）：发帖前置=必须登录 + 拉黑/封禁由
       pb_hooks moderation 在服务端拦，风险面不在这里 */
    busyRef.current = true;
    /* 提交期间停自动草稿并作废待发的定时器：否则发布成功后那发 20s 延迟写会把
       刚删掉的影子草稿再 upsert 回来（幽灵草稿），或把半提交状态写进草稿行 */
    draftBlockedRef.current = true;
    const pendingTimers = timersRef.current;
    if (pendingTimers.local) clearTimeout(pendingTimers.local);
    if (pendingTimers.server) clearTimeout(pendingTimers.server);
    /* 自动草稿（draft 且无退回原因）点「发布」= 另建一行 published + 删掉这条影子草稿。
       不把草稿行原地改成 published：moderation R6 只放行 draft→pending（防自恢复/
       跳过复审），服务端策略不为便利让路。被管理员退回的稿件（有 modNote）不在此列——
       它必须走「保存 → 草稿箱重新发布 → 待审」那条复审通道。 */
    const autoDraft = isEdit && original?.status === "draft" && !original?.modNote;
    let draftDone = false; // 提交真的落地了才永久停自动草稿；失败要让下一轮输入继续受保护
    try {
      await draftWriteRef.current;
      /* ---- 批次3 编辑分支：保留 id/作者/时间/计数等，只改表单可编辑字段 ---- */
      const preset = { ...((coverEntry ? LEGACY_COVERS : COVER_PRESETS)[data.coverIdx] ?? COVER_PRESETS[0]), focus };
      if (isEdit && !autoDraft) {
        if (!original) return; // 未加载完成（按钮已禁用，此为兜底）
        /* 批次14 多图：编辑意图与封面索引直接取自状态机（keep/remove/add +
           [keep…, add…] 终态索引）。edit=null = 没动图 → applyPhotoEdit 不发文件键
           （P-I3.a），只在既有图集里换封面时选中键随 body 写入 covers[0].photo */
        const edit = photos.buildEdit();
        const coverIndex = photos.coverIndexOf();
        /* 选中键前端已知的情形（existing 项）直接写进 covers[0].photo；new 项与
           「重传会改名 kept 文件」两种情况交 savePost 按 coverIndex 在服务端响应上折算 */
        const selEntry = photos.entries.find((e) => e.key === photos.effectiveCoverKey()) ?? null;
        const coverPhoto =
          coverIndex != null && selEntry?.kind === "existing" ? selEntry.filename : undefined;
        const updated: Post = {
          ...original,
          kitId: data.kitId,
          siteTags: data.siteTags,
          board: data.dest === "发现" ? "广场" : data.dest,
          title: data.title, // zod 契约已 trim
          excerpt: data.content.trim() || undefined,
          covers: [coverPhoto ? { ...preset, photo: coverPhoto } : preset],
          tags: mergeCategoryTags(category, data.content),
          featured: data.dest === "发现",
        };
        // 远程 upsert；非本人/弱网抛错 → catch 提示可重试
        const res = await savePost(updated, edit, coverIndex, { rightsPayload, requireExisting: Boolean(postsReturn), progress: setUploadStage });
        clearPostDraft(ownerId);
        draftDone = true;
        const savedHref = postsReturn ?? (original.status === "draft" ? "/me/drafts" : "/posts/" + encodeURIComponent(updated.id));
        if (res.retryPhotos) {
          setPendingPhotos({ retry: res.retryPhotos, successHref: savedHref, savedHref, published: false, pending: Boolean(res.pending) });
          return;
        }
        toast.show(res.pending ? "提交成功，审核通过后自动公开" : "笔记已保存", "success");
        finishTo(savedHref);
        return;
      }
      /* ---- 新建分支：取当前用户信息作为作者（失败时用兜底身份，不阻断发布演示） ---- */
      const me = await getCurrentUser().catch(() => null);
      const now = new Date().toISOString();
      if (!newPostIdRef.current) newPostIdRef.current = uid("local");
      const post: Post = {
        kitId: data.kitId,
        siteTags: data.siteTags,
        id: newPostIdRef.current,
        board: data.dest === "发现" ? "广场" : data.dest,
        kind: "gallery",
        title: data.title, // zod 契约已 trim
        authorId: me?.id ?? currentOwnerId(),
        authorName: me?.name || me?.handle || "朱雀流",
        authorAvatar: me?.avatar ?? COVER_PRESETS[1],
        time: now,
        lastReplyTime: now,
        likes: 0,
        views: 0,
        excerpt: data.content.trim() || undefined,
        covers: [preset],
        tags: mergeCategoryTags(category, data.content),
        comments: [],
        featured: data.dest === "发现",
      };
      const files = photos.entries.flatMap((entry) => entry.kind === "new" && entry.file ? [entry.file] : []);
      const res = await publishPost(post, files, photos.coverIndexOf() ?? 0, setUploadStage, rightsPayload);
      /* 帖子已经落定（远程或本机暂存都算内容保住），清本机快照并收拾影子草稿：
         - 自动草稿的「发布」→ 删掉正在编辑的那条 draft 行；
         - 新建态曾自动建过草稿行 → 删掉它（先发布后删：反过来一旦发布被敏感词
           拦下，就把用户唯一的稿子丢了）。删除失败静默——最坏是草稿箱多留一条
           内容相同的「未提交」，作者能自己删。 */
      const shadowId = autoDraft
        ? original?.id ?? ""
        : draftRef.current.serverDraft
          ? draftRef.current.legacyId
          : "";
      clearPostDraft(ownerId);
      draftDone = true;
      if (shadowId) {
        if (postsReturn) await dropServerDraft(shadowId);
        else void dropServerDraft(shadowId);
      }
      if (res.retryPhotos) {
        setPendingPhotos({
          retry: res.retryPhotos, successHref: postsReturn ?? "/", savedHref: "/posts/" + encodeURIComponent(post.id), published: !res.pending, pending: Boolean(res.pending),
        });
        return;
      }
      if (res.mode === "remote") toast.show(res.pending ? "提交成功，审核通过后自动公开" : "笔记已发布", "success");
      else toast.show("文字已暂存本机，仅在本设备可见", "info");
      finishTo(postsReturn ?? "/");
    } catch (err) {
      // 发布被拒（敏感词/规则）或编辑保存失败：保留填写内容，toast 服务端原因（规范 §04.2 错误态约束）
      setSubmitError(err instanceof Error ? err.message : "保存失败，请重试");
    } finally {
      busyRef.current = false;
      setUploadStage("");
      // 没落地就恢复自动草稿：用户接着改的东西仍然需要那层兜底
      if (!draftDone) {
        draftBlockedRef.current = false;
        flushLocalDraft();
      }
    }
  });

  function finishTo(href: string) {
    if (href !== postsReturn) {
      router.push(href);
      return;
    }
    // 列表入口已在当前标签留下位置快照，返回该历史条目可避免同一路由重复入栈。
    let enteredFromList = false;
    try {
      enteredFromList = window.history.length > 1
        && sessionStorage.getItem(storageKeys.myPostsPositionPrefix + ownerId) !== null;
    } catch { /* 存储不可用时直接进入列表 */ }
    if (enteredFromList) router.back();
    else router.replace(href);
  }

  async function retryPhotos() {
    if (!pendingPhotos || busyRef.current) return;
    busyRef.current = true;
    setRetryingPhotos(true);
    setSubmitError("");
    try {
      if (!(await pendingPhotos.retry())) {
        setSubmitError("图片仍未保存，请检查网络后重试。");
        return;
      }
      toast.show(pendingPhotos.pending ? "提交成功，审核通过后自动公开" : "图片已保存", "success");
      finishTo(pendingPhotos.successHref);
    } finally {
      busyRef.current = false;
      setUploadStage("");
      setRetryingPhotos(false);
    }
  }

  const editLoading = isEdit && original?.id !== editId;
  /* 自动草稿在编辑态里的语义就是"接着写、直接发"：按钮与标题必须说「发布」，
     否则用户点完「保存」以为发出去了，实际还躺在草稿箱 */
  const autoDraftEditing = isEdit && original?.status === "draft" && !original?.modNote;

  return (
    <>
      <TopBar
        title={autoDraftEditing ? "继续草稿" : isEdit ? "编辑笔记" : "发布笔记"}
        showBack
        onBeforeBack={flushLocalDraft}
        backHref={postsReturn ?? (editId ? original?.status === "draft" ? "/me/drafts" : "/posts/" + encodeURIComponent(editId) : "/")}
      >
        {featureFlags.postDraftAutosave && !editLoading && !pendingPhotos ? (
          <Button
            type="button" variant="soft" className="lm-publish__save-draft"
            disabled={isSubmitting || savingDraft || draftNotice?.pending || (!title.trim() && !content.trim())}
            onClick={() => {
              flushLocalDraft();
              void pushServerDraft();
            }}
          >
            {savingDraft ? "保存中" : "存草稿"}
          </Button>
        ) : null}
      </TopBar>

      <Sheet open={panel === "tags"} title="站内标签" className={entry.sheet} onClose={closePanel}>
        {panel === "tags" && <TagPicker initial={{ ...selection, kitId, name: "" }} allowParts={featureFlags.modPartsIndex}
          cancel={closePanel} onSave={next => {
            setValue("kitId", next.kitId, { shouldDirty: true });
            setValue("siteTags", selectionKeys(next), { shouldDirty: true, shouldValidate: true });
            closePanel();
          }} />}
      </Sheet>
      <Sheet open={panel === "preview"} title="笔记预览" onClose={closePanel}>
        {panel === "preview" && (
          <article className="lm-publish__preview">
            {title.trim() && <h2 className="lm-note-view__title">{title.trim()}</h2>}
            {!coverEntry && art && <PostGallery preview covers={[art]} />}
            {coverEntry && (
              <PostGallery
                preview
                covers={[{ ...COVER_PRESETS[coverIdx], photo: coverEntry.key, url: coverEntry.src }]}
                photos={photos.entries.map(({ key, src }) => ({ filename: key, url: src, urlLg: src, urlFull: src }))}
              />
            )}
            <NoteBody text={content.trim()} tags={mergeCategoryTags(category, content)} preview />
            {!!tagLabels.length && <p className="lm-publish__notice">#{tagLabels.join("　#")}</p>}
            <Button type="button" block variant="soft" onClick={closePanel}>继续编辑</Button>
          </article>
        )}
      </Sheet>
      <Sheet open={panel === "discard"} title="丢弃草稿？" onClose={closePanel}>
        <p>将删除本机和已同步的草稿，保留当前编辑内容。</p>
        <div className="lm-publish__draft-actions">
          <Button type="button" variant="secondary" onClick={closePanel}>取消</Button>
          <Button type="button" variant="danger" onClick={onDiscardDraft}>确认丢弃</Button>
        </div>
      </Sheet>

      {editLoading ? (
        <div className="lm-page lm-publish__loading">
          <p className="lm-meta" role={loadError ? "alert" : "status"}>{loadError || "正在加载笔记…"}</p>
        </div>
      ) : (
        <form className="lm-publish" noValidate aria-label="笔记表单" onSubmit={event => {
          // 在表单进入提交态之前处理话题，禁用的 fieldset 内无法恢复键盘焦点。
          if (topic.trim()) {
            event.preventDefault();
            setTopicError("请添加或清空话题");
            topicInput.current?.focus();
            return;
          }
          void onPublish(event);
        }}>
          <fieldset className="lm-page lm-publish__fields" disabled={Boolean(pendingPhotos) || isSubmitting}>
            <legend className="lm-publish__sr">笔记内容</legend>
            {isEdit && original?.status === "draft" && original.modNote ? (
              <p className="lm-publish__notice">已退回 · {original.modNote}。请保存后到草稿箱重新发布。</p>
            ) : null}
            {draftNotice ? (
              <div className="lm-publish__notice">
                <p>{draftNotice.text}</p>
                <div className="lm-publish__draft-actions">
                  {draftNotice.pending ? (
                    <>
                      <Button type="button" size="sm" variant="soft" onClick={onUseLocalDraft}>使用本机版本</Button>
                      <Button type="button" size="sm" variant="soft" onClick={onDiscardPendingSnapshot}>丢弃本机修改</Button>
                    </>
                  ) : <Button type="button" size="sm" variant="soft" onClick={() => setPanel("discard")}>丢弃草稿</Button>}
                </div>
              </div>
            ) : null}

            <div className="lm-publish__editor">
              <div className="lm-publish__photos">
                <MultiPhotoPicker
                  entries={photos.entries}
                  coverKey={selectedCoverKey}
                  presets={selectableCovers}
                  presetLabels={noteArtNames}
                  presetIndex={artIndex}
                  maxFiles={uploadConfig.maxPhotos}
                  label={photos.entries.length ? `已选 ${photos.entries.length}/${uploadConfig.maxPhotos} 张${photos.entries.length > 1 ? " · 点图设封面" : ""}` : "图片和封面"}
                  compact
                  busy={isSubmitting || Boolean(pendingPhotos)}
                  onAddFiles={photos.addFiles}
                  onRemove={photos.removeEntry}
                  onPickCover={photos.pickCover}
                  onSelectPreset={(index) => setValue("coverIdx", index === artIndex ? 0 : COVER_PRESETS.indexOf(selectableCovers[index]), { shouldDirty: true })}
                />
                {coverEntry ? (
                  <details className="lm-publish__detail">
                    <summary>调整封面取景</summary>
                    <CoverFocusPicker
                      key={coverEntry.key}
                      src={coverEntry.src}
                      focus={focus}
                      onChange={(next) => setFocusByPhoto((prev) => ({ ...prev, [coverEntry.key]: next }))}
                    />
                  </details>
                ) : null}
              </div>

              <div className="lm-publish__field">
                <div className="lm-publish__caption">
                  <label className="lm-field__label" htmlFor="publish-title">标题（必填）</label>
                  <span aria-hidden="true">{title.length}/40</span>
                </div>
                <input
                  id="publish-title"
                  className={errors.title ? "lm-input lm-input--error" : "lm-input"}
                  maxLength={40}
                  required
                  placeholder="输入标题"
                  enterKeyHint="next"
                  onKeyDown={event => {
                    if (!shouldSubmitOnEnter(event)) return;
                    event.preventDefault();
                    setFocus("content");
                  }}
                  aria-invalid={Boolean(errors.title)}
                  aria-describedby={errors.title ? "publish-title-error" : undefined}
                  {...register("title")}
                />
                {errors.title ? <span id="publish-title-error" className="lm-field__error">{errors.title.message}</span> : null}
              </div>

              <div className="lm-publish__field">
                <div className="lm-publish__caption">
                  <label className="lm-field__label" htmlFor="publish-content">正文</label>
                  <span aria-hidden="true">{content.length}/1000</span>
                </div>
                <textarea
                  id="publish-content"
                  className={errors.content ? "lm-textarea lm-input--error" : "lm-textarea"}
                  maxLength={1000}
                  rows={4}
                  placeholder="写下制作心得…"
                  aria-invalid={Boolean(errors.content)}
                  aria-describedby={errors.content ? "publish-content-error" : undefined}
                  {...register("content")}
                />
                {errors.content ? <span id="publish-content-error" className="lm-field__error">{errors.content.message}</span> : null}
              </div>

              <div className="lm-publish__field">
                <div className="lm-publish__caption">
                  <label className="lm-field__label" htmlFor="publish-topic">话题</label>
                  <span>{topics.length}/5</span>
                </div>
                {topics.length ? (
                  <ul className="lm-publish__topics" aria-label="已添加的话题">
                    {topics.map((tag) => <li key={tag}>#{tag}</li>)}
                  </ul>
                ) : null}
                <div className="lm-publish__topic-entry">
                  <input
                    ref={topicInput}
                    enterKeyHint="done"
                    id="publish-topic"
                    className="lm-input"
                    placeholder="# 话题名"
                    value={topic}
                    maxLength={32}
                    aria-invalid={Boolean(topicError)}
                    aria-describedby={topicError ? "publish-topic-help" : undefined}
                    onChange={(event) => {
                      setTopic(event.target.value);
                      setTopicError("");
                    }}
                    onKeyDown={(event) => {
                      if (!shouldSubmitOnEnter(event)) return;
                      event.preventDefault();
                      addTopic();
                    }}
                  />
                  <Button type="button" variant="secondary" aria-label="添加话题" disabled={!topic.trim()} onClick={addTopic}>添加</Button>
                </div>
                {topicError && <span id="publish-topic-help" role="alert" className="lm-field__error">{topicError}</span>}
              </div>

            </div>
            <div className="lm-publish__settings">
              <div className="lm-kit-trigger">
                <button type="button" className="lm-kit-open" aria-haspopup="dialog" onClick={() => setPanel("tags")}>
                  <strong>站内标签</strong>
                  <span className="lm-ellipsis-1">{tagLabels.length ? tagLabels.join(" · ") : "品牌、产品线、型号、改件"}</span>
                  <IconChevronRight size={16} />
                </button>
              </div>
              <section className="lm-publish__field" aria-label="发布分类">
                <span className="lm-field__label">发布分类</span>
                {forumEnabled ? (
                  <ChipRow items={DEST_ITEMS} activeKey={dest} onChange={(key) => setValue("dest", key)} ariaLabel="发布到" />
                ) : <span className="lm-meta">{dest === "发现" ? "发布到发现" : "保留原发布位置"}</span>}
                <ChipRow
                  items={[
                    { key: "", label: "不分类" },
                    ...postCategories.filter((entry) => entry.tags.length > 0).map((entry) => ({ key: entry.key, label: entry.label })),
                  ]}
                  activeKey={category}
                  onChange={setCategory}
                  ariaLabel="笔记分类"
                />
              </section>

            </div>
            {dest==="发现"&&<Declaration value={rights} onChange={setRights}/>}
            <p className="lm-publish__policy">请隐去个人信息。公开图文可能经阿里云 AI 和人工审核。<Link href="/about">隐私政策</Link></p>
            {!isEdit ? <Link href="/publish/mod-part" className="lm-publish__part-link">上传改件作品</Link> : null}
          </fieldset>

          <div className="lm-publish__bar">
            <div className="lm-publish__bar-inner">
              {uploadStage ? (
                <p className="lm-meta" role="status">{uploadStage}</p>
              ) : pendingPhotos ? (
                <p className="lm-meta" role="status">
                  {pendingPhotos.published ? "文字已发布" : "文字已保存"}，图片尚未完整保存。
                  <Link href={pendingPhotos.savedHref}>查看已保存内容</Link>
                </p>
              ) : <p className="lm-meta" role="status">
                {draftNotice?.pending ? "请选择草稿版本" : savingDraft ? "正在保存文字…" :
                  [draftState, photos.entries.some(item => item.kind === "new") && "新图片不存入草稿"].filter(Boolean).join(" · ")}
              </p>}
              {submitError ? <p className="lm-field__error" role="alert">{submitError}</p> : null}
              {pendingPhotos ? (
                <Button type="button" block loading={retryingPhotos} onClick={() => void retryPhotos()}>
                  重试保存图片
                </Button>
              ) : (
                <div className="lm-publish__actions">
                  <Button type="button" variant="secondary"
                    disabled={isSubmitting || draftNotice?.pending || (!title.trim() && !content.trim() && !coverEntry && !art)}
                    onClick={() => setPanel("preview")}>预览</Button>
                  <Button type="submit" block loading={isSubmitting} disabled={draftNotice?.pending}>
                    {isEdit && !autoDraftEditing ? "保存笔记" : "发布笔记"}
                  </Button>
                </div>
              )}
            </div>
          </div>
        </form>
      )}
    </>
  );
}

/* useSearchParams 须包 Suspense 边界（静态预渲染时 CSR bailout 约束） */
export default function PublishPage() {
  return (
    <Suspense fallback={null}>
      <PublishForm />
    </Suspense>
  );
}
