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
import { useEffect, useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { ErrorBox, SkeletonRows } from "@/components/ui/States";
import TopBar from "@/components/ui/TopBar";
import { useToast } from "@/components/ui/Toast";
import LoginPrompt from "@/features/auth/LoginPrompt";
import { useAuth } from "@/features/auth/useAuth";
import Cover from "@/components/ui/Cover";
import { updateMyProfile, uploadUserAvatar } from "@/lib/api";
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

async function cropAvatar(file: File, x: number, y: number): Promise<File> {
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const side = Math.min(image.naturalWidth, image.naturalHeight);
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = Math.min(512, side);
    const context = canvas.getContext("2d");
    if (!context || !side) throw new Error("图片无法裁切");
    context.drawImage(image, (image.naturalWidth - side) * x / 100, (image.naturalHeight - side) * y / 100,
      side, side, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob((output) =>
      output ? resolve(output) : reject(new Error("头像裁切失败")), "image/webp", 0.9));
    return new File([blob], blob.type === "image/png" ? "avatar.png" : "avatar.webp", { type: blob.type });
  } finally {
    URL.revokeObjectURL(url);
  }
}

export default function ProfileEditPage() {
  const router = useRouter();
  const toast = useToast();
  const { user, loggedOut, ready, refresh } = useAuth();
  const [avatarFile, setAvatarFile] = useState<File | null>(null);
  const [originalAvatar, setOriginalAvatar] = useState<CoverStyle>();
  const [crop, setCrop] = useState<[number, number]>([50, 50]);
  const [changedPreset, setChangedPreset] = useState(false);
  const [busy, setBusy] = useState(false);
  const [reading, setReading] = useState(false);
  const [uploadError, setUploadError] = useState(false);
  const loadedUser = useRef("");
  const submission = useRef(false);
  const latestRead = useRef(0);
  const input = useRef<HTMLInputElement>(null);
  const {
    register, handleSubmit, setValue, watch, reset,
    formState: { errors, isDirty },
  } = useForm<ProfileFormValues>({
    resolver: zodResolver(profileFormSchema),
    defaultValues: PROFILE_DEFAULT,
  });

  const coverIndex = watch("coverIndex");
  const customCoverDataUrl = watch("customCoverDataUrl");
  const bio = watch("bio") ?? "";
  const dirty = isDirty || changedPreset || Boolean(avatarFile);

  useEffect(() => {
    if (!user || user.id === loadedUser.current) return;
    loadedUser.current = user.id;
    latestRead.current++;
    setReading(false);
    setAvatarFile(null);
    setChangedPreset(false);
    setOriginalAvatar(user.avatar);
    reset({
      name: user.name ?? "",
      bio: user.bio ?? "",
      gender: user.gender ?? "保密",
      region: user.region ?? "",
      coverIndex: Math.max(0, AVATAR_PRESETS.findIndex((item) => item.gradient[0] === user.avatar?.gradient?.[0])),
      customCoverDataUrl: user.avatar?.url || undefined,
    });
  }, [user, reset]);

  useEffect(() => {
    if (!dirty) return;
    const confirmUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", confirmUnload);
    return () => window.removeEventListener("beforeunload", confirmUnload);
  }, [dirty]);

  const pickPhoto = (file?: File) => {
    if (!file) return;
    if (!uploadConfig.mimeTypes.includes(file.type)) {
      toast.show("只支持 JPG / PNG / GIF / WebP / AVIF 图片", "error");
      return;
    }
    if (file.size > uploadConfig.maxBytes) {
      toast.show("图片超过 5MB，请压缩后再上传", "error");
      return;
    }
    const token = ++latestRead.current;
    const reader = new FileReader();
    setReading(true);
    reader.onload = () => {
      if (token !== latestRead.current) return;
      setValue("customCoverDataUrl", String(reader.result ?? ""), { shouldDirty: true });
      setAvatarFile(file);
      setCrop([50, 50]);
      setUploadError(false);
      setReading(false);
    };
    reader.onerror = () => {
      if (token !== latestRead.current) return;
      setReading(false);
      toast.show("图片读取失败，请重试或选择预设头像", "error");
    };
    reader.readAsDataURL(file);
  };

  const choosePreset = (index: number) => {
    latestRead.current++;
    setReading(false);
    setChangedPreset(true);
    setValue("coverIndex", index, { shouldDirty: true });
    setValue("customCoverDataUrl", undefined, { shouldDirty: true });
    setAvatarFile(null);
    setUploadError(false);
  };

  const onSubmit = handleSubmit(async (data) => {
    if (submission.current || reading) return;
    submission.current = true;
    setBusy(true);
    setUploadError(false);
    try {
      const preset = AVATAR_PRESETS[data.coverIndex % AVATAR_PRESETS.length];
      const { url: _url, photo: _photo, ...existingStyle } = originalAvatar ?? preset;
      await updateMyProfile({
        name: data.name,
        bio: data.bio,
        gender: data.gender,
        region: data.region,
        avatarStyle: changedPreset ? preset : existingStyle,
        clearAvatar: Boolean(originalAvatar?.url) && changedPreset && !avatarFile && !data.customCoverDataUrl,
      });
      if (avatarFile) {
        try {
          const next = crop[0] === 50 && crop[1] === 50 ? avatarFile : await cropAvatar(avatarFile, ...crop);
          await uploadUserAvatar(next);
        } catch {
          reset(data);
          setUploadError(true);
          toast.show("文字资料已保存，头像上传失败。可保留这张图片重试。", "error");
          return;
        }
      }
      reset(data);
      setAvatarFile(null);
      setChangedPreset(false);
      toast.show("资料已保存", "success");
      await refresh();
      router.push("/me");
    } catch (err) {
      toast.show(err instanceof Error ? err.message : "保存失败，请稍后重试", "error");
    } finally {
      submission.current = false;
      setBusy(false);
    }
  });

  const formReady = Boolean(user && ready && !loggedOut);
  const preview = {
    ...(changedPreset ? AVATAR_PRESETS[coverIndex] : originalAvatar) ?? AVATAR_PRESETS[0],
    url: customCoverDataUrl,
    focus: crop,
  };

  return (
    <>
      <TopBar title="编辑资料" showBack backHref="/me" beforeBack={() => !busy && (!dirty || window.confirm("资料尚未保存，确定离开？"))}>
        {formReady ? (
          <button id="pf-save" type="submit" form="lm-profile-edit" className="lm-v31-text-action lm-v31-save"
            disabled={busy || reading}>{busy ? "保存中…" : "保存"}</button>
        ) : null}
      </TopBar>
      <div className="lm-page lm-task lm-v31-account-list">
        {loggedOut ? <LoginPrompt title="登录后编辑资料" /> : !ready ? <SkeletonRows count={4} />
          : !user ? <ErrorBox desc="个人资料加载失败" onRetry={() => void refresh()} /> : (
            <form id="lm-profile-edit" onSubmit={onSubmit} noValidate>
              <fieldset className="lm-v31-profile-form" disabled={busy}>
                <div className="lm-v31-profile-form__avatar">
                  <span className="lm-v31-profile-avatar"><Cover cover={preview} ratio="1-1" artSize={38} /></span>
                  <button type="button" className="lm-v31-text-action" onClick={() => input.current?.click()}>更换头像</button>
                  <input ref={input} type="file" accept="image/*" className="lm-sr-only" tabIndex={-1} aria-label="选择头像图片"
                    onChange={(event) => { pickPhoto(event.currentTarget.files?.[0]); event.currentTarget.value = ""; }} />
                  <details className="lm-v31-preset">
                    <summary>选择预设头像</summary>
                    <div className="lm-v31-preset__grid">
                      {AVATAR_PRESETS.map((preset, index) => (
                        <button type="button" key={preset.emoji} aria-label={`选择预设头像 ${index + 1}`}
                          aria-pressed={!customCoverDataUrl && coverIndex === index} onClick={() => choosePreset(index)}>
                          <Cover cover={preset} ratio="1-1" artSize={22} />
                        </button>
                      ))}
                    </div>
                  </details>
                  {avatarFile && avatarFile.type !== "image/gif" ? (
                    <details className="lm-v31-preset">
                      <summary>调整头像裁切</summary>
                      <label>横向 <input type="range" min={0} max={100} value={crop[0]} onChange={(event) => setCrop([Number(event.target.value), crop[1]])} /></label>
                      <label>纵向 <input type="range" min={0} max={100} value={crop[1]} onChange={(event) => setCrop([crop[0], Number(event.target.value)])} /></label>
                    </details>
                  ) : null}
                  {uploadError ? <p role="alert" className="lm-field__error">文字资料已保存，头像上传失败。再次保存可重试选中的图片。</p> : null}
                </div>

                <div className="lm-field">
                  <label className="lm-field__label" htmlFor="pf-name">昵称</label>
                  <input id="pf-name" className="lm-input" maxLength={30} aria-invalid={Boolean(errors.name)} {...register("name")} />
                  {errors.name ? <span className="lm-field__error">{errors.name.message}</span> : null}
                </div>
                <div className="lm-field">
                  <label className="lm-field__label" htmlFor="pf-handle">LEMO 号</label>
                  <input id="pf-handle" className="lm-input" value={user.handle} readOnly aria-describedby="pf-handle-hint" />
                  <span id="pf-handle-hint" className="lm-sr-only">LEMO 号用于主页链接与提及，注册后不可修改。</span>
                </div>
                <div className="lm-field">
                  <label className="lm-field__label" htmlFor="pf-bio">个人简介</label>
                  <textarea id="pf-bio" className="lm-textarea" rows={3} maxLength={100} placeholder="选填"
                    aria-invalid={Boolean(errors.bio)} {...register("bio")} />
                  <div className="lm-row--between"><span className="lm-field__error">{errors.bio?.message}</span><span className="lm-meta">{bio.length}/100</span></div>
                </div>
                <div className="lm-v31-profile-form__options">
                  <div className="lm-v31-profile-option">
                    <label htmlFor="pf-region">地区<span className="lm-meta">选填</span></label>
                    <input id="pf-region" className="lm-input" placeholder="未设置" maxLength={30}
                      aria-invalid={Boolean(errors.region)} {...register("region")} />
                    {errors.region ? <span className="lm-field__error">{errors.region.message}</span> : null}
                  </div>
                  <div className="lm-v31-profile-option">
                    <label htmlFor="pf-gender">性别<span className="lm-meta">可设为保密</span></label>
                    <select id="pf-gender" className="lm-input" {...register("gender")}>
                      {genderOptions.map((gender) => <option key={gender} value={gender}>{gender}</option>)}
                    </select>
                  </div>
                </div>
                <p className="lm-v31-notice">资料保存以服务器确认结果为准。</p>
              </fieldset>
            </form>
          )}
      </div>
    </>
  );
}
