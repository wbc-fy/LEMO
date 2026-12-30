"use client";

/** 笔记发布与编辑。图片由现有多图状态机维护，草稿分别保存到本机和服务器。 */
import { editorPictures } from "@/lib/api/privatePictures";
import { zodResolver } from "@hookform/resolvers/zod";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { blankRights, declaration, Declaration } from "@/features/copyright/Declaration";
import ToolOnlyNotice from "@/features/mascot/ToolOnlyNotice";
import { toolsOnly } from "@/lib/api/core/site-routing";
import { ensureSession, sessionUserId } from "@/lib/pocketbase";
import { sharedAccount } from "@/lib/api/core/site-routing";
import { Suspense, useEffect, useRef, useState } from "react";
import { useForm } from "react-hook-form";
import ChipRow from "@/components/ui/Chips";
import Button from "@/components/ui/Button";
import CoverFocusPicker from "@/components/ui/CoverFocusPicker";
import NoteBody from "@/components/post/NoteBody";
import Sheet from "@/components/ui/Sheet";
import PostGallery from "@/features/feed/PostGallery";
import { showUnsupported, unsupportedMessage } from "@/features/mascot/unsupported";
import { isArchivedForumPost } from "@/lib/edition";
import { noteArtCovers, noteArtNames, selectableCovers } from "@/lib/noteCovers";
import TopBar from "@/components/ui/TopBar";
import { useToast } from "@/components/ui/Toast";
import MultiPhotoPicker from "@/features/cabinet/MultiPhotoPicker";
import { usePhotoEditState } from "@/features/cabinet/usePhotoEditState";
import { clearPostDraft, currentOwnerId, dropServerDraft, getCurrentUser, getPostById, publishPost, savePost } from "@/lib/api";
import { usePublishDraft } from "@/features/publish/usePublishDraft";
import { usePendingPhotos } from "@/features/publish/usePendingPhotos";
import {
  LEGACY_COVERS, COVER_PRESETS, categoryOfTags, extractTags, mergeCategoryTags, postToForm,
} from "@/features/publish/draftModel";
import { featureFlags, forumEnabled, forumBoards, internationalEdition, postCategories, storageKeys, uploadConfig } from "@/lib/config";
import dynamic from "next/dynamic";
import { IconChevronRight } from "@/components/ui/Icons";
import { useKitRecords } from "@/features/modparts/KitSelector";
import { useTagNames } from "@/features/cabinet/CollectionTagLinks";
import entry from "@/features/cabinet/entry.module.css";
import { productTags } from "@/lib/collectionTags";
import { readSelection, selectionKeys } from "@/lib/siteTags";
import { PUBLISH_DEFAULT, publishFormSchema, type PublishFormValues } from "@/lib/formSchemas";
import type { Post } from "@/lib/types";
import { uid } from "@/lib/utils";
import { shouldSubmitOnEnter } from "@/lib/keyboard";

const TagPicker = dynamic(() => import("@/features/cabinet/CollectionTagPicker"), { loading: () => <p>加载中…</p> });

