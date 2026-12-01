"use client";

/**
 * 发布笔记（路由 /publish，小红书式全屏发布页）—— M4：react-hook-form + zod
 * - 底部导航在此路由自动隐藏（config.fullscreenExactRoutes）
 * - 顶栏：取消（返回）+ 标题 + 右侧红色「发布」按钮
 * - 标题必填：zod 契约（formSchemas.publishFormSchema）校验，错误内联在字段下方
 *   （首版用 Toast 报错，M4 升级为紧贴字段的即时反馈）
 * - 新建走 publishPost（批次6②）：远程可达时 await 创建——敏感词/规则拒绝
 *   （服务端 4xx）直达 catch toast 且表单内容保留；离线/网络级失败回落本地优先，
 *   首页「发现/论坛」流挂载时合并置顶展示
 *
 * 批次3：复用为编辑页（/publish?edit=<id>，PostManage 编辑入口跳转）——
 * - 挂载后按 id 取帖、校验归属（authorId === currentOwnerId()）、预填表单
 * - 提交走 savePost（远程 upsert，服务端 updateRule 二次把关非本人 404）
 * - useSearchParams 须包 Suspense（静态预渲染 bailout 约束），故拆 PublishForm
 *
 * 批次14（帖子多图，迁移 1793400000 posts.photo maxSelect=9）：单图 CoverPicker 换成
 * 展柜同款 MultiPhotoPicker + usePhotoEditState——一帖最多 9 张、点任意一张设为封面，
 * 删光图自动回落 8 枚预设渐变。图片一律不进 react-hook-form（File 数组与选中键归
 * 状态机），`customCoverDataUrl` 表单键随之退役。离线选了照片当场说清楚不保留。
 *
 * 批次14（自动草稿，用户口述「遇到不明原因退出，自动存到草稿箱里」）：两层兜底
 * - 本机快照：字段变化防抖 1.5s 写 localStorage（崩溃/杀进程时 pagehide 常常不触发，
 *   只有边写边存兜得住）；**图片不进快照**（File 进不了 localStorage，九张 dataURL
 *   顶穿配额等于没存），恢复时当场说清需要重选图片。
 * - 服务器草稿行：停止输入 20s 且内容有变 → upsert 一行 status=draft（只有作者读得到，
 *   进「草稿箱」）。目标行不是 draft（已发布/待审/回收站）时**整笔跳过**——半截内容
 *   绝不能被自动写进线上帖。总开关 featureFlags.postDraftAutosave。
 * 自动草稿（draft 且无 modNote）点「发布」= 另建一行 published + 删掉这条影子草稿，
 * 而不是把草稿行改成 published：moderation R6 只放行 draft→pending，服务端策略不让路。
 */
import { zodResolver } from "@hookform/resolvers/zod";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { useForm } from "react-hook-form";
import ChipRow from "@/components/ui/Chips";
import Button from "@/components/ui/Button";
import Cover from "@/components/ui/Cover";
import CoverFocusPicker from "@/components/ui/CoverFocusPicker";
import { IconChevronRight, IconClose, IconGrid, IconPlus, IconRows } from "@/components/ui/Icons";
import TopBar from "@/components/ui/TopBar";
import { useToast } from "@/components/ui/Toast";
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
import { featureFlags, forumBoards, postCategories, uploadConfig } from "@/lib/config";
import { PUBLISH_DEFAULT, publishFormSchema, type PublishFormValues } from "@/lib/formSchemas";
import type { CoverStyle, Post, PostDraftSnapshot } from "@/lib/types";
import { timeAgo, uid } from "@/lib/utils";

/** 封面风格预设（渐变 + emoji，与站内 Cover 占位体系一致） */
const COVER_PRESETS: CoverStyle[] = [
  { gradient: ["#ff2442", "#ff8fa3"], emoji: "📸" },
  { gradient: ["#2e65cf", "#7aa5f0"], emoji: "🤖" },
  { gradient: ["#b45309", "#e8a04c"], emoji: "🛠️" },
  { gradient: ["#257a55", "#6fc79a"], emoji: "🎨" },
  { gradient: ["#6b46c1", "#b794f4"], emoji: "✨" },
  { gradient: ["#3f3f46", "#a1a1aa"], emoji: "⚙️" },
];

