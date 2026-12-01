"use client";

/**
 * 设计师上传改件（路由 /publish/mod-part，M1-e）
 *
 * 流程（顺序即失败代价，见 src/lib/api/modparts.ts 写路径头注）：
 *   选文件 → 索取直传票据 → 浏览器直传 OSS → 建 mod_parts 草稿（含适配自填文本）→ 效果图
 *
 * 三件刻意的设计：
 * 1. 图文可直接发布；新建带模型的作品先登记为草稿，可以接着摆位。
 *    已有图文补模型更新原行，保留作品状态与链接。
 * 2. **权属声明 + 被盗风险三句必须显式勾选**（决策 4）。默认不勾，勾了才能提交。
 * 3. **授权三档默认「仅在线体验」**（D1），且把"别人能拿到什么"写在标签下面——
 *    选到原始档等于把文件交给公众下载，措辞不能含糊。
 *
 * 效果图在本页预览；模型直传、建草稿和挂图分别确认，重试复用已经成功的步骤。
 *
 * 两道入口闸门（都不是可选装饰）：
 *   - **未登录不给表单**：否则匿名用户可以选完 30MB 文件、填完全部字段、勾完声明，
 *     点提交才吃到"请先登录"——把鉴权失败推迟到用户付出最多之后。判定用
 *     persistedUserId()（直读 localStorage，首挂载即有值），不能在渲染期同步读
 *     pb().authStore：本页是静态预渲染，SSR 会把"未登录"烘进 HTML（/me/parts 实测过）。
 *   - **featureFlags.modPartsUpload=false 不给表单**：config.ts 对这个开关的承诺是
 *     "签发路由恒 503、上传表单不再出现"。只翻路由那一处等于承诺是假的——入口还在、
 *     表单还在，用户填完才吃 503。开关的两半必须都在代码里生效。
 */
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import Button from "@/components/ui/Button";
import ChipRow from "@/components/ui/Chips";
import CoverFocusPicker from "@/components/ui/CoverFocusPicker";
import { IconChevronRight, IconClose, IconPackage, IconPlus, IconShop } from "@/components/ui/Icons";
import { DisplayModeField } from "@/features/modparts/displayBodies";
import TopBar from "@/components/ui/TopBar";
import { EmptyState } from "@/components/ui/States";
import { useToast } from "@/components/ui/Toast";
import {
  attachModPartPhotos,
  createModPartDraft,
  getKits,
  getMyModPart,
  listShopsByOwner,
  putGlbToOss,
  requestGlbTicket,
  setModPartStatus,
  syncModPartKits,
  updateModPartFields,
  updateModPartPhotos,
} from "@/lib/api/modparts";
import { featureFlags, modGlbConfig, modPartCategories, modPartLicenseMeta, shopPlatformMeta, uploadConfig } from "@/lib/config";
import { persistedUserId } from "@/lib/pocketbase";
import { cn } from "@/lib/utils";
import type { DesignerShop, Kit, ModDisplayBody, ModPart, ModPartLicense, ModelPhoto } from "@/lib/types";

/** 与迁移 1793600000 的 effectPhotos.maxSelect=6 两处同步（抬上限=追加新迁移 + 这里） */
const MAX_EFFECT_PHOTOS = 6;
const MB = 1024 * 1024;

const LICENSE_ITEMS = (Object.keys(modPartLicenseMeta) as ModPartLicense[]).map((k) => ({
  key: k,
  label: modPartLicenseMeta[k].label,
}));

const CATEGORY_ITEMS = [
  { key: "", label: "不选" },
  ...modPartCategories.filter((c) => c !== "全部").map((c) => ({ key: c, label: c })),
];

