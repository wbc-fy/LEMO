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
 */
import { zodResolver } from "@hookform/resolvers/zod";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useRef, useState } from "react";
import { useForm } from "react-hook-form";
import ChipRow from "@/components/ui/Chips";
import Button from "@/components/ui/Button";
import TopBar from "@/components/ui/TopBar";
import Turnstile from "@/components/ui/Turnstile";
import { useToast } from "@/components/ui/Toast";
import CoverPicker from "@/features/cabinet/CoverPicker";
import { currentOwnerId, getCurrentUser, getPostById, publishPost, savePost } from "@/lib/api";
import { forumBoards, postCategories, uploadConfig } from "@/lib/config";
import { PUBLISH_DEFAULT, publishFormSchema, type PublishFormValues } from "@/lib/formSchemas";
import type { CoverStyle, Post } from "@/lib/types";
import { uid } from "@/lib/utils";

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

/** Post → 表单初值（编辑预填）：广场帖映射回"发现"，封面按渐变起色匹配预设；
 *  批次5⑤：已上传照片（covers[0].url，读取端从 photo 文件字段派生）直接作
 *  customCoverDataUrl 预填——img src 同时吃 dataURL 与远程 url，预览即现图。 */
function postToForm(p: Post): PublishFormValues {
  const coverIdx = COVER_PRESETS.findIndex(
    (c) => c.gradient[0] === (p.covers?.[0]?.gradient?.[0] ?? "")
  );
  return {
    title: p.title,
    content: p.excerpt ?? "",
    dest: p.board === "广场" ? "发现" : p.board,
    coverIdx: coverIdx >= 0 ? coverIdx : 0,
    customCoverDataUrl: p.covers?.[0]?.url,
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
  const [tsToken, setTsToken] = useState("");
  /* 批次5⑤ 照片上传（AddItemSheet 批次3④ 同款范式）：File 引用留存待提交，
     dataURL 走表单字段即时预览；clearPhoto = 编辑态"改用预设"且原帖有照片，
     提交时显式清空远程 photo（防读取端派生让旧照片复活盖住预设） */
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [clearPhoto, setClearPhoto] = useState(false);

  /* 分类标签（config.postCategories；"" = 不分类）。刻意做成组件 state 而不是
     react-hook-form 字段：它最终落成 tags 数组的一项，不是独立入参，进 form 就要
     动 formSchemas/zod（红线：formSchemas 禁 z.preprocess），收益为零。 */
  const [category, setCategory] = useState<string>("");

  const dest = watch("dest");
  const coverIdx = watch("coverIdx");
  const customCoverDataUrl = watch("customCoverDataUrl");

  /** 拍照/选择照片：dataURL 即时预览 + File 留存；前端先按 uploadConfig 拦截
   *  （省一次往返），服务端 FileField 白名单守底 */
  const onPickPhoto = (file?: File | null) => {
    if (!file) return;
    if (!uploadConfig.mimeTypes.includes(file.type)) {
      toast.show("只支持 JPG / PNG / GIF / WebP / AVIF 图片", "error");
      return;
    }
    if (file.size > uploadConfig.maxBytes) {
      toast.show("图片超过 5MB，请压缩后再上传", "error");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      setValue("customCoverDataUrl", String(reader.result ?? ""));
      setPhotoFile(file);
      setClearPhoto(false); // 新图即替换，无需再清旧图
    };
    reader.onerror = () => toast.show("图片读取失败，请重试或选择预设封面", "error");
    reader.readAsDataURL(file);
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
      // 分类 chip 从已有标签反推（含别名命中），否则编辑一次就把分类丢了
      setCategory(categoryOfTags(found.tags));
    })();
    return () => {
      cancelled = true;
    };
    // 仅在编辑目标变化时执行
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editId, reset]);

  const onPublish = handleSubmit(async (data) => {
    if (busyRef.current) return;
    /* 闸门判定权在服务端（同 login 页教义）：无 token 也发 /verify，
       路由按 TURNSTILE_SECRET 决定放行或拒绝；客户端跳过 = 闸门可被绕过。
       编辑态不校验（isEdit）：编辑只能改自己的帖（登录 + 本人行双重前置），风险面不同。 */
    if (!isEdit) {
      try {
        const v = await fetch("/api/turnstile/verify", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ token: tsToken }),
        });
        if (!v.ok) { toast.show("请先完成人机验证", "error"); return; }
      } catch {
        toast.show("网络异常，请稍后重试", "error"); return;
      }
    }
    busyRef.current = true;
    try {
      /* ---- 批次3 编辑分支：保留 id/作者/时间/计数等，只改表单可编辑字段 ---- */
      if (isEdit) {
        if (!original) return; // 未加载完成（按钮已禁用，此为兜底）
        /* 批次5⑤ 封面三态：新选图（photoFile，上传即替换）> 显式清图（clearPhoto，
           改用预设且原有照片）> 保留原图（本地副本带既有 url，序列化剥 url 入库、
           照片文件不动，读取端派生回填） */
        const preset = COVER_PRESETS[data.coverIdx] ?? COVER_PRESETS[0];
        const existingUrl = original.covers?.[0]?.url;
        const keepPhoto = !photoFile && !clearPhoto && existingUrl;
        const updated: Post = {
          ...original,
          board: data.dest === "发现" ? "广场" : data.dest,
          title: data.title, // zod 契约已 trim
          excerpt: data.content.trim() || undefined,
          covers: [keepPhoto ? { ...preset, url: existingUrl } : preset],
          tags: mergeCategoryTags(category, data.content),
          featured: data.dest === "发现",
        };
        // 远程 upsert；非本人/弱网抛错 → catch 提示可重试
        await savePost(updated, photoFile, clearPhoto && !photoFile && Boolean(existingUrl));
        toast.show("帖子已更新", "success");
        router.push(`/posts/${updated.id}`);
        return;
      }
      /* ---- 新建分支：取当前用户信息作为作者（失败时用兜底身份，不阻断发布演示） ---- */
      const me = await getCurrentUser().catch(() => null);
      const now = new Date().toISOString();
      const post: Post = {
        id: uid("local"),
        board: data.dest === "发现" ? "广场" : data.dest,
        kind: "gallery",
        title: data.title, // zod 契约已 trim
        authorId: me?.id ?? currentOwnerId(),
        authorName: me?.name ?? "朱雀流",
        authorAvatar: me?.avatar ?? COVER_PRESETS[1],
        time: now,
        lastReplyTime: now,
        likes: 0,
        views: 0,
        excerpt: data.content.trim() || undefined,
        covers: [COVER_PRESETS[data.coverIdx] ?? COVER_PRESETS[0]],
        tags: mergeCategoryTags(category, data.content),
        comments: [],
        featured: data.dest === "发现",
      };
      /* 批次6②：远程可达必成——敏感词 400（moderation 钩子）抛入下方 catch，
         toast 服务端消息且表单内容保留；成功才落本地置顶副本并跳首页 */
      const res = await publishPost(post, photoFile); // 批次5⑤：照片随行两步写上传
      if (res.mode === "remote") {
        toast.show("发布成功！已置顶显示在首页流中", "success");
      } else {
        toast.show("服务器暂不可达，帖子已暂存本机（仅本设备首页可见）", "info");
      }
      router.push("/");
    } catch (err) {
      // 发布被拒（敏感词/规则）或编辑保存失败：保留填写内容，toast 服务端原因（规范 §04.2 错误态约束）
      toast.show(err instanceof Error ? err.message : "保存失败，请重试", "error");
    } finally {
      busyRef.current = false;
    }
  });

  /* 编辑模式加载中/失败：只渲染状态行（表单未预填前不可提交） */
  const editLoading = isEdit && !original;

  return (
    <>
      <TopBar
        title={isEdit ? "编辑笔记" : "发布笔记"}
        showBack
        // 被退回的稿件详情页对未登录渲染是 404（RSC 无会话），返回键改回草稿箱
        backHref={
          isEdit && editId
            ? original?.status === "draft"
              ? "/me/drafts"
              : `/posts/${editId}`
            : "/"
        }
      >
        <Button
          size="sm"
          loading={isSubmitting}
          disabled={editLoading}
          onClick={() => void onPublish()}
          style={{ minWidth: 72 }}
        >
          {isEdit ? "保存" : "发布"}
        </Button>
      </TopBar>

      {editLoading ? (
        <div className="lm-page lm-col" style={{ gap: 16, maxWidth: 720 }}>
          <p className="lm-meta" style={{ textAlign: "center" }}>{loadError || "加载帖子…"}</p>
        </div>
      ) : (
        <div className="lm-page lm-col" style={{ gap: 16, maxWidth: 720 }}>
          {/* 被退回的稿件：保存 ≠ 重新发布。不说清这点，作者改完点保存就以为发出去了，
              下一句客诉就是"我改了怎么还没出来"（重发必须走草稿箱的「重新发布」→ pending） */}
          {original?.status === "draft" ? (
            <p className="lm-meta" style={{ margin: 0 }}>
              这篇稿件已被管理员退回{original.modNote ? `（原因：${original.modNote}）` : ""}。
              保存后<b>仍是草稿</b>，需到「草稿箱」点「重新发布」才会进入审核。
            </p>
          ) : null}
          {/* 标题与正文（zod 校验，错误内联展示） */}
          <div className="lm-col" style={{ gap: 4 }}>
            <input
              className={`lm-input ${errors.title ? "lm-input--error" : ""}`}
              maxLength={40}
              placeholder="填写标题，让更多人看到你（必填）"
              aria-label="笔记标题"
              aria-invalid={Boolean(errors.title)}
              style={{ fontWeight: 600 }}
              {...register("title")}
            />
            {errors.title ? <span className="lm-field__error">{errors.title.message}</span> : null}
          </div>
          <div className="lm-col" style={{ gap: 4 }}>
            <textarea
              className={`lm-textarea ${errors.content ? "lm-input--error" : ""}`}
              maxLength={1000}
              rows={6}
              placeholder="分享你的模型故事… 添加 #话题 会被识别为标签"
              aria-label="笔记正文"
              aria-invalid={Boolean(errors.content)}
              {...register("content")}
            />
            {errors.content ? <span className="lm-field__error">{errors.content.message}</span> : null}
          </div>

          {/* 封面（批次5⑤：复用展柜 CoverPicker——照片上传/dataURL 预览/预设网格
              一体；选了照片后预设网格隐藏，"改用预设封面"回到网格并丢弃待传文件） */}
          <CoverPicker
            coverIndex={coverIdx}
            customCoverDataUrl={customCoverDataUrl}
            presets={COVER_PRESETS}
            label="封面（可上传照片）"
            onSelectPreset={(i) => setValue("coverIdx", i)}
            onPickPhoto={onPickPhoto}
            onClearCustom={() => {
              setValue("customCoverDataUrl", undefined);
              setPhotoFile(null); // 清预览同时丢弃待上传文件
              setClearPhoto(true); // 编辑态若原有照片 → 提交时显式清远程 photo
            }}
          />

          {/* 发布目标 */}
          <section className="lm-col" style={{ gap: 8 }}>
            <span className="lm-field__label">{isEdit ? "所属板块" : "发布到"}</span>
            <ChipRow items={DEST_ITEMS} activeKey={dest} onChange={(key) => setValue("dest", key)} ariaLabel="发布目标" />
          </section>

          {/* 分类标签（首页渠道条「分类」筛选的入口）。不选也能发——帖子照样出现在
              「全部」下，只是不参与分类筛选；文案把这个后果讲明，别让人以为必填 */}
          <section className="lm-col" style={{ gap: 8 }}>
            <span className="lm-field__label">分类标签（可选）</span>
            <ChipRow
              items={[
                { key: "", label: "不分类" },
                ...postCategories.map((c) => ({ key: c.key, label: c.label })),
              ]}
              activeKey={category}
              onChange={setCategory}
              ariaLabel="分类标签"
            />
            <span className="lm-meta">
              选了分类，首页顶部的「分类」筛选才能把这篇挑出来；正文里的 #话题 照常作为普通标签保留
            </span>
          </section>

          {isEdit ? null : (
            <>
              <Turnstile onToken={setTsToken} />
              <p className="lm-meta" style={{ textAlign: "center" }}>
                发布后立即同步到你的账号；后端暂不可达时先保存在本机浏览器，首页展示不受影响
              </p>
            </>
          )}
        </div>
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
