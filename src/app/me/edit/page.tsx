"use client";

import { confirmAction } from "@/components/ui/ActionDialog";
import ChoiceMenu from "@/components/ui/ChoiceMenu";
import { zodResolver } from "@hookform/resolvers/zod";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { Controller, useForm } from "react-hook-form";
import Button from "@/components/ui/Button";
import Cover from "@/components/ui/Cover";
import { ErrorBox, SkeletonRows } from "@/components/ui/States";
import TopBar from "@/components/ui/TopBar";
import { useToast } from "@/components/ui/Toast";
import LoginPrompt from "@/features/auth/LoginPrompt";
import { useAuth } from "@/features/auth/useAuth";
import { clearUserCover, saveUserAvatarPreset, updateMyProfile, uploadUserAvatar, uploadUserCover } from "@/lib/api";
import { genderOptions, uploadConfig } from "@/lib/config";
import { PROFILE_DEFAULT, profileFormSchema, type ProfileFormValues } from "@/lib/formSchemas";
import type { CoverStyle, User } from "@/lib/types";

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

type AvatarChange = { file: File } | { preset: number } | null;
type CoverChange = File | "remove" | null;
type Focus = [number, number];
const CENTER: Focus = [50, 50];
const EXIT_STATE = "lemoProfileEditPending";
const EXIT_MESSAGE = "资料有未保存的修改，确定离开吗？";

function profileValues(user: User): ProfileFormValues {
  return {
    ...PROFILE_DEFAULT,
    name: user.name ?? "",
    bio: user.bio ?? "",
    region: user.region ?? "",
    gender: user.gender ?? "保密",
  };
}

