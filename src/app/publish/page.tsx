"use client";

/**
 * 发布笔记（路由 /publish，小红书式全屏发布页）—— M4：react-hook-form + zod
 * - 底部导航在此路由自动隐藏（config.fullscreenExactRoutes）
 * - 顶栏：取消（返回）+ 标题 + 右侧红色「发布」按钮
 * - 标题必填：zod 契约（formSchemas.publishFormSchema）校验，错误内联在字段下方
 *   （首版用 Toast 报错，M4 升级为紧贴字段的即时反馈）
 * - 演示闭环：提交后写入本地（addLocalPost，远程可达时异步写穿 PocketBase），
 *   首页「发现/论坛」流挂载时合并置顶展示
 */
import { zodResolver } from "@hookform/resolvers/zod";
import { useRouter } from "next/navigation";
import { useRef } from "react";
import { useForm } from "react-hook-form";
import ChipRow from "@/components/ui/Chips";
import Button from "@/components/ui/Button";
import Cover from "@/components/ui/Cover";
import TopBar from "@/components/ui/TopBar";
import { useToast } from "@/components/ui/Toast";
import { addLocalPost, getCurrentUser } from "@/lib/api";
import { forumBoards } from "@/lib/config";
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

export default function PublishPage() {
  const router = useRouter();
  const toast = useToast();
  const {
    register,
    handleSubmit,
    watch,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm<PublishFormValues>({
    resolver: zodResolver(publishFormSchema),
    defaultValues: PUBLISH_DEFAULT,
    reValidateMode: "onChange", // 报错后边改边消错
  });
  const busyRef = useRef(false); // 防重复提交（异步发布期间）

  const dest = watch("dest");
  const coverIdx = watch("coverIdx");

  const onPublish = handleSubmit(async (data) => {
    if (busyRef.current) return;
    busyRef.current = true;
    try {
      /* 取当前用户信息作为作者（失败时用兜底身份，不阻断发布演示） */
      const me = await getCurrentUser().catch(() => null);
      const now = new Date().toISOString();
      const post: Post = {
        id: uid("local"),
        board: data.dest === "发现" ? "广场" : data.dest,
        kind: "gallery",
        title: data.title, // zod 契约已 trim
        authorId: me?.id ?? "u1",
        authorName: me?.name ?? "朱雀流",
        authorAvatar: me?.avatar ?? COVER_PRESETS[1],
        time: now,
        lastReplyTime: now,
        likes: 0,
        views: 0,
        excerpt: data.content.trim() || undefined,
        covers: [COVER_PRESETS[data.coverIdx] ?? COVER_PRESETS[0]],
        tags: extractTags(data.content),
        comments: [],
        featured: data.dest === "发现",
      };
      const ok = addLocalPost(post);
      if (!ok) {
        toast.show("本机存储失败（隐私模式？），内容未保存", "error");
        return;
      }
      toast.show("发布成功！已置顶显示在首页流中", "success");
      router.push("/");
    } finally {
      busyRef.current = false;
    }
  });

  return (
    <>
      <TopBar
        title="发布笔记"
        showBack
        backHref="/"
      >
        <Button size="sm" loading={isSubmitting} onClick={() => void onPublish()} style={{ minWidth: 72 }}>
          发布
        </Button>
      </TopBar>

      <div className="lm-page lm-col" style={{ gap: 16, maxWidth: 720 }}>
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

        {/* 封面风格（占位体系：渐变 + emoji；接入图片上传后替换） */}
        <section className="lm-col" style={{ gap: 8 }}>
          <span className="lm-field__label">封面风格</span>
          <div className="lm-row" style={{ gap: 10, flexWrap: "wrap" }}>
            {COVER_PRESETS.map((c, i) => (
              <button
                key={i}
                type="button"
                aria-label={`封面风格 ${i + 1}`}
                aria-pressed={i === coverIdx}
                onClick={() => setValue("coverIdx", i)}
                style={{
                  width: 64, height: 64, borderRadius: 12, overflow: "hidden",
                  border: i === coverIdx ? "2px solid var(--lemo-primary)" : "2px solid transparent",
                  cursor: "pointer", padding: 0, background: "none",
                }}
              >
                <Cover cover={c} height={60} emojiSize={26} />
              </button>
            ))}
          </div>
        </section>

        {/* 发布目标 */}
        <section className="lm-col" style={{ gap: 8 }}>
          <span className="lm-field__label">发布到</span>
          <ChipRow items={DEST_ITEMS} activeKey={dest} onChange={(key) => setValue("dest", key)} ariaLabel="发布目标" />
        </section>

        <p className="lm-meta" style={{ textAlign: "center" }}>
          演示版：内容保存在本机浏览器，接入后端后将同步到账号
        </p>
      </div>
    </>
  );
}