/** 发布目标：发现（广场精选流）或论坛各板块 */
const DEST_ITEMS = [
  { key: "发现", label: "发现（广场）" },
  ...forumBoards.map((b) => ({ key: b, label: b })),
];

/* 自动草稿两档防抖（批次14）：本机快照要快到能接住崩溃/杀进程，服务器草稿要稳到
   不把作者每敲一个字变成一次 PATCH（也免得敏感词钩子被反复触发） */
const DRAFT_LOCAL_MS = 1500;
const DRAFT_SERVER_MS = 20000;

/** 五个可编辑字段拼成内容指纹：与上次落盘一致就不必再写服务器 */
function draftSig(v: {
  title: string;
  content: string;
  dest: string;
  category: string;
  coverIdx: number;
}): string {
  return JSON.stringify([v.title, v.content, v.dest, v.category, v.coverIdx]);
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
  const hit = postCategories.find((c) => c.key === category);
  return hit ? [hit.tags[0]] : [];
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

/** Post → 表单初值（编辑预填）：广场帖映射回"发现"，封面按渐变起色匹配预设。
 *  批次14 多图：图片不进 RHF 表单——`photos.init(post.photos, covers[0].url)` 在编辑
 *  加载效果里喂状态机（AddItemSheet 批次13④ 同款），customCoverDataUrl 键已退役。 */
function postToForm(p: Post): PublishFormValues {
  const coverIdx = COVER_PRESETS.findIndex(
    (c) => c.gradient[0] === (p.covers?.[0]?.gradient?.[0] ?? "")
  );
  return {
    title: p.title,
    content: p.excerpt ?? "",
    dest: p.board === "广场" ? "发现" : p.board,
    coverIdx: coverIdx >= 0 ? coverIdx : 0,
  };
}

function PublishForm() {
  const router = useRouter();
  const toast = useToast();
  const searchParams = useSearchParams();
  /* 批次3 编辑态：?edit=<id> 非空即编辑模式（PostManage 入口跳转而来） */
  const editId = searchParams.get("edit");
  const isEdit = Boolean(editId);
  const [original, setOriginal] = useState<Post | null>(null);
  const [loadError, setLoadError] = useState("");
  const {
    register,
    handleSubmit,
    watch,
    setValue,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<PublishFormValues>({
    resolver: zodResolver(publishFormSchema),
    defaultValues: PUBLISH_DEFAULT,
    reValidateMode: "onChange", // 报错后边改边消错
  });
  const busyRef = useRef(false); // 防重复提交（异步发布期间）
  const photoInput = useRef<HTMLInputElement>(null);
  const pendingPublish = useRef("");
  const [submitIssue, setSubmitIssue] = useState("");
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

  const dest = watch("dest");
  const coverIdx = watch("coverIdx");
  const title = watch("title");
  const content = watch("content");

  /* ---------- 批次14 自动草稿（本机快照 + 服务器草稿行双写） ----------
     draftRef：本次撰写的稳定 id + 「服务器是否确有这行」+ 上次落盘指纹；
     valuesRef：让防抖回调和 pagehide 都读到最新值（不在闭包里吃旧 state）；
     draftBlockedRef：提交期间挡住写——否则发布成功后那个 20s 定时器会把刚删掉的
     影子草稿再写回来，留下一条内容相同的幽灵草稿。 */
  const ownerId = postDraftOwnerId();
  const [draftNotice, setDraftNotice] = useState<{ text: string; pending: boolean } | null>(null);
  const [draftState, setDraftState] = useState("");
  const draftRef = useRef<{ legacyId: string; serverDraft: boolean; pushedSig: string }>({
    legacyId: "",
    serverDraft: false,
    pushedSig: "",
  });
  const valuesRef = useRef({ title: "", content: "", dest: "", category: "", coverIdx: 0 });
  const pendingSnapRef = useRef<PostDraftSnapshot | null>(null);
  const authorRef = useRef<{ id: string; name: string; handle: string; avatar: CoverStyle } | null>(null);
  const serverEligibleRef = useRef(true);
  const draftBlockedRef = useRef(false);
  const timersRef = useRef<{
    local: ReturnType<typeof setTimeout> | null;
    server: ReturnType<typeof setTimeout> | null;
  }>({ local: null, server: null });

  /** 当前填写内容 → 本机快照。标题与正文都空 = 没有可恢复的东西，返回 null 不写空壳 */
  const buildSnapshot = useCallback((): PostDraftSnapshot | null => {
    if (draftBlockedRef.current) return null;
    const v = valuesRef.current;
    if (!v.title.trim() && !v.content.trim()) return null;
    if (!draftRef.current.legacyId) draftRef.current.legacyId = uid("draft");
    return {
      legacyId: draftRef.current.legacyId,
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
    writePostDraft(ownerId, snap);
    // 服务器那层已经存过时不能说"只在这台设备"——继续打字时这句话会被当成整份状态
    setDraftState(
      draftRef.current.serverDraft
        ? "自动草稿：草稿箱里已有这一份，本机也存了一份（图片不在草稿里）"
        : "自动草稿：已存这台设备的浏览器里（图片不在草稿里，恢复后需重选）"
    );
  }, [buildSnapshot, ownerId]);

  /** 服务器草稿层（尽力而为）：标题空的不建（草稿箱里会是一片空白，发布也必填标题）；
   *  目标行不是草稿的一律不写（API 层还会再判一次，两道门同一语义） */
  const pushServerDraft = useCallback(async () => {
    if (!featureFlags.postDraftAutosave || draftBlockedRef.current) return;
    const v = valuesRef.current;
    if (!v.title.trim() || !serverEligibleRef.current) return;
    const sig = draftSig(v);
    if (sig === draftRef.current.pushedSig) return;
    const snap = buildSnapshot();
    if (!snap) return;
    const res = await saveDraftPost(buildDraftPost(snap));
    if (res.ok) {
      draftRef.current.serverDraft = true;
      draftRef.current.pushedSig = sig;
      writePostDraft(ownerId, { ...snap, serverDraft: true });
      setDraftState(
        `自动草稿：已存进草稿箱（只有你能看到${snap.savedAt ? ` · ${timeAgo(snap.savedAt)}` : ""}）；图片不在草稿里`
      );
    } else {
      writePostDraft(ownerId, snap);
      setDraftState(`自动草稿：只存了这台设备的浏览器里（${res.error ?? "服务器未接受"}）`);
    }
  }, [buildDraftPost, buildSnapshot, ownerId]);

  /** 快照回填表单（图片状态机不吃快照——图片本来就不进草稿） */
  const applyDraftSnapshot = useCallback(
    (snap: PostDraftSnapshot) => {
      reset({ title: snap.title, content: snap.content, dest: snap.dest, coverIdx: snap.coverIdx });
      setCategory(snap.category);
    },
    [reset]
  );

  /* 字段变化 → 两档防抖落盘。cleanup 兼作 clearTimeout，每敲一个字就作废上一轮
     定时器——这就是防抖本体，不需要额外的脏标记 */
  useEffect(() => {
    if (!featureFlags.postDraftAutosave) return;
    valuesRef.current = { title, content, dest, category, coverIdx };
    const t = timersRef.current;
    if (t.local) clearTimeout(t.local);
    if (t.server) clearTimeout(t.server);
    t.local = setTimeout(flushLocalDraft, DRAFT_LOCAL_MS);
    t.server = setTimeout(() => void pushServerDraft(), DRAFT_SERVER_MS);
    return () => {
      if (t.local) clearTimeout(t.local);
      if (t.server) clearTimeout(t.server);
    };
  }, [category, content, coverIdx, dest, flushLocalDraft, pushServerDraft, title]);

  /* pagehide 只补最后一脚：优雅退出才有信号，崩溃/杀进程不触发——所以真正的兜底
     是上面那两档定时写，这里只是把最后几秒的输入也带上（服务器那趟大概率被掐，
     但本机快照一定落得住） */
  useEffect(() => {
    const flush = () => {
      flushLocalDraft();
      void pushServerDraft();
    };
    window.addEventListener("pagehide", flush);
    return () => window.removeEventListener("pagehide", flush);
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
    const restoredText = `已恢复上次未提交的草稿${snap.savedAt ? `（${timeAgo(snap.savedAt)}）` : ""}——图片不在草稿里，需要重新选择。`;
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
        router.replace(`/publish?edit=${snap.legacyId}`);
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

  /** 「用本机那份继续」（编辑态发现本机快照比服务器新时不静默覆盖线上内容） */
  const onUseLocalDraft = () => {
    const snap = pendingSnapRef.current;
    if (!snap) return;
    applyDraftSnapshot(snap);
    pendingSnapRef.current = null;
    setDraftNotice({ text: "已改用本机那份未提交的修改——图片不在草稿里，需要重新选择。", pending: false });
  };

  /** 丢弃草稿：清本机快照 + 删服务器影子行，并换一个新 id（否则接着打字会把
   *  刚删的那条又 upsert 回来）。表单里已经填的东西不动——丢的是"草稿"这份存档 */
  const onDiscardDraft = () => {
    const shadow = draftRef.current.serverDraft ? draftRef.current.legacyId : "";
    if (shadow && !window.confirm("丢弃这条自动草稿？服务器上的草稿行会一并删除，表单里已填的内容不动。")) return;
    clearPostDraft(ownerId);
    if (shadow) void dropServerDraft(shadow);
    draftRef.current = { legacyId: uid("draft"), serverDraft: false, pushedSig: "" };
    pendingSnapRef.current = null;
    setDraftNotice(null);
    setDraftState("");
  };

  /* 编辑模式：取帖 → 归属校验 → 预填（getPostById 内部 remoteBoot 已确保会话就绪） */
  useEffect(() => {
    if (!editId) return;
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
      setOriginal(found);
      reset(postToForm(found));
      /* 批次14：图片喂状态机（AddItemSheet 同款）——existing 项吃 640x0 thumb url；
         本地副本/mock 帖无 photos 但有 covers[0].url → 造一条 local 只读展示项
         （不可删不可设封面，提交时不进 keep/remove，服务端本无此图可保可删） */
      photos.init(found.photos, found.covers?.[0]?.url, found.covers?.[0]?.photo);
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
      draftRef.current = {
        legacyId: found.id,
        serverDraft: found.status === "draft",
        pushedSig: draftSig({
          title: form.title,
          content: form.content,
          dest: form.dest,
          category: categoryOfTags(found.tags),
          coverIdx: form.coverIdx,
        }),
      };
      serverEligibleRef.current =
        found.status !== "published" && found.status !== "pending" && found.status !== "removed";
      /* 本机若还留着一份比服务器新的未提交内容（编辑已发布帖时不会有服务器草稿，
         这一层就是唯一的兜底），不静默覆盖线上内容——给「用本机版本继续 / 丢弃」 */
      const snap = readPostDraft(postDraftOwnerId());
      if (
        snap &&
        snap.legacyId === found.id &&
        (snap.title !== found.title || snap.content !== (found.excerpt ?? ""))
      ) {
        pendingSnapRef.current = snap;
        setDraftNotice({
          text: `本机还有一份未提交的修改（${timeAgo(snap.savedAt)}）比服务器上的新——图片不在草稿里。`,
          pending: true,
        });
      }
    })();
    return () => {
      cancelled = true;
    };
    // 仅在编辑目标变化时执行
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editId, reset]);

  const onPublish = handleSubmit(async (data) => {
    if (busyRef.current) return;
    /* 人机闸门已于 2026-10-24 摘掉（只留注册一处）：发帖前置=必须登录 + 拉黑/封禁由
       pb_hooks moderation 在服务端拦，风险面不在这里 */
    busyRef.current = true;
    setSubmitIssue("");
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
      /* ---- 批次3 编辑分支：保留 id/作者/时间/计数等，只改表单可编辑字段 ---- */
      const preset = { ...(COVER_PRESETS[data.coverIdx] ?? COVER_PRESETS[0]), focus };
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
          board: data.dest === "发现" ? "广场" : data.dest,
          title: data.title, // zod 契约已 trim
          excerpt: data.content.trim() || undefined,
          covers: [coverPhoto ? { ...preset, photo: coverPhoto } : preset],
          tags: mergeCategoryTags(category, data.content),
          featured: data.dest === "发现",
        };
        // 远程 upsert；非本人/弱网抛错 → catch 提示可重试
        const res = await savePost(updated, edit, coverIndex);
        if (!res.photosApplied) {
          setSubmitIssue("正文已保存，图片改动未确认。选中的图片仍在这里，可以重试。");
          return;
        }
        toast.show("帖子已更新", "success");
        clearPostDraft(ownerId); // 内容已进服务器权威行，本机快照没有存在意义了
        draftDone = true;
        router.push(`/posts/${updated.id}`);
        return;
      }
      /* ---- 新建分支：取当前用户信息作为作者（失败时用兜底身份，不阻断发布演示） ---- */
      const me = await getCurrentUser().catch(() => null);
      const now = new Date().toISOString();
      const post: Post = {
        id: pendingPublish.current || uid("local"),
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
      /* 批次6②：远程可达必成——敏感词 400（moderation 钩子）抛入下方 catch，
         toast 服务端消息且表单内容保留；成功才落本地置顶副本并跳首页。
         批次14：files = 状态机里 kind="new" 的待传文件；封面索引 <0/null（用户选预设）
         传 0——建行时还没有 filename，publishPost 上传后按索引折算并回写选中键。
         上传/封面回写都在 API 内静默降级，所以提示必须按 photosUploaded 分支——
         只看 files.length 就等于替失败的上传说谎。 */
      const files = photos.entries
        .filter((e) => e.kind === "new" && e.file)
        .map((e) => e.file as File);
      const coverIndex = photos.coverIndexOf() ?? 0;
      if (pendingPublish.current) {
        const live = await getPostById(post.id);
        const edit = photos.buildEdit();
        const recovered = await savePost({ ...post, photos: live?.photos }, edit ?? null, coverIndex);
        if (!recovered.photosApplied) {
          setSubmitIssue("图片或封面仍未保存成功，请检查网络后重试。");
          return;
        }
      }
      const res = pendingPublish.current ? null : await publishPost(post, files, coverIndex);
      if (res && files.length && (res.mode === "local" || res.photosUploaded < res.photosRequested || !res.coverPersisted)) {
        pendingPublish.current = post.id;
        setSubmitIssue(res.mode === "local" ? "文字已暂存在这台设备，图片仍在表单里。联网后可重试。" : "文字已发布，图片或封面未全部保存。保留选图，可重试提交。");
        return;
      }
      if (!res) {
        toast.show("笔记已更新", "success");
      } else if (res.mode === "remote") {
        const failed = res.photosRequested - res.photosUploaded;
        if (failed > 0) {
          toast.show(`已发布，但 ${failed} 张图上传失败（可进「编辑」补传）`, "error");
        } else if (!res.coverPersisted) {
          toast.show("已发布，但封面没保存成功（可进「编辑」重选封面）", "error");
        } else {
          toast.show(
            res.photosUploaded > 1
              ? `发布成功！${res.photosUploaded} 张图已上传，首页流置顶可见`
              : "发布成功！已置顶显示在首页流中",
            "success"
          );
        }
      } else {
        /* 离线带图必须说出口（用户定调「诚实提示」）：addLocalPost 的写穿在
           remoteBoot=false 时早退，File 随本次调用一起丢弃——不写这句就是静默丢图 */
        toast.show(
          files.length
            ? `服务器暂不可达：文字已暂存本机，${files.length} 张照片没有保留，联网后重新编辑可补传`
            : "服务器暂不可达，帖子已暂存本机（仅本设备首页可见）",
          "info"
        );
      }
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
      if (shadowId) void dropServerDraft(shadowId);
      router.push("/");
    } catch (err) {
      // 发布被拒（敏感词/规则）或编辑保存失败：保留填写内容，toast 服务端原因（规范 §04.2 错误态约束）
      setSubmitIssue(err instanceof Error ? err.message : "保存失败，请重试");
    } finally {
      busyRef.current = false;
      // 没落地就恢复自动草稿：用户接着改的东西仍然需要那层兜底
      if (!draftDone) draftBlockedRef.current = false;
    }
  });

  /* 编辑模式加载中/失败：只渲染状态行（表单未预填前不可提交） */
  const editLoading = isEdit && !original;
  /* 自动草稿在编辑态里的语义就是"接着写、直接发"：按钮与标题必须说「发布」，
     否则用户点完「保存」以为发出去了，实际还躺在草稿箱 */
  const autoDraftEditing = isEdit && original?.status === "draft" && !original?.modNote;

  const beforeLeave = () => {
    if (isSubmitting) return false;
    if (photos.entries.some((entry) => entry.kind === "new") &&
      !window.confirm("未上传的图片不会随文字草稿保存，离开后需要重新选择。确定离开吗？")) return false;
    flushLocalDraft();
    return true;
  };
  const topics = extractTags(content);

  return (
    <>
      <TopBar
        title={autoDraftEditing ? "继续草稿" : isEdit ? "编辑笔记" : "发布笔记"}
        showBack
        beforeBack={beforeLeave}
        backHref={isEdit && editId ? original?.status === "draft" ? "/me/drafts" : `/posts/${editId}` : "/"}
      >
        <Link className="lm-v31-task-action" href="/me/drafts" onClick={(event) => {
          if (!beforeLeave()) event.preventDefault();
        }}>草稿</Link>
      </TopBar>

      {editLoading ? (
        <div className="lm-page lm-task lm-v3-publish">
          <p className="lm-meta lm-v3-publish__status" role={loadError ? "alert" : "status"}>{loadError || "加载帖子…"}</p>
        </div>
      ) : (
        <form className="lm-page lm-task lm-v3-publish lm-v31-composer lm-v31-note" onSubmit={onPublish} noValidate>
          {isEdit && original?.status === "draft" && original?.modNote ? (
            <p className="lm-v31-creator__notice lm-meta">已退回（原因：{original.modNote}）。保存后仍是草稿，可在草稿箱重新提交。</p>
          ) : null}
          {draftNotice ? (
            <div className="lm-v3-publish__notice">
              <p className="lm-meta">{draftNotice.text}</p>
              <span className="lm-v3-publish__notice-actions">
                {draftNotice.pending ? <Button type="button" size="sm" variant="soft" onClick={onUseLocalDraft}>用本机那份</Button> : null}
                <Button type="button" size="sm" variant="soft" onClick={onDiscardDraft}>丢弃草稿</Button>
              </span>
            </div>
          ) : null}

          <section className="lm-v31-note__images" aria-labelledby="note-photos-label">
            <h2 id="note-photos-label" className="lm-v3-publish__label">图片（最多 {uploadConfig.maxPhotos} 张）</h2>
            <input ref={photoInput} type="file" accept={uploadConfig.mimeTypes.join(",")} multiple hidden disabled={isSubmitting}
              onChange={(event) => {
                photos.addFiles(Array.from(event.currentTarget.files ?? []));
                event.currentTarget.value = "";
              }} />
            <ul className="lm-v3-publish__photos">
              {photos.entries.map((entry, index) => (
                <li className="lm-v3-publish__photo" key={entry.key}>
                  <button type="button" className="lm-v31-note__thumbnail" aria-pressed={entry.key === selectedCoverKey}
                    aria-label={`将第 ${index + 1} 张图设为封面`} disabled={isSubmitting} onClick={() => photos.pickCover(entry.key)}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={entry.src} alt="" />
                    {entry.key === selectedCoverKey ? <span>封面</span> : null}
                  </button>
                  {entry.kind !== "local" ? <button type="button" className="lm-v3-publish__remove" disabled={isSubmitting}
                    aria-label={`移除第 ${index + 1} 张图片`} onClick={() => photos.removeEntry(entry.key)}>
                    <span><IconClose size={14} aria-hidden /></span>
                  </button> : null}
                </li>
              ))}
              {photos.entries.length < uploadConfig.maxPhotos ? <li><button type="button" className="lm-v3-publish__add" disabled={isSubmitting}
                onClick={() => photoInput.current?.click()}><IconPlus size={22} aria-hidden />添加图片</button></li> : null}
            </ul>
            {coverEntry ? (
              <CoverFocusPicker key={coverEntry.key} src={coverEntry.src} focus={focus}
                onChange={(next) => setFocusByPhoto((current) => ({ ...current, [coverEntry.key]: next }))} />
            ) : (
              <details className="lm-v31-note__preset">
                <summary>选择预设封面</summary>
                <div className="lm-mpp-presets">
                  {COVER_PRESETS.map((preset, index) => (
                    <button type="button" className="lm-mpp-preset" key={index} aria-label={`选择预设封面 ${index + 1}`}
                      aria-pressed={coverIdx === index} disabled={isSubmitting} onClick={() => setValue("coverIdx", index)}>
                      <Cover cover={preset} ratio="1-1" artSize={18} />
                    </button>
                  ))}
                </div>
              </details>
            )}
          </section>

          <div className="lm-field">
            <label className="lm-v3-publish__label" htmlFor="note-title">标题 <span aria-hidden>*</span></label>
            <input id="note-title" className={`lm-input ${errors.title ? "lm-input--error" : ""}`} maxLength={40}
              placeholder="填写笔记标题" aria-required="true" aria-invalid={Boolean(errors.title)} {...register("title")} />
            {errors.title ? <span className="lm-field__error">{errors.title.message}</span> : null}
          </div>
          <div className="lm-field">
            <label className="lm-v3-publish__label" htmlFor="note-content">正文</label>
            <textarea id="note-content" className={`lm-textarea ${errors.content ? "lm-input--error" : ""}`} maxLength={1000}
              rows={4} placeholder="写下你的制作过程…" aria-invalid={Boolean(errors.content)} {...register("content")} />
            {errors.content ? <span className="lm-field__error">{errors.content.message}</span> : null}
          </div>

          <div className="lm-v3-publish__rows">
            <details className="lm-v3-publish__details">
              <summary className="lm-v3-publish__row">
                <span className="lm-v31-row-icon"><IconGrid size={18} aria-hidden /></span>
                <span className="lm-v3-publish__row-copy">
                  <span className="lm-v3-publish__label">添加话题</span>
                  <span className="lm-meta">{topics.length ? topics.map((tag) => `#${tag}`).join(" ") : "最多 5 个话题"}</span>
                </span>
                <IconChevronRight size={16} className="lm-v3-publish__chevron" aria-hidden />
              </summary>
              <div className="lm-v3-publish__details-body">
                <p className="lm-meta">在正文输入 #话题，发布时会自动识别。</p>
                <Button type="button" size="sm" variant="secondary" disabled={isSubmitting} onClick={() => {
                  const next = `${content}${content && !/\s$/.test(content) ? " " : ""}#`;
                  if (next.length <= 1000) setValue("content", next, { shouldDirty: true });
                  requestAnimationFrame(() => {
                    const field = document.getElementById("note-content") as HTMLTextAreaElement | null;
                    field?.focus();
                    field?.setSelectionRange(field.value.length, field.value.length);
                  });
                }}>在正文添加话题</Button>
              </div>
            </details>
            <details className="lm-v3-publish__details">
              <summary className="lm-v3-publish__row">
                <span className="lm-v31-row-icon"><IconRows size={18} aria-hidden /></span>
                <span className="lm-v3-publish__row-copy">
                  <span className="lm-v3-publish__label">发布分类</span>
                  <span className="lm-meta">{dest}{category ? ` · ${postCategories.find((item) => item.key === category)?.label ?? category}` : ""}</span>
                </span>
                <IconChevronRight size={16} className="lm-v3-publish__chevron" aria-hidden />
              </summary>
              <div className="lm-v3-publish__details-body">
                <span className="lm-v3-publish__label">{isEdit ? "所属板块" : "发布到"}</span>
                <ChipRow items={DEST_ITEMS} activeKey={dest} onChange={(key) => setValue("dest", key)} ariaLabel="发布目标" />
                <span className="lm-v3-publish__label">分类标签（可选）</span>
                <ChipRow items={[{ key: "", label: "不分类" }, ...postCategories.map((item) => ({ key: item.key, label: item.label }))]}
                  activeKey={category} onChange={setCategory} ariaLabel="分类标签" />
              </div>
            </details>
          </div>

          {featureFlags.postDraftAutosave ? <p className="lm-v31-creator__notice lm-meta" role="status">
            {draftState || "文字可自动保存为草稿。未上传的图片恢复时需重新选择。"}
          </p> : null}
          {submitIssue ? <p className="lm-v31-creator__notice lm-v31-compose-error" role="alert">{submitIssue}</p> : null}
          <div className="lm-v31-compose-actions">
            <Button type="submit" loading={isSubmitting} block className="lm-v3-publish__submit">
              {submitIssue ? "重试提交" : isEdit && !autoDraftEditing ? "保存笔记" : "发布笔记"}
            </Button>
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