function usePhotoPreview(file: File | null) {
  const [preview, setPreview] = useState("");
  useEffect(() => {
    if (!file) {
      setPreview("");
      return;
    }
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);
  return preview;
}

async function cropAvatar(src: string, focus: Focus): Promise<File> {
  const image = new Image();
  image.src = src;
  await image.decode();
  const { naturalWidth: width, naturalHeight: height } = image;
  const size = Math.min(width, height);
  if (!size) throw new Error("无法读取图片");
  const canvas = document.createElement("canvas");
  canvas.width = Math.min(size, 512);
  canvas.height = canvas.width;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("无法裁切图片");
  const x = (width - size) * focus[0] / 100;
  const y = (height - size) * focus[1] / 100;
  ctx.drawImage(image, x, y, size, size, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
  if (!blob) throw new Error("无法导出图片");
  return new File([blob], "avatar-crop.png", { type: "image/png" });
}

export default function ProfileEditPage() {
  const { user, loggedOut, ready, isRemote, refresh } = useAuth();
  if (ready && !loggedOut && isRemote && user) return <ProfileEditor key={user.id} user={user} />;
  return (
    <>
      <TopBar title="编辑资料" showBack backHref="/me" immersive />
      <div className="lm-page lm-profile-edit">
        {loggedOut ? <LoginPrompt title="登录后编辑资料" /> : !ready ? <SkeletonRows count={4} /> : (
          <ErrorBox desc="个人资料加载失败，请检查网络后重试。" onRetry={() => void refresh()} />
        )}
      </div>
    </>
  );
}

function ProfileEditor({ user }: { user: User }) {
  const router = useRouter();
  const { show: toast } = useToast();
  const [savedAvatar, setSavedAvatar] = useState(user.avatar ?? AVATAR_PRESETS[0]);
  const [savedCover, setSavedCover] = useState(user.coverUrl ?? "");
  const [avatar, setAvatar] = useState<AvatarChange>(null);
  const [cover, setCover] = useState<CoverChange>(null);
  const [focus, setFocus] = useState<Focus>(CENTER);
  const [cropOpen, setCropOpen] = useState(false);
  const [cropping, setCropping] = useState(false);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState("");
  const busy = useRef(false);
  const backGuard = useRef(false);
  const allowLeave = useRef(false);
  const hasBackEntry = useRef(false);
  const avatarFile = avatar && "file" in avatar ? avatar.file : null;
  const avatarPreview = usePhotoPreview(avatarFile);
  const coverPreview = usePhotoPreview(cover === "remove" ? null : cover);
  const {
    register, handleSubmit, watch, reset, control,
    formState: { errors, isDirty },
  } = useForm<ProfileFormValues>({
    resolver: zodResolver(profileFormSchema),
    defaultValues: profileValues(user),
  });
  const dirty = isDirty || Boolean(avatar || cover);
  const photo = cover === "remove" ? "" : coverPreview || savedCover;
  const avatarStyle = avatar && "preset" in avatar ? AVATAR_PRESETS[avatar.preset] : savedAvatar;
  const bioLength = watch("bio").length;

  useEffect(() => {
    if (allowLeave.current) return;
    const history = window.history;
    const currentIsGuard = () => history.state?.[EXIT_STATE] === true;
    const addGuard = () => history.pushState({ ...history.state, [EXIT_STATE]: true }, "", window.location.href);
    if (!dirty && !saving) {
      backGuard.current = false;
      if (currentIsGuard()) history.back();
      return;
    }
    if (!currentIsGuard()) {
      hasBackEntry.current = history.length > 1;
      addGuard();
    }
    backGuard.current = true;
    const onHistoryBack = async () => {
      // 浏览器返回到同一编辑页时先确认，再决定恢复当前记录还是继续返回。
      if (!backGuard.current || currentIsGuard() || window.location.pathname !== "/me/edit") return;
      addGuard();
      if (busy.current || cropping || !await confirmAction("放弃修改", EXIT_MESSAGE)) return;
      backGuard.current = false;
      allowLeave.current = true;
      if (hasBackEntry.current) history.go(-2);
      else router.replace("/me");
    };
    const warn = (event: BeforeUnloadEvent) => {
      if (allowLeave.current) return;
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("popstate", onHistoryBack);
    window.addEventListener("beforeunload", warn);
    return () => {
      window.removeEventListener("popstate", onHistoryBack);
      window.removeEventListener("beforeunload", warn);
    };
  }, [dirty, saving, cropping, router]);

  function pickPhoto(event: React.ChangeEvent<HTMLInputElement>, target: "avatar" | "cover") {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (!file) return;
    if (!uploadConfig.mimeTypes.includes(file.type) || file.size > uploadConfig.maxBytes || file.size === 0) {
      toast("请选择有效的 JPG、PNG、GIF、WebP 或 AVIF 图片，大小不超过 5MB。", "error");
      return;
    }
    setFeedback("");
    if (target === "cover") setCover(file);
    else {
      setAvatar({ file });
      setFocus(CENTER);
      setCropOpen(false);
    }
  }

  async function applyCrop() {
    if (!avatarPreview || cropping) return;
    setCropping(true);
    try {
      setAvatar({ file: await cropAvatar(avatarPreview, focus) });
      setFocus(CENTER);
      setCropOpen(false);
    } catch {
      toast("裁切失败，已保留选择的原图。", "error");
    } finally {
      setCropping(false);
    }
  }

  async function save(values?: ProfileFormValues) {
    if (!dirty || busy.current || cropping || cropOpen) return;
    busy.current = true;
    setSaving(true);
    setFeedback("");
    const completed: string[] = [];
    const failed: string[] = [];
    try {
      if (values) {
        try {
          const saved = await updateMyProfile(values, user.id);
          reset(profileValues(saved));
          completed.push("文字资料");
        } catch (error) {
          setFeedback(error instanceof Error ? error.message : "文字资料保存失败，请重试。");
          return;
        }
      }

      if (avatar) {
        try {
          if ("file" in avatar) {
            const url = await uploadUserAvatar(avatar.file, user.id);
            setSavedAvatar((previous) => ({ ...previous, url }));
          } else {
            const preset = AVATAR_PRESETS[avatar.preset];
            const saved = await saveUserAvatarPreset(preset, user.id);
            setSavedAvatar(saved.avatar ?? preset);
          }
          setAvatar(null);
          setCropOpen(false);
          completed.push("头像");
        } catch {
          failed.push("头像");
        }
      }
      if (cover) {
        try {
          if (cover === "remove") await clearUserCover(user.id);
          setSavedCover(cover === "remove" ? "" : await uploadUserCover(cover, user.id));
          setCover(null);
          completed.push("主页封面");
        } catch {
          failed.push("主页封面");
        }
      }
      if (failed.length) {
        const savedText = completed.length ? completed.join("、") + "已保存。" : "";
        setFeedback(savedText + failed.join("、") + "保存失败，已保留待保存的改动，可再次保存。");
        return;
      }
      toast("资料已保存，待审修改通过后公开", "success");
      allowLeave.current = true;
      if (backGuard.current && window.history.state?.[EXIT_STATE]) {
        backGuard.current = false;
        window.addEventListener("popstate", () => router.push("/me"), { once: true });
        window.history.back();
      } else router.push("/me");
    } finally {
      setSaving(false);
      busy.current = false;
    }
  }

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isDirty) void handleSubmit(save)(event);
    else void save();
  }

  return (
    <>
      <TopBar title="编辑资料" showBack backHref="/me" immersive
        canGoBack={async () => !busy.current && !cropping && (backGuard.current || !dirty || await confirmAction("放弃修改", EXIT_MESSAGE))}>
        <Button id="pf-save" type="submit" form="profile-edit-form" loading={saving} disabled={!dirty || cropping || cropOpen}>保存</Button>
      </TopBar>
      <form id="profile-edit-form" className="lm-page lm-profile-edit" onSubmit={onSubmit} noValidate>
        {feedback ? <p className="lm-profile-edit__feedback" role="alert">{feedback}</p> : null}
        <fieldset className="lm-profile-edit__body" disabled={saving || cropping}>
          <legend className="lm-sr-only">个人资料</legend>
          <section className="lm-profile-edit__avatar" aria-label="头像">
            <div className="lm-profile-edit__portrait">
              {avatarPreview ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={avatarPreview} alt="头像预览" style={{ objectPosition: focus[0] + "% " + focus[1] + "%" }} />
              ) : <Cover cover={avatarStyle} ratio="1-1" artSize={38} />}
            </div>
            <label className="lm-btn lm-btn--soft lm-profile-edit__file">
              更换头像
              <input type="file" aria-label="更换头像" accept={uploadConfig.mimeTypes.join(",")} onChange={(event) => pickPhoto(event, "avatar")} />
            </label>
            <div className="lm-profile-edit__media-actions">
              {avatarFile && avatarFile.type !== "image/gif" && !cropOpen ? (
                <Button type="button" variant="secondary" onClick={() => setCropOpen(true)}>裁切头像</Button>
              ) : null}
              {avatar ? <Button type="button" variant="secondary" onClick={() => {
                setAvatar(null);
                setCropOpen(false);
                setFocus(CENTER);
              }}>撤销更换</Button> : null}
            </div>
            {cropOpen ? (
              <div className="lm-profile-edit__crop" role="group" aria-label="裁切头像">
                {(["水平位置", "垂直位置"] as const).map((label, axis) => (
                  <label key={label}>{label}
                    <input type="range" min="0" max="100" value={focus[axis]} onChange={(event) => {
                      const next: Focus = [...focus];
                      next[axis] = Number(event.target.value);
                      setFocus(next);
                    }} />
                  </label>
                ))}
                <div className="lm-profile-edit__media-actions">
                  <Button type="button" onClick={() => void applyCrop()}>应用裁切</Button>
                  <Button type="button" variant="secondary" onClick={() => { setCropOpen(false); setFocus(CENTER); }}>取消裁切</Button>
                </div>
              </div>
            ) : null}
            <details className="lm-profile-edit__presets">
              <summary>使用预设头像</summary>
              <div>
                {AVATAR_PRESETS.map((preset, index) => (
                  <button key={preset.gradient[0]} type="button" aria-label={"预设头像 " + (index + 1)}
                    aria-pressed={!avatarFile && avatarStyle.gradient?.[0] === preset.gradient[0] && !avatarStyle.url}
                    onClick={() => { setAvatar({ preset: index }); setCropOpen(false); setFocus(CENTER); }}>
                    <Cover cover={preset} ratio="1-1" artSize={20} />
                  </button>
                ))}
              </div>
            </details>
          </section>

          <fieldset className="lm-profile-edit__group">
            <legend>基本资料</legend>
            <label className="lm-profile-edit__field" htmlFor="pf-name">
              <span className="lm-field__label">昵称</span>
              <input id="pf-name" className="lm-input" maxLength={30} aria-invalid={Boolean(errors.name)}
                aria-describedby={errors.name ? "pf-name-error" : undefined} {...register("name")} />
              {errors.name ? <span className="lm-field__error" id="pf-name-error">{errors.name.message}</span> : null}
            </label>
            <div className="lm-profile-edit__field">
              <label className="lm-field__label" htmlFor="pf-handle">LEMO 号</label>
              <input className="lm-input" id="pf-handle" value={user.handle || ""} placeholder="未设置" readOnly aria-describedby="pf-handle-hint" />
              <span id="pf-handle-hint" className="lm-meta">注册后固定，用于主页链接和 @ 提及。</span>
            </div>
            <label className="lm-profile-edit__field" htmlFor="pf-bio">
              <span className="lm-field__label">个人简介</span>
              <textarea id="pf-bio" className="lm-textarea" rows={3} maxLength={100} placeholder="选填"
                aria-invalid={Boolean(errors.bio)} aria-describedby={errors.bio ? "pf-bio-error" : undefined} {...register("bio")} />
              <span className="lm-profile-edit__count">
                {errors.bio ? <span className="lm-field__error" id="pf-bio-error">{errors.bio.message}</span> : null}
                <span className="lm-meta">{bioLength}/100</span>
              </span>
            </label>
          </fieldset>

          <fieldset className="lm-profile-edit__group">
            <legend>地区与隐私</legend>
            <label className="lm-profile-edit__field" htmlFor="pf-region">
              <span className="lm-field__label">地区</span>
              <input id="pf-region" className="lm-input" maxLength={30} placeholder="选填"
                aria-invalid={Boolean(errors.region)} aria-describedby={errors.region ? "pf-region-error" : undefined} {...register("region")} />
              {errors.region ? <span className="lm-field__error" id="pf-region-error">{errors.region.message}</span> : null}
            </label>
            <label className="lm-profile-edit__field" htmlFor="pf-gender">
              <span className="lm-field__label">性别</span>
              <Controller control={control} name="gender" render={({field}) => (
                <ChoiceMenu id="pf-gender" label="性别" value={field.value} options={genderOptions}
                  errorId={errors.gender ? "pf-gender-error" : undefined} onChange={field.onChange} onBlur={field.onBlur} />
              )} />
              {errors.gender ? <span className="lm-field__error" id="pf-gender-error">{errors.gender.message}</span> : null}
            </label>
          </fieldset>

          <fieldset className="lm-profile-edit__group">
            <legend>主页封面</legend>
            <div className="lm-cover-picker">
              {photo ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={photo} alt="主页封面预览" className="lm-cover-picker__preview" />
              ) : <div className="lm-cover-picker__empty">未设置封面</div>}
              <div className="lm-profile-edit__media-actions">
                <label className="lm-btn lm-btn--secondary lm-profile-edit__file">
                  {photo ? "更换封面" : "选择封面"}
                  <input type="file" accept={uploadConfig.mimeTypes.join(",")} aria-label="上传主页封面" onChange={(event) => pickPhoto(event, "cover")} />
                </label>
                {photo ? <Button type="button" variant="secondary" onClick={() => setCover(savedCover ? "remove" : null)}>移除封面</Button> : null}
                {cover ? <Button type="button" variant="soft" onClick={() => setCover(null)}>撤销封面更改</Button> : null}
              </div>
              <p className="lm-meta">封面会显示在你的公开主页和公开展柜。</p>
            </div>
          </fieldset>
        </fieldset>
      </form>
    </>
  );
}