export default function ModPartUploadPage() {
  const router = useRouter();
  const { show: toast } = useToast();

  const [glb, setGlb] = useState<File | null>(null);
  const [photos, setPhotos] = useState<File[]>([]);
  const [title, setTitle] = useState("");
  const [intro, setIntro] = useState("");
  const [category, setCategory] = useState("");
  const [displayBody, setDisplayBody] = useState<ModDisplayBody | "">("none");
  const [license, setLicense] = useState<ModPartLicense>("online");
  const [fitText, setFitText] = useState("");
  /* B3：已收录机体多选（链接表真关联）；fitText 自填文本独立保留不动 */
  const [kitSel, setKitSel] = useState<string[]>([]);
  const [kitOptions, setKitOptions] = useState<Kit[]>([]);
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState("");
  const [failure, setFailure] = useState<{ message: string; detail: string } | null>(null);
  const [draftId, setDraftId] = useState("");
  const [photosSaved, setPhotosSaved] = useState(false);
  const [photoUrls, setPhotoUrls] = useState<string[]>([]);
  /* 续编模式复用原行 ID，在无模型的作品上可以补传模型。
     draftId 参数在 effect 里读 window.location（静态预渲染页不用 useSearchParams 免 Suspense）。 */
  const [editId, setEditId] = useState("");
  const [editRev, setEditRev] = useState(0);
  const [kept, setKept] = useState<ModelPhoto[]>([]);
  const [removed, setRemoved] = useState<string[]>([]);
  /* 首图取景（迁移 1796300000）：封面=kept 首图或新图首张；undefined=居中未调 */
  const [coverFocus, setCoverFocus] = useState<[number, number] | undefined>(undefined);
  const [editHasModel, setEditHasModel] = useState(false);
  const [editStatus, setEditStatus] = useState<ModPart["status"]>();
  const [shops, setShops] = useState<DesignerShop[] | null>(null);
  const [shopIds, setShopIds] = useState<string[] | undefined>(undefined);
  const [shopChanged, setShopChanged] = useState(false);
  const [editIssue, setEditIssue] = useState("");
  const [editLoading, setEditLoading] = useState(false);
  const attachedModelKey = useRef("");
  const uploadedKey = useRef("");
  const draftRecordId = useRef("");
  const submitting = useRef(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const photoInput = useRef<HTMLInputElement>(null);
  const modelFields = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const urls = photos.map((photo) => URL.createObjectURL(photo));
    setPhotoUrls(urls);
    return () => urls.forEach((url) => URL.revokeObjectURL(url));
  }, [photos]);
  /** null = 还没判过（SSR 与首帧）；true/false 只在客户端 effect 里落定。
   *  同 /me/parts：静态预渲染页不能在渲染期同步读 authStore。 */
  const [loggedIn, setLoggedIn] = useState<boolean | null>(null);

  useEffect(() => {
    const me = persistedUserId();
    setLoggedIn(Boolean(me));
  }, []);

  useEffect(() => {
    if (!loggedIn) return;
    const ownerId = persistedUserId();
    if (!ownerId) return;
    const query = new URLSearchParams(window.location.search);
    const q = query.get("draftId") || query.get("draft") || "";
    if (!q) return;
    let alive = true;
    setEditLoading(true);
    getMyModPart(q).then((r) => {
      if (!alive) return;
      setEditLoading(false);
      if (!r.ok || !r.data) {
        setEditIssue(r.error || "读不到这条投稿，无法续编");
        return;
      }
      const p = r.data;
      if (p.authorId !== ownerId) {
        setEditIssue("只能编辑自己名下的作品。");
        return;
      }
      setEditId(p.id);
      setEditRev(p.rev ?? 0);
      setEditHasModel(Boolean(p.glbKey));
      setEditStatus(p.status);
      setShopIds(p.shopIds ?? undefined);
      setTitle(p.title);
      setIntro(p.intro ?? "");
      setCategory(p.category ?? "");
      setLicense(p.license);
      setFitText(p.fitText ?? "");
      setDisplayBody(p.displayBody ?? "none");
      setKept(p.effectPhotos ?? []);
      setCoverFocus(p.coverFocus);
      setKitSel(p.kitIds ?? []);
      setConfirmed(true); // 权属声明在首次上传时已显式勾选
    });
    return () => { alive = false; };
  }, [loggedIn]);

  useEffect(() => {
    if (editId && new URLSearchParams(window.location.search).get("model") === "1" && modelFields.current) {
      modelFields.current.open = true;
    }
  }, [editId]);

  useEffect(() => {
    if (!loggedIn) return;
    const ownerId = persistedUserId();
    if (!ownerId) return;
    let alive = true;
    listShopsByOwner(ownerId).then((items) => {
      if (alive) setShops(items.filter((shop) => shop.ownerId === ownerId && shop.status !== "disabled" && /^https?:\/\//i.test(shop.url)));
    });
    return () => { alive = false; };
  }, [loggedIn]);

  /* B3 增量关联已收录机体：续编态才取机体库（空库 = 选择器整块不出现，零回归） */
  useEffect(() => {
    if (!editId) return;
    let alive = true;
    getKits().then((ks) => {
      if (alive) setKitOptions(ks);
    });
    return () => { alive = false; };
  }, [editId]);

  const pickGlb = (f: File | null) => {
    if (!f) return;
    if (!/\.(glb|stl)$/i.test(f.name)) {
      return toast("只接受 .glb / .stl 单文件", "error");
    }
    if (f.size > modGlbConfig.maxBytes) {
      return toast(`文件 ${Math.round(f.size / MB)}MB 超过 ${Math.round(modGlbConfig.maxBytes / MB)}MB 上限`, "error");
    }
    if (!glb) setConfirmed(false);
    setGlb(f);
    uploadedKey.current = "";
    setFailure(null);
  };

  const hasModel = editHasModel || Boolean(glb);
  const canSubmit = Boolean(title.trim()) && confirmed && (Boolean(editId) || hasModel || photos.length > 0);
  const submit = async (saveAsDraft = false) => {
    if (submitting.current || !canSubmit) return;
    submitting.current = true;
    setFailure(null);
    let id = draftId;
    let navigating = false;
    try {
      if (glb && !uploadedKey.current) {
        const file = glb;
        setBusy("正在获取上传凭证…");
        const ticket = await requestGlbTicket(file, editId || undefined);
        if (!ticket.ok || !ticket.data) throw new Error(ticket.error || "签发失败");
        setBusy("正在上传模型…");
        const put = await putGlbToOss(ticket.data, file);
        if (!put.ok) throw new Error(put.error || "上传中断");
        uploadedKey.current = ticket.data.key;
      }
      if (editId) {
        setBusy("正在保存续编…");
        const newModelKey = glb && !attachedModelKey.current ? uploadedKey.current : "";
        const upd = await updateModPartFields(editId, {
          title: title.trim(),
          intro: intro.trim(),
          category,
          license,
          fitText: fitText.trim(),
          displayBody,
          coverFocus: coverFocus ?? null,
          ...(newModelKey ? { glbKey: newModelKey } : {}),
          ...(shopChanged && shopIds ? { shopIds } : {}),
        }, editRev);
        if (upd.ok && upd.data) {
          setEditRev(upd.data.rev);
        } else if (newModelKey) {
          // 更新回执丢失时检查原行，避免再次用已消费的票据登记同一文件。
          const saved = await getMyModPart(editId);
          if (saved.data?.glbKey !== newModelKey) throw new Error(upd.error || "续编保存失败");
          setEditRev(saved.data.rev ?? 0);
        } else {
          throw new Error(upd.error || "续编保存失败");
        }
        if (newModelKey) {
          attachedModelKey.current = newModelKey;
          setEditHasModel(true);
        }
        if (removed.length || photos.length) {
          setBusy("正在保存效果图…");
          const ph = await updateModPartPhotos(editId, {
            keep: kept.map((k) => k.filename),
            remove: removed,
            add: photos,
          });
          if (!ph.ok || !ph.data) throw new Error(ph.error || "效果图改动没生效");
          setKept(ph.data.photos);
          setEditRev(ph.data.rev); // 补图 PATCH 也会自增 rev，不同步则同 tab 下次保存假冲突
          setRemoved([]);
          setPhotos([]);
        }
        // 机体关联独立落库：失败只提示不 throw（字段/图已保存且 rev 已推进，
        // throw 会让下次续编带旧 rev 假冲突；链接可下次续编重挂）
        const kitsOk = await syncModPartKits(editId, kitSel);
        if (!kitsOk) toast("机体关联没保存上，下次续编可重挂", "error");
        toast(attachedModelKey.current ? "模型已添加到原作品，处理完成后可编辑摆位" : "续编已保存");
        router.push("/me/parts");
        navigating = true;
        return;
      }
      if (!id) {
        setBusy("正在保存草稿…");
        if (!glb && !draftRecordId.current) {
          draftRecordId.current = crypto.randomUUID().replaceAll("-", "").slice(0, 15);
        }
        const draft = await createModPartDraft({
          draftRecordId: glb ? undefined : draftRecordId.current,
          title: title.trim(),
          intro: intro.trim() || undefined,
          category: category || undefined,
          license: glb ? license : "online",
          glbKey: uploadedKey.current,
          fitText: fitText.trim() || undefined,
          displayBody,
          shopIds: shopIds ?? [],
        });
        if (!draft.ok || !draft.data?.id) throw new Error(draft.error || "保存草稿失败");
        id = draft.data.id;
        setDraftId(id);
        const url = new URL(window.location.href);
        url.searchParams.set("draftId", id);
        window.history.replaceState(null, "", url);
      }
      if (photos.length && !photosSaved) {
        setBusy("正在上传效果图…");
        const ph = await attachModPartPhotos(id, photos, coverFocus ?? null);
        if (!ph.ok || ph.data?.uploaded !== photos.length) throw new Error(ph.error || "效果图未全部保存");
        setPhotosSaved(true);
      }
      if (saveAsDraft) {
        toast("作品已保存到我的投稿");
        router.push("/me/parts");
      } else if (glb) {
        toast("作品已保存为草稿，模型处理完成后可编辑摆位");
        router.push("/me/parts");
      } else {
        setBusy("正在发布图文作品…");
        const published = await setModPartStatus(id, "published");
        if (!published.ok) throw new Error(published.error || "发布失败");
        toast("图文作品已发布");
        router.push(`/mod-parts/${id}`);
      }
      navigating = true;
    } catch (e) {
      setFailure({
        message: editId
          ? "续编没保存，填写的内容与效果图意图仍在本页，可重试。"
          : id ? "草稿已保存，可以重试或前往作品管理。" : uploadedKey.current
            ? "模型已上传，草稿尚未确认保存。重试会沿用已上传的文件。"
            : "提交未完成，选择的文件和填写的内容仍在本页。",
        detail: e instanceof Error ? e.message : "提交中断",
      });
    } finally {
      if (!navigating) {
        submitting.current = false;
        setBusy("");
      }
    }
  };

  /* 两道入口闸门：开关关了不给表单、没登录不给表单（理由见文件头注）。
     两者都放在所有 hook 之后 return，hooks 顺序恒定。 */
  if (!featureFlags.modPartsIndex || !featureFlags.modPartsUpload) {
    return (
      <div className="lm-page lm-col">
        <TopBar title="发布作品" showBack centerTitle />
        <EmptyState text="上传通道当前没有开放。改件索引照常可看，新投稿暂停。" />
      </div>
    );
  }
  if (loggedIn === null || editLoading) {
    return (
      <div className="lm-page lm-col">
        <TopBar title="发布作品" showBack centerTitle />
        <p className="lm-meta">正在读取…</p>
      </div>
    );
  }

  if (editIssue) {
    return (
      <>
        <TopBar title="续编改件" showBack centerTitle backHref="/me/parts" />
        <div className="lm-page lm-task">
          <EmptyState text={editIssue} action={<Link href="/me/parts" className="lm-btn lm-btn--secondary">返回作品管理</Link>} />
        </div>
      </>
    );
  }
  if (!loggedIn) {
    return (
      <div className="lm-page lm-col">
        <TopBar title="发布作品" showBack centerTitle />
        <EmptyState
          text="登录后才能上传改件。"
          action={<Button size="sm" variant="primary" onClick={() => router.push("/login")}>去登录</Button>}
        />
      </div>
    );
  }

  let submitLabel = glb ? "保存草稿并摆位" : "发布作品";
  if (editId) submitLabel = glb ? "保存并编辑摆位" : "保存修改";
  else if (draftId) submitLabel = glb ? (photos.length ? "补传效果图" : "继续摆位") : "重试发布";
  else if (failure) submitLabel = uploadedKey.current ? "重试保存草稿" : "重试提交";
  /* 封面取效果图首张，已存图排在新图前，与上传顺序一致。 */
  const coverSrc = kept[0]?.url || photoUrls[0];
  const photoCount = kept.length + photos.length;
  const photosRequired = !editId && !hasModel;
  const photoLocked = Boolean(busy) || photosSaved;
  const fieldsLocked = Boolean(busy) || (Boolean(draftId) && !editId);
  const canAddModel = !editHasModel && editStatus !== "hidden";
  const selectedShop = shops?.find((shop) => shop.id === shopIds?.[0]);
  const addPhotos = (files: File[]) => {
    if (!files.length || photoLocked) return;
    if (files.some((file) => !uploadConfig.mimeTypes.includes(file.type) || file.size > uploadConfig.maxBytes)) {
      toast("请选择支持的图片格式，每张最多 5MB", "error");
      return;
    }
    const room = MAX_EFFECT_PHOTOS - photoCount;
    if (room <= 0) return;
    if (files.length > room) toast(`最多 ${MAX_EFFECT_PHOTOS} 张，已取前 ${room} 张`, "info");
    setPhotos((previous) => [...previous, ...files].slice(0, MAX_EFFECT_PHOTOS - kept.length));
  };

  return (
    <>
      <TopBar title={editId ? "编辑作品" : "发布作品"} showBack backHref="/me/parts">
        {!editId ? <button type="button" className="lm-v31-task-action" disabled={!canSubmit || Boolean(busy)} onClick={() => void submit(true)}>保存草稿</button> : null}
      </TopBar>
      <form
        className="lm-page lm-task lm-v3-publish lm-v3-publish--parts lm-v31-composer"
        onSubmit={(event) => { event.preventDefault(); void submit(); }}
      >
        <section className="lm-v3-publish__media" aria-labelledby="mod-photos-title">
          <div className="lm-v3-publish__group-heading">
            <h2 id="mod-photos-title" className="lm-v3-publish__label">
              作品图片 {photosRequired ? <span aria-hidden>*</span> : null}
            </h2>
            <span className="lm-meta">{photoCount}/{MAX_EFFECT_PHOTOS}</span>
          </div>
          <input
            ref={photoInput}
            type="file"
            accept={uploadConfig.mimeTypes.join(",")}
            multiple
            hidden
            disabled={photoLocked}
            onChange={(event) => {
              addPhotos(Array.from(event.currentTarget.files ?? []));
              event.currentTarget.value = "";
            }}
          />
          {(photoCount > 0 || !photoLocked) ? (
            <ul className="lm-v3-publish__photos">
              {kept.map((photo, index) => (
                <li className="lm-v3-publish__photo" key={photo.filename}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={photo.url} alt={`已保存的作品图片 ${index + 1}`} />
                  <button
                    type="button"
                    className="lm-v3-publish__remove"
                    disabled={photoLocked}
                    aria-label={`移除第 ${index + 1} 张图片`}
                    onClick={() => {
                      setKept((previous) => previous.filter((item) => item.filename !== photo.filename));
                      setRemoved((previous) => [...previous, photo.filename]);
                      if (index === 0) setCoverFocus(undefined);
                    }}
                  >
                    <span><IconClose size={14} aria-hidden /></span>
                  </button>
                </li>
              ))}
              {photos.map((photo, index) => (
                <li className="lm-v3-publish__photo" key={`${index}-${photo.name}`}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  {photoUrls[index] && <img src={photoUrls[index]} alt={photo.name} />}
                  <button
                    type="button"
                    className="lm-v3-publish__remove"
                    disabled={photoLocked}
                    aria-label={`移除第 ${kept.length + index + 1} 张图片`}
                    onClick={() => {
                      setPhotos((previous) => previous.filter((_, position) => index !== position));
                      if (index === 0 && !kept.length) setCoverFocus(undefined);
                    }}
                  >
                    <span><IconClose size={14} aria-hidden /></span>
                  </button>
                </li>
              ))}
              {photoCount < MAX_EFFECT_PHOTOS && !photoLocked ? (
                <li>
                  <button
                    type="button"
                    className="lm-v3-publish__add"
                    aria-describedby="mod-photos-help"
                    onClick={() => photoInput.current?.click()}
                  >
                    <IconPlus size={24} aria-hidden />
                    添加图片
                  </button>
                </li>
              ) : null}
            </ul>
          ) : null}
          <p className="lm-meta" id="mod-photos-help">
            {photosRequired ? "图文作品至少需要 1 张图片。" : ""}请上传自己的实装照片，单张最多 5MB。
          </p>
          {coverSrc && !photoLocked ? <CoverFocusPicker src={coverSrc} focus={coverFocus} onChange={setCoverFocus} /> : null}
        </section>

        <fieldset className="lm-v3-publish__fields" disabled={fieldsLocked}>
          <div className="lm-field">
            <label className="lm-v3-publish__label" htmlFor="mod-title">作品名称 <span aria-hidden>*</span></label>
            <input id="mod-title" className="lm-input" placeholder="填写作品名称" value={title} required maxLength={80}
              onChange={(event) => setTitle(event.currentTarget.value)} />
          </div>
          <div className="lm-field">
            <label className="lm-v3-publish__label" htmlFor="mod-intro">设计介绍</label>
            <textarea id="mod-intro" className="lm-textarea" placeholder="介绍设计和实装效果（选填）" value={intro}
              maxLength={500} onChange={(event) => setIntro(event.currentTarget.value)} />
          </div>
          <div className="lm-v3-publish__rows">
            <label className="lm-v3-publish__row lm-v3-publish__category" htmlFor="mod-category">
              <span className="lm-v31-row-icon"><IconPackage size={19} aria-hidden /></span>
              <span className="lm-v3-publish__row-copy">
                <span className="lm-v3-publish__label" id="mod-category-label">改件分类</span>
                <span className="lm-meta">{category || "选填"}</span>
              </span>
              <IconChevronRight size={16} aria-hidden />
              <select
                id="mod-category"
                value={category}
                aria-labelledby="mod-category-label"
                onChange={(event) => setCategory(event.currentTarget.value)}
              >
                {category && !CATEGORY_ITEMS.some((item) => item.key === category) ? <option value={category}>{category}</option> : null}
                {CATEGORY_ITEMS.map((item) => <option key={item.key} value={item.key}>{item.label}</option>)}
              </select>
            </label>
            <details className="lm-v3-publish__details">
              <summary className="lm-v3-publish__row">
                <span className="lm-v31-row-icon"><IconPackage size={19} aria-hidden /></span>
                <span className="lm-v3-publish__row-copy">
                  <span className="lm-v3-publish__label">适配机体</span>
                  <span className="lm-meta">{fitText || "选填"}</span>
                </span>
                <IconChevronRight size={16} className="lm-v3-publish__chevron" aria-hidden />
              </summary>
              <div className="lm-v3-publish__details-body">
                <input id="mod-fit" className="lm-input" aria-label="适配机体" placeholder="多个机体可用顿号分隔"
                  value={fitText} maxLength={120} onChange={(event) => setFitText(event.currentTarget.value)} />
                {editId && kitOptions.length > 0 ? (
                  <div className="lm-field">
                    <span className="lm-v3-publish__label">关联已收录机体</span>
                    <div className="lm-browse__categories">
                      {kitOptions.map((kit) => (
                        <button key={kit.id} type="button"
                          className={cn("lm-chip", kitSel.includes(kit.id) && "lm-chip--active")}
                          aria-pressed={kitSel.includes(kit.id)}
                          onClick={() => setKitSel((previous) => previous.includes(kit.id)
                            ? previous.filter((id) => id !== kit.id) : [...previous, kit.id])}
                        >{kit.name}</button>
                      ))}
                    </div>
                  </div>
                ) : null}
              </div>
            </details>
            {(canAddModel || editHasModel) ? (
              <details className="lm-v3-publish__details" ref={modelFields}>
                <summary className="lm-v3-publish__row">
                  <span className="lm-v31-row-icon"><IconPackage size={19} aria-hidden /></span>
                  <span className="lm-v3-publish__row-copy">
                    <span className="lm-v3-publish__label">{editHasModel ? "模型展示与授权" : "添加 3D 模型文件"}</span>
                    {canAddModel ? <span className="lm-meta">{glb?.name ?? "选填 · GLB / STL"}</span> : null}
                  </span>
                  <IconPlus size={19} className="lm-v3-publish__expand" aria-hidden />
                </summary>
                <div className="lm-v3-publish__details-body">
                  {canAddModel ? (
                    <>
                      <input type="file" accept=".glb,.stl,model/gltf-binary,model/stl" hidden ref={fileInput}
                        onChange={(event) => {
                          pickGlb(event.currentTarget.files?.[0] ?? null);
                          event.currentTarget.value = "";
                        }} />
                      <div className="lm-browse__categories">
                        <Button type="button" variant="secondary" onClick={() => fileInput.current?.click()}>
                          {glb ? "更换文件" : "选择模型文件"}
                        </Button>
                        {glb ? <Button type="button" variant="secondary" onClick={() => { setGlb(null); uploadedKey.current = ""; }}>
                          移除文件
                        </Button> : null}
                      </div>
                      <p className="lm-meta">支持 GLB、STL 单文件，最大 {Math.round(modGlbConfig.maxBytes / MB)}MB。</p>
                    </>
                  ) : null}
                  {hasModel ? (
                    <>
                      <p className="lm-muted">请确认你拥有模型文件的上传权。在线共享后的模型有被他人获取和加工的风险，平台可按规则处置盗用内容。</p>
                      <div className="lm-field">
                        <span className="lm-v3-publish__label">文件授权</span>
                        <ChipRow items={LICENSE_ITEMS} activeKey={license} onChange={(key) => setLicense(key as ModPartLicense)} ariaLabel="授权方式" />
                        <p className="lm-meta">{modPartLicenseMeta[license].desc}</p>
                      </div>
                      <div className="lm-field">
                        <span className="lm-v3-publish__label">展示方式</span>
                        <DisplayModeField value={displayBody} onChange={setDisplayBody} />
                      </div>
                    </>
                  ) : null}
                </div>
              </details>
            ) : null}
            <details className="lm-v3-publish__details">
              <summary className="lm-v3-publish__row">
                <span className="lm-v31-row-icon"><IconShop size={19} aria-hidden /></span>
                <span className="lm-v3-publish__row-copy">
                  <span className="lm-v3-publish__label">关联设计师店铺</span>
                  <span className="lm-meta">{selectedShop ? selectedShop.label || shopPlatformMeta[selectedShop.platform].label : "选填 · 站外购买渠道"}</span>
                </span>
                <IconChevronRight size={16} className="lm-v3-publish__chevron" aria-hidden />
              </summary>
              <div className="lm-v3-publish__details-body">
                {shops === null ? <p className="lm-meta">正在读取店铺…</p> : shops.length ? (
                  <label className="lm-field">
                    <span className="lm-v3-publish__label">作品详情展示的店铺</span>
                    <select className="lm-input" value={editId && shopIds === undefined ? "default" : shopIds?.[0] ?? ""}
                      onChange={(event) => {
                        const next = event.currentTarget.value;
                        setShopChanged(true);
                        setShopIds(next === "default" ? undefined : next ? [next] : []);
                      }}>
                      {editId && shopIds === undefined ? <option value="default">沿用当前设计师店铺</option> : null}
                      <option value="">不展示店铺</option>
                      {shopIds?.[0] && !selectedShop ? <option value={shopIds[0]}>原关联店铺已停用</option> : null}
                      {shops.map((shop) => <option key={shop.id} value={shop.id}>{shop.label || shopPlatformMeta[shop.platform].label}</option>)}
                    </select>
                  </label>
                ) : <p className="lm-meta">账号暂无可关联的店铺，仍可发布作品。</p>}
              </div>
            </details>
          </div>
          <label className="lm-upload-confirm lm-v3-publish__confirm">
            <input type="checkbox" checked={confirmed} required onChange={(event) => setConfirmed(event.currentTarget.checked)} />
            <span>{hasModel ? "我拥有图片、内容和模型文件的发布权，并知悉模型共享的风险。" : "我拥有图片与内容的发布权。"}</span>
          </label>
        </fieldset>

        <div className="lm-v3-publish__actions">
          {failure ? (
            <div className="lm-panel lm-form-group" role="alert">
              <p>{failure.message}</p>
              <details><summary>查看错误详情</summary><p className="lm-meta">{failure.detail}</p></details>
              {draftId ? <div className="lm-browse__categories">
                <a href={`/publish/mod-part?draftId=${encodeURIComponent(draftId)}`} className="lm-chip">重新打开已保存的草稿</a>
                <Link href="/me/parts" className="lm-chip">作品管理</Link>
              </div> : null}
            </div>
          ) : null}
          <span role="status" className="lm-sr-only">{busy}</span>
          {hasModel && !editId ? <p className="lm-meta">模型会先保存为草稿，可在摆位后发布。</p> : null}
          <div className="lm-v31-compose-actions">
            <Button type="submit" variant="primary" className="lm-v3-publish__submit" block loading={Boolean(busy)} disabled={!canSubmit}>
              {busy || submitLabel}
            </Button>
          </div>
        </div>
      </form>
    </>
  );
}