/** 发布目标：发现（广场精选流）或论坛各板块 */
const DEST_ITEMS = [
  { key: "发现", label: "发现（广场）" },
  ...forumBoards.map((b) => ({ key: b, label: b })),
];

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

  const {
    ownerId, isOwner, draftNotice, draftState, savingDraft, restoringDraft, attachDraft, flushLocalDraft, pushServerDraft,
    onUseLocalDraft, onDiscardDraft, onDiscardPendingSnapshot, pauseDraft, resumeDraft, hasPendingDraft, shadowDraftId,
  } = usePublishDraft({
    title, content, dest, category, coverIdx, kitId, siteTags, editId, postsReturn, reset, setCategory,
    editingReady: !internationalEdition || !editId || (original?.id === editId && original.status !== "pending"),
  });
  const {
    submitError, setSubmitError, pendingPhotos, setPendingPhotos, uploadStage, setUploadStage, retryingPhotos, retryPhotos,
  } = usePendingPhotos(ownerId, busyRef, finishTo);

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
      if (internationalEdition && found.status === "pending") {
        setLoadError("待审核的笔记暂时不能编辑，请返回我的笔记查看。");
        return;
      }
      if (isArchivedForumPost(found)) {
        showUnsupported();
        setLoadError(unsupportedMessage);
        return;
      }
      const previews = found.status && found.status !== "published" && found.photos
        ? await editorPictures(found.photos, pictures.signal) : found.photos;
      if (cancelled) return;
      if (!isOwner()) {
        setLoadError("账号已切换，请重新打开发布页。");
        return;
      }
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
      attachDraft(found);
    })();
    return () => {
      cancelled = true;
      pictures.abort();
    };
    // 照片状态变化不能重新载入原文。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editId, reset, attachDraft, isOwner]);

  const onPublish = handleSubmit(async (data) => {
    if (busyRef.current || pendingPhotos || hasPendingDraft() || (isEdit && original?.id !== editId)) return;
    const rightsPayload=data.dest==="发现"?declaration(rights):undefined;
    if(data.dest==="发现"&&!rightsPayload){setSubmitError("请选择创作来源、填写许可依据并确认授权。");return;}
    setSubmitError("");
    /* 人机闸门已于 2026-10-24 摘掉（只留注册一处）：发帖前置=必须登录 + 拉黑/封禁由
       pb_hooks moderation 在服务端拦，风险面不在这里 */
    busyRef.current = true;
    /* 自动草稿（draft 且无退回原因）点「发布」= 另建一行 published + 删掉这条影子草稿。
       不把草稿行原地改成 published：moderation R6 只放行 draft→pending（防自恢复/
       跳过复审），服务端策略不为便利让路。被管理员退回的稿件（有 modNote）不在此列——
       它必须走「保存 → 草稿箱重新发布 → 待审」那条复审通道。 */
    const autoDraft = isEdit && original?.status === "draft" && !original?.modNote;
    let draftDone = false; // 提交真的落地了才永久停自动草稿；失败要让下一轮输入继续受保护
    try {
      await pauseDraft();
      if (!isOwner()) throw Error("账号已切换，请重新打开发布页。");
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
      if (!isOwner()) throw Error("账号已切换，请重新打开发布页。");
      const now = new Date().toISOString();
      if (!newPostIdRef.current) newPostIdRef.current = uid(internationalEdition ? "intl_post" : "local");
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
      const shadowId = autoDraft ? original?.id ?? "" : shadowDraftId();
      clearPostDraft(ownerId);
      draftDone = true;
      if (shadowId && isOwner()) {
        if (postsReturn) await dropServerDraft(shadowId);
        else void dropServerDraft(shadowId);
      }
      if (res.retryPhotos) {
        setPendingPhotos({
          retry: res.retryPhotos, successHref: postsReturn ?? "/", savedHref: "/posts/" + encodeURIComponent(post.id), published: !res.pending, pending: Boolean(res.pending),
        });
        return;
      }
      if (res.mode === "remote") toast.show(res.pending ? (internationalEdition ? "图文已保存，等待审核" : "提交成功，审核通过后自动公开") : "笔记已发布", "success");
      else toast.show("文字已暂存本机，仅在本设备可见", "info");
      finishTo(postsReturn ?? "/");
    } catch (err) {
      // 发布被拒（敏感词/规则）或编辑保存失败：保留填写内容，toast 服务端原因（规范 §04.2 错误态约束）
      setSubmitError(err instanceof Error ? err.message : "保存失败，请重试");
    } finally {
      busyRef.current = false;
      setUploadStage("");
      // 没落地就恢复自动草稿：用户接着改的东西仍然需要那层兜底
      if (!draftDone) resumeDraft();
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

  const editLoading = restoringDraft || (isEdit && original?.id !== editId);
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
          <Button type="button" variant="danger" onClick={() => { closePanel(); onDiscardDraft(); }}>确认丢弃</Button>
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
  return toolsOnly ? <ToolOnlyNotice /> : <PublishEntry />;
}

function PublishEntry() {
  // 草稿归属在表单首次挂载时锁定。共享账号刷新进入时，等两端验票完成再挂载。
  const [owner, setOwner] = useState<string | null>();
  useEffect(() => {
    if (!sharedAccount) return;
    let live = true;
    void ensureSession().catch(() => null).then(id => {
      if (live) setOwner(id);
    });
    return () => { live = false; };
  }, []);
  if (sharedAccount) {
    if (owner === undefined) return <p role="status">正在确认登录状态…</p>;
    if (!owner || owner !== sessionUserId()) return <p role="alert">请从原站重新登录后再发布。</p>;
  }
  return (
    <Suspense fallback={null}>
      <PublishForm />
    </Suspense>
  );
}
