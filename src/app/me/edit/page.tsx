"use client";

/**
 * 编辑资料（路由 /me/edit，批次10 骨架——贴吧「修改资料」页对标）。
 * 表单：react-hook-form + zodResolver（profileFormSchema，§三 契约——错误文案
 *   紧贴字段展示）；四态门控与 /me 页同款（登出引导 → 骨架 → 失败重试 → 正文）。
 * 头像双轨（CoverPicker 复用发布页范式）：
 *  - 真图轨：选图（uploadConfig 5MB/mime 白名单前端先拦，服务端 FileField 守底）
 *    → dataURL 即时预览 + File 留存 → 提交后 uploadUserAvatar multipart 写穿；
 *  - 预设轨：AVATAR_PRESETS 渐变+emoji 网格（预填按渐变起色匹配既有 avatarStyle，
 *    postToForm 同款）；**已有远程真图又改用预设 → clearAvatar**（显式 PATCH
 *    avatar:null，防读取端派生让旧图"复活"盖住新预设——savePost clearPhoto 同款语义）。
 * handle 刻意不进表单（批次10 D4 不可改：/u/[handle] 与 @提及全依赖其永久稳定；
 *   guard.pb.js update 回滚集守底 API 直改），页面展示只读「LEMO号」行。
 * 提交链：updateMyProfile（敏感词 400 的中文 message toast 原样展示）→ 有新图则
 *   uploadUserAvatar → 成功回 /me；authStore 由 API 层 authRefresh 同步，
 *   useAuth 自动重载 → 顶栏/「我」页/历史内容（overlayAuthors）全站联动。
 */
import { zodResolver } from "@hookform/resolvers/zod";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import Button from "@/components/ui/Button";
import { ErrorBox, SkeletonRows } from "@/components/ui/States";
import TopBar from "@/components/ui/TopBar";
import { useToast } from "@/components/ui/Toast";
import LoginPrompt from "@/features/auth/LoginPrompt";
import { useAuth } from "@/features/auth/useAuth";
import CoverPicker from "@/features/cabinet/CoverPicker";
import { clearUserCover, updateMyProfile, uploadUserAvatar, uploadUserCover } from "@/lib/api";
import { genderOptions, uploadConfig } from "@/lib/config";
import { PROFILE_DEFAULT, profileFormSchema, type ProfileFormValues } from "@/lib/formSchemas";
import type { CoverStyle } from "@/lib/types";

/** 预设头像 8 枚（渐变 + emoji，与站内 Cover 占位体系一致；首枚 = 全站 🦅 兜底同款） */
const AVATAR_PRESETS: CoverStyle[] = [
  { gradient: ["#2e65cf", "#7aa5f0"], emoji: "🦅" },
  { gradient: ["#ff2442", "#ff8fa3"], emoji: "📸" },
  { gradient: ["#b45309", "#e8a04c"], emoji: "🛠️" },
  { gradient: ["#257a55", "#6fc79a"], emoji: "🎨" },
  { gradient: ["#6b46c1", "#b794f4"], emoji: "✨" },
  { gradient: ["#3f3f46", "#a1a1aa"], emoji: "⚙️" },
  { gradient: ["#c43a3a", "#f08a8a"], emoji: "🐱" },
  { gradient: ["#0f766e", "#5eead4"], emoji: "🤖" },
];

export default function ProfileEditPage() {
  const router = useRouter();
  const toast = useToast();
  const { user, loggedOut, ready, refresh } = useAuth();
  const [avatarFile, setAvatarFile] = useState<File | null>(null);
  /* 主页封面（迁移 1797600000）：与头像同款「先预览后写穿」，独立于表单（不进 zod —— 它只是文件） */
  const [coverFile, setCoverFile] = useState<File | null>(null);
  const [coverPreview, setCoverPreview] = useState<string>("");
  const [coverCleared, setCoverCleared] = useState(false);
  /** 挂载时已存在的远程真图（后来改用预设时需显式 clearAvatar 防派生复活） */
  const [hadRemoteAvatar, setHadRemoteAvatar] = useState(false);
  const [busy, setBusy] = useState(false);
  const {
    register,
    handleSubmit,
    setValue,
    watch,
    reset,
    formState: { errors },
  } = useForm<ProfileFormValues>({
    resolver: zodResolver(profileFormSchema),
    defaultValues: PROFILE_DEFAULT,
  });

  const coverIndex = watch("coverIndex");
  const customCoverDataUrl = watch("customCoverDataUrl");
  const gender = watch("gender");
  const bio = watch("bio") ?? "";

  /* 预填（authStore 快照就绪后）：预设索引按渐变起色匹配既有 avatarStyle；
     真图轨以既有远程 url 预填 customCoverDataUrl（img src 直吃，发布页编辑态先例） */
  useEffect(() => {
    if (!user) return;
    const idx = AVATAR_PRESETS.findIndex((c) => c.gradient[0] === user.avatar?.gradient?.[0]);
    const remoteUrl = user.avatar?.url ?? "";
    setHadRemoteAvatar(Boolean(remoteUrl));
    reset({
      name: user.name ?? "",
      bio: user.bio ?? "",
      gender: user.gender ?? "保密",
      region: user.region ?? "",
      coverIndex: idx >= 0 ? idx : 0,
      customCoverDataUrl: remoteUrl || undefined,
    });
  }, [user, reset]);

  /** 选图：uploadConfig 前端先拦（省一次往返），FileReader dataURL 即时预览 + File 留存 */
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
      setAvatarFile(file);
    };
    reader.onerror = () => toast.show("图片读取失败，请重试或选择预设头像", "error");
    reader.readAsDataURL(file);
  };

  const onPickCover = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      toast.show("封面需要图片文件", "error");
      return;
    }
    if (file.size > uploadConfig.maxBytes) {
      toast.show(`封面不能超过 ${Math.round(uploadConfig.maxBytes / 1024 / 1024)}MB`, "error");
      return;
    }
    setCoverCleared(false);
    setCoverFile(file);
    const reader = new FileReader();
    reader.onload = () => setCoverPreview(String(reader.result ?? ""));
    reader.onerror = () => toast.show("封面读取失败，请重试", "error");
    reader.readAsDataURL(file);
  };

  const onSubmit = handleSubmit(async (data) => {
    if (busy) return;
    setBusy(true);
    try {
      const preset = AVATAR_PRESETS[data.coverIndex % AVATAR_PRESETS.length];
      // 预设轨 且 原有远程真图 且 本次未选新图 → 显式清 avatar 文件字段
      const clearAvatar = hadRemoteAvatar && !avatarFile && !data.customCoverDataUrl;
      await updateMyProfile({
        name: data.name,
        bio: data.bio,
        gender: data.gender,
        region: data.region,
        avatarStyle: preset, // 真图轨也随行提交：图裂/删图后的兜底渐变
        clearAvatar,
      });
      /* B3 部分成功语义：文字已落库后头像失败 → 明确告知哪部分生效，留在本页可单重试头像 */
      let avatarFailed = false;
      if (avatarFile) {
        try {
          await uploadUserAvatar(avatarFile);
        } catch {
          avatarFailed = true;
        }
      }
      /* 封面与头像各自独立：任一失败都只影响自己，文字资料始终已保存 */
      let coverFailed = false;
      try {
        if (coverFile) await uploadUserCover(coverFile);
        else if (coverCleared) await clearUserCover();
      } catch {
        coverFailed = true;
      }
      if (avatarFailed || coverFailed) {
        const which = [avatarFailed ? "头像" : "", coverFailed ? "封面" : ""].filter(Boolean).join("与");
        toast.show(`文字资料已保存，但${which}上传失败——可重新选择后再保存一次`, "error");
      } else {
        toast.show("资料已保存", "success");
      }
      await refresh(); // useAuth 重载兜底（API 层已 authRefresh，顶栏/「我」页即时反映）
      if (!avatarFailed && !coverFailed) router.push("/me");
    } catch (err) {
      // 敏感词 400 / 网络错误原样可见（ClientResponseError.message = 服务端中文消息）
      toast.show(err instanceof Error ? err.message : "保存失败，请稍后重试", "error");
    } finally {
      setBusy(false);
    }
  });

  return (
    <>
      <TopBar title="编辑资料" showBack backHref="/me" />
      <div className="lm-page lm-col" style={{ gap: 16, maxWidth: 640 }}>
        {loggedOut ? (
          <LoginPrompt title="登录后编辑资料" />
        ) : !ready ? (
          <SkeletonRows count={4} />
        ) : !user ? (
          <ErrorBox desc="个人资料加载失败" onRetry={() => void refresh()} />
        ) : (
          <form className="lm-col" style={{ gap: 16 }} onSubmit={onSubmit} noValidate>
            {/* 头像双轨：真图上传 / 预设渐变+emoji（CoverPicker 复用） */}
            <CoverPicker
              coverIndex={coverIndex}
              customCoverDataUrl={customCoverDataUrl}
              presets={AVATAR_PRESETS}
              label="头像（上传照片或选择预设）"
              onSelectPreset={(i) => setValue("coverIndex", i)}
              onPickPhoto={onPickPhoto}
              onClearCustom={() => {
                setValue("customCoverDataUrl", undefined);
                setAvatarFile(null);
              }}
            />

            {/* 主页封面（迁移 1797600000）：公开主页与公开展柜顶部的背景图，自己选图 */}
            <div className="lm-col" style={{ gap: 8 }}>
              <span className="lm-field__label">主页封面</span>
              <div className="lm-cover-picker">
                {coverPreview || (user.coverUrl && !coverCleared) ? (
                  // 预览用 dataURL 或已有远程直链，两个来源都直接喂 <img>
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={coverPreview || user.coverUrl || ""}
                    alt="主页封面预览"
                    className="lm-cover-picker__preview"
                  />
                ) : (
                  <div className="lm-cover-picker__empty">还没有封面，选一张图作为主页背景</div>
                )}
                <div className="lm-row" style={{ gap: 8 }}>
                  <label className="lm-btn lm-btn--secondary lm-btn--sm" style={{ position: "relative", overflow: "hidden" }}>
                    {coverPreview || (user.coverUrl && !coverCleared) ? "更换封面" : "选择封面"}
                    <input
                      type="file"
                      accept={uploadConfig.mimeTypes.join(",")}
                      onChange={onPickCover}
                      aria-label="上传主页封面"
                      style={{ position: "absolute", inset: 0, opacity: 0, cursor: "pointer" }}
                    />
                  </label>
                  {coverFile || (user.coverUrl && !coverCleared) ? (
                    <button
                      type="button"
                      className="lm-btn lm-btn--secondary lm-btn--sm"
                      onClick={() => {
                        setCoverFile(null);
                        setCoverPreview("");
                        setCoverCleared(true);
                      }}
                    >
                      移除封面
                    </button>
                  ) : null}
                </div>
              </div>
              <span className="lm-meta">封面会显示在公开主页和你公开展柜的顶部；不设则保持纯白头部。</span>
            </div>

            {/* 昵称 */}
            <div className="lm-col" style={{ gap: 4 }}>
              <label className="lm-field__label" htmlFor="pf-name">
                昵称
              </label>
              <input
                id="pf-name"
                className={`lm-input ${errors.name ? "lm-input--error" : ""}`}
                placeholder="1-30 字"
                maxLength={30}
                aria-invalid={Boolean(errors.name)}
                {...register("name")}
              />
              {errors.name ? <span className="lm-field__error">{errors.name.message}</span> : null}
            </div>

            {/* LEMO号只读行（D4：handle 永久稳定不可改，注册后锁定） */}
            <div className="lm-col" style={{ gap: 4 }}>
              <span className="lm-field__label">LEMO号</span>
              <span className="lm-meta">
                {user.handle || "（未设置）"} · 永久句柄不可修改，你的主页链接与 @提及都依赖它
              </span>
            </div>

            {/* 签名 */}
            <div className="lm-col" style={{ gap: 4 }}>
              <label className="lm-field__label" htmlFor="pf-bio">
                签名
              </label>
              <textarea
                id="pf-bio"
                className={`lm-textarea ${errors.bio ? "lm-input--error" : ""}`}
                rows={3}
                maxLength={100}
                placeholder="简介（选填）"
                aria-invalid={Boolean(errors.bio)}
                {...register("bio")}
              />
              <div className="lm-row" style={{ justifyContent: "space-between", alignItems: "center" }}>
                {errors.bio ? <span className="lm-field__error">{errors.bio.message}</span> : <span />}
                <span className="lm-meta">{bio.length}/100</span>
              </div>
            </div>

            {/* 性别三选（config.genderOptions，UI 不硬编码枚举——§四 站6） */}
            <div className="lm-col" style={{ gap: 4 }}>
              <span className="lm-field__label" id="pf-gender-label">
                性别
              </span>
              <div className="lm-row" style={{ gap: 8 }} role="radiogroup" aria-labelledby="pf-gender-label">
                {genderOptions.map((g) => (
                  <button
                    key={g}
                    type="button"
                    role="radio"
                    aria-checked={gender === g}
                    className={`lm-btn lm-btn--sm ${gender === g ? "lm-btn--primary" : "lm-btn--secondary"}`}
                    onClick={() => setValue("gender", g)}
                  >
                    {g}
                  </button>
                ))}
              </div>
            </div>

            {/* 地区 */}
            <div className="lm-col" style={{ gap: 4 }}>
              <label className="lm-field__label" htmlFor="pf-region">
                地区
              </label>
              <input
                id="pf-region"
                className={`lm-input ${errors.region ? "lm-input--error" : ""}`}
                placeholder="如：北京（选填）"
                maxLength={30}
                aria-invalid={Boolean(errors.region)}
                {...register("region")}
              />
              {errors.region ? <span className="lm-field__error">{errors.region.message}</span> : null}
            </div>

            {/* id 供 CDP 精确定位（页面存在 TopNav 搜索框的 type=submit 按钮，全局选择器会误抓） */}
            <Button id="pf-save" type="submit" variant="primary" block disabled={busy}>
              {busy ? "保存中…" : "保存"}
            </Button>
          </form>
        )}
      </div>
    </>
  );
}
