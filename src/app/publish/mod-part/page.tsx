"use client";
import { capabilities } from "@/lib/edition/capabilities";
import { blankRights, declaration, Declaration } from "@/features/copyright/Declaration";


import ToolOnlyNotice from "@/features/mascot/ToolOnlyNotice";
import { editorPictures } from "@/lib/api/privatePictures";
import { canPublish } from "@/lib/phoneGate";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import Button from "@/components/ui/Button";
import ChipRow from "@/components/ui/Chips";
import CoverFocusPicker from "@/components/ui/CoverFocusPicker";
import { DisplayModeField } from "@/features/modparts/displayBodies";
import TopBar from "@/components/ui/TopBar";
import { EmptyState } from "@/components/ui/States";
import { useToast } from "@/components/ui/Toast";
import { normalizeHttpsUrl } from "@/lib/externalUrl";
import {
  attachModPartModel, createModPartDraft, getMyModPart, listShopsByOwner,
  putGlbToOss, requestGlbTicket, setModPartStatus, syncModPartKits, updateModPartFields, updateModPartPhotos,
  type GlbTicket,
} from "@/lib/api/modparts";
import { buildConfig, featureFlags, modGlbConfig, modPartLicenseMeta, shopPlatformMeta, uploadConfig } from "@/lib/config";
import PublishSession from "../PublishSession";
import { persistedUserId } from "@/lib/pocketbase";
import { isFitScope } from "@/lib/modPartFits";
import KitSelector from "@/features/kits/KitSelector";
import { useCabinetKits } from "@/features/cabinet/useCabinetKits";
import type { DesignerShop, ModDisplayBody, ModPartLicense, ModelPhoto } from "@/lib/types";

const MAX_EFFECT_PHOTOS = 6;
const MB = 1024 * 1024;
const LICENSE_ITEMS = (Object.keys(modPartLicenseMeta) as ModPartLicense[]).map((key) => ({
  key, label: modPartLicenseMeta[key].label,
}));
const CATEGORY_ITEMS = [
  { key: "", label: "不分类" },
  ...buildConfig.categories.filter((item) => item !== "全部").map((item) => ({ key: item, label: item })),
];

interface SavedWork {
  id: string;
  rev: number;
  status: "draft" | "published" | "hidden" | "pending";
  glbKey?: string;
}

function nextDraftId(): string {
  const alphabet = "0123456789abcdefghijklmnopqrstuvwxyz";
  return Array.from(crypto.getRandomValues(new Uint8Array(15)), (byte) => alphabet[byte % alphabet.length]).join("");
}

export default function ModPartUploadPage() {
  const [allowed, setAllowed] = useState<boolean | null>(null);
  useEffect(() => {
    if (capabilities.memberPartPublishing) return;
    let active = true;
    void import("@/lib/api/admin/overview").then(m => m.checkAdmin()).catch(() => false)
      .then(ok => { if (active) setAllowed(ok); });
    return () => { active = false; };
  }, []);
  if (!capabilities.memberPartPublishing && allowed === null) return <p role="status">正在确认权限…</p>;
  if (!capabilities.memberPartPublishing && !allowed) return <ToolOnlyNotice />;
  return <PublishSession><ModPartForm /></PublishSession>;
}

function ModPartForm() {
  const router = useRouter();
  const { show: toast } = useToast();

  const [account, setAccount] = useState<string | null>(null);
  const [loadingWork, setLoadingWork] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [work, setWork] = useState<SavedWork | null>(null);
  const [glb, setGlb] = useState<File | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [photos, setPhotos] = useState<File[]>([]);
  const [photoUrls, setPhotoUrls] = useState<string[]>([]);
  const [kept, setKept] = useState<ModelPhoto[]>([]);
  const [removed, setRemoved] = useState<string[]>([]);
  const [coverFocus, setCoverFocus] = useState<[number, number] | undefined>();
  const [title, setTitle] = useState("");
  const [intro, setIntro] = useState("");
  const [category, setCategory] = useState("");
  const [fitText, setFitText] = useState("");
  const [displayBody, setDisplayBody] = useState<ModDisplayBody | "">("none");
  const [rights,setRights]=useState(blankRights);
  const [license, setLicense] = useState<ModPartLicense>("online");
  const [fitScopes, setFitScopes] = useState<string[]>([]);
  const [kitSel, setKitSel] = useState<string[]>([]);
  const ownedKits = useCabinetKits();
  const [shopIds, setShopIds] = useState<string[]>([]);
  const [shops, setShops] = useState<DesignerShop[]>([]);
  const [buyUrl, setBuyUrl] = useState("");
  const [buyLabel, setBuyLabel] = useState("");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");

  const draftCandidate = useRef("");
  const kitBaseline = useRef<string[]>([]);
  const submitting = useRef(false);
  const ticketRef = useRef<GlbTicket | null>(null);
  const uploadedKey = useRef("");

  useEffect(() => {
    const urls = photos.map((photo) => URL.createObjectURL(photo));
    setPhotoUrls(urls);
    return () => { urls.forEach((url) => URL.revokeObjectURL(url)); };
  }, [photos]);

  useEffect(() => {
    const id = persistedUserId() ?? "";
    setAccount(id);
    if (!id || !featureFlags.modPartsUpload) return;
    let active = true;
    const pictures = new AbortController();
    const editId = new URLSearchParams(window.location.search).get("draftId");
    void listShopsByOwner(id).then((result) => {
      if (active) setShops(result.filter((shop) => shop.status !== "disabled"));
    });
    if (editId) {
      setLoadingWork(true);
      void getMyModPart(editId).then(async ({ data, error }) => {
        if (!active) return;
        if (!data) {
          setLoadError(error || "读不到这条投稿");
          return;
        }
        const previews = data.status === "published" ? data.effectPhotos : await editorPictures(data.effectPhotos, pictures.signal);
        if (!active) return;
        setWork({ id: data.id, rev: data.rev ?? 0, status: data.status ?? "draft", glbKey: data.glbKey });
        setTitle(data.title);
        setIntro(data.intro ?? "");
        setCategory(data.category ?? "");
        setFitText(data.fitText ?? "");
        setFitScopes(data.fitScopes ?? []);
        setBuyUrl(data.buyUrl ?? "");
        setBuyLabel(data.buyLabel ?? "");
        setLicense(data.license);
        setDisplayBody(data.displayBody ?? "none");
        setCoverFocus(data.coverFocus);
        setKept(previews);
        setKitSel(data.kitIds);
        kitBaseline.current = data.kitIds;
        setShopIds(data.shopIds ?? []);
      }).catch(() => {
        if (active) setLoadError("读不到这条投稿，请刷新后重试");
      }).finally(() => {
        if (active) setLoadingWork(false);
      });
    }
    return () => { active = false; pictures.abort(); };
  }, []);

  function pickPhotos(files: File[]) {
    const valid = files.filter((file) => uploadConfig.mimeTypes.includes(file.type) && file.size <= uploadConfig.maxBytes);
    const room = MAX_EFFECT_PHOTOS - kept.length - photos.length;
    if (valid.length !== files.length) toast("仅添加支持的图片格式，每张不超过 5MB", "info");
    else if (valid.length > room) toast("最多 " + MAX_EFFECT_PHOTOS + " 张作品图片", "info");
    setPhotos((current) => [...current, ...valid.slice(0, room)]);
  }

  function pickModel(file?: File) {
    if (!file) return;
    if (!/\.(glb|stl)$/i.test(file.name) || file.size <= 0 || file.size > modGlbConfig.maxBytes) {
      toast("请选择不超过 " + Math.round(modGlbConfig.maxBytes / MB) + "MB 的 .glb 或 .stl 文件", "error");
      return;
    }
    ticketRef.current = null;
    uploadedKey.current = "";
    setRights(blankRights);
    setGlb(file);
    setConfirmed(false);
    setError("");
  }

  async function submit(publishing: boolean) {
    if (submitting.current) return;
    if (!account || persistedUserId() !== account) {
      setError("账号已切换，请重新打开发布页。");
      return;
    }
    const rightsPayload=publishing||!isDraft?declaration(rights,license):undefined;
    if((publishing||!isDraft)&&!rightsPayload){setError("请选择创作来源、确认用途并授权。");return;}
    if (!title.trim()) {
      setError("请填写作品名称。");
      document.getElementById("mod-publish-title")?.focus();
      return;
    }
    if (glb && !work?.glbKey && !confirmed) {
      setError("请确认 3D 文件的权属与上传风险。");
      return;
    }
    if (publishing && !work?.glbKey && !glb && kept.length + photos.length === 0) {
      setError("图文作品至少要有一张图片才能发布。");
      return;
    }
    const buyTrim = buyUrl.trim();
    if (buyTrim) {
      const buyCheck = normalizeHttpsUrl(buyTrim, {
        max: 500,
        emptyText: "请填写商品链接",
        schemeText: "只支持 https:// 开头的商品链接",
      });
      if (!buyCheck.ok) {
        setError(buyCheck.error);
        document.getElementById("mod-publish-buy")?.focus();
        return;
      }
    }
    setError("");
    submitting.current = true;
    let current = work;
    let leaving = false;
    const fields = {
      title: title.trim(), intro: intro.trim(), category, license, ...(isDraft?{}:{rightsPayload}),
      fitText: fitText.trim(), fitScopes, displayBody, coverFocus: coverFocus ?? null, shopIds,
      buyUrl: buyTrim, buyLabel: buyLabel.trim(),
    };
    try {
      if ((publishing || current?.status === "published") && !(await canPublish())) return;
      setBusy("正在保存作品…");
      if (!current) {
        if (!draftCandidate.current) draftCandidate.current = nextDraftId();
        const saved = await createModPartDraft({ ...fields, coverFocus, id: draftCandidate.current });
        if (!saved.ok || !saved.data) throw new Error(saved.error || "草稿没有保存");
        current = { ...saved.data, status: "draft" };
      } else {
        const saved = await updateModPartFields(current.id, fields, current.rev);
        if (!saved.ok || !saved.data) throw new Error(saved.error || "作品资料保存失败");
        current = { ...current, rev: saved.data.rev };
      }
      setWork(current);

      if (glb && !current.glbKey) {
        if (ticketRef.current && ticketRef.current.expiresAt * 1000 <= Date.now()) {
          ticketRef.current = null;
          uploadedKey.current = "";
        }
        if (!uploadedKey.current) {
          let ticket = ticketRef.current;
          if (!ticket) {
            setBusy("正在准备模型上传…");
            const result = await requestGlbTicket(glb, current.id);
            if (!result.ok || !result.data) throw new Error(result.error || "无法准备模型上传");
            ticket = result.data;
            ticketRef.current = ticket;
          }
          setBusy("正在上传 3D 文件…");
          const uploaded = await putGlbToOss(ticket, glb);
          if (!uploaded.ok) throw new Error(uploaded.error || "模型上传未完成");
          uploadedKey.current = ticket.key;
        }
        setBusy("正在绑定模型…");
        // STL 沿用只读 HEAD 的加工流程，浏览器计算的摘要只作辅助证据。
        const sourceSha = /\.stl$/i.test(glb.name) ? Array.from(new Uint8Array(
          await crypto.subtle.digest("SHA-256", await glb.arrayBuffer())
        ), byte => byte.toString(16).padStart(2,"0")).join("") : undefined;
        const linked = await attachModPartModel(current.id, uploadedKey.current, current.rev, isDraft?undefined:rightsPayload, sourceSha, ticketRef.current);
        if (!linked.ok || !linked.data) throw new Error(linked.error || "模型没有绑定，仍可重试");
        current = { ...current, glbKey: uploadedKey.current, rev: linked.data.rev };
        setWork(current);
        setGlb(null);
      }

      if (removed.length || photos.length) {
        setBusy("正在保存作品图片…");
        const result = await updateModPartPhotos(current.id, {
          keep: kept.map((photo) => photo.filename), remove: removed, add: photos,
        }, current.rev);
        if (!result.ok || !result.data) throw new Error(result.error || "作品图片没有保存");
        current = { ...current, rev: result.data.rev };
        setWork(current);
        setKept(result.data.photos);
        setRemoved([]);
        setPhotos([]);
      }

      if (kitSel.length !== kitBaseline.current.length || kitSel.some((id) => !kitBaseline.current.includes(id))) {
        setBusy("正在保存适配机体…");
        if (!(await syncModPartKits(current.id, kitSel))) throw new Error("作品已保存，适配机体未保存，可重试。");
        kitBaseline.current = kitSel;
      }

      if (publishing && current.status === "draft") {
        setBusy("正在发布作品…");
        const result = await setModPartStatus(current.id, "published", current.rev,rightsPayload);
        if (!result.ok) throw new Error(result.error || "作品尚未发布，可继续编辑或重试。");
        toast(result.data?.pending ? "改件已提交审核，通过后公开" : "改件作品已发布", "success");
        router.push(result.data?.pending ? "/me/parts" : "/mod-parts/" + encodeURIComponent(current.id));
      } else {
        toast(current.status === "draft" ? "已保存到我的投稿" : "改件作品已保存", "success");
        router.push("/me/parts");
      }
      leaving = true;
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "操作未完成，请重试。");
    } finally {
      if (!leaving) {
        submitting.current = false;
        setBusy("");
      }
    }
  }

  if (!featureFlags.modPartsUpload || account === null || !account || loadingWork || loadError) {
    const message = !featureFlags.modPartsUpload ? "改件投稿暂未开放。"
      : account === null || loadingWork ? "正在读取投稿…"
      : !account ? "登录后可以发布改件。" : loadError;
    return (
      <>
        <TopBar title="发布改件作品" showBack />
        <div className="lm-page lm-publish__loading">
          <EmptyState text={message} action={featureFlags.modPartsUpload && account === "" ? (
            <Button onClick={() => router.push("/login?returnTo=" + encodeURIComponent(location.pathname + location.search))}>去登录</Button>
          ) : undefined} />
        </div>
      </>
    );
  }

  const isDraft = !work || work.status === "draft";
  const coverSrc = kept[0]?.url || photoUrls[0];
  const photoCount = kept.length + photos.length;
  return (
    <>
      <TopBar title={work ? "编辑改件作品" : "发布改件作品"} showBack>
        {isDraft ? (
          <Button type="button" variant="soft" className="lm-publish__save-draft" disabled={Boolean(busy)} onClick={() => void submit(false)}>
            存草稿
          </Button>
        ) : null}
      </TopBar>

      <form className="lm-publish lm-mod-publish" aria-label="改件作品表单" noValidate onSubmit={(event) => {
        event.preventDefault();
        void submit(isDraft);
      }}>
        <fieldset className="lm-page lm-publish__fields" disabled={Boolean(busy)}>
          <legend className="lm-publish__sr">改件作品资料</legend>
          <section className="lm-publish__photos" aria-label="作品图片">
            <span className="lm-field__label">作品图片（最多 {MAX_EFFECT_PHOTOS} 张，每张 ≤ {uploadConfig.maxBytes / MB} MB）</span>
            <ul className="lm-mod-publish__images">
              {kept.map((photo, index) => (
                <li key={photo.filename}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={photo.url} alt={"已保存图片 " + (index + 1)} />
                  <button type="button" className="lm-mpp-del" aria-label={"移除已保存图片 " + (index + 1)} onClick={() => {
                    setKept((current) => current.filter((item) => item.filename !== photo.filename));
                    setRemoved((current) => [...current, photo.filename]);
                  }}>×</button>
                </li>
              ))}
              {photos.map((photo, index) => (
                <li key={photo.name + index}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  {photoUrls[index] ? <img src={photoUrls[index]} alt={photo.name} /> : null}
                  <button type="button" className="lm-mpp-del" aria-label={"移除 " + photo.name} onClick={() => {
                    setPhotos((current) => current.filter((_, item) => item !== index));
                  }}>×</button>
                </li>
              ))}
              {photoCount < MAX_EFFECT_PHOTOS ? (
                <li>
                  <label className="lm-mpp-add">
                    + 添加图片
                    <input type="file" accept={uploadConfig.mimeTypes.join(",")} multiple className="lm-mpp-file-input" onChange={(event) => {
                      pickPhotos(Array.from(event.target.files ?? []));
                      event.target.value = "";
                    }} />
                  </label>
                </li>
              ) : null}
            </ul>
            {!photoCount && !glb && !work?.glbKey && <p className="lm-meta">图文作品至少 1 张图</p>}
            {coverSrc ? (
              <details className="lm-publish__detail">
                <summary>调整封面取景</summary>
                <CoverFocusPicker key={coverSrc} src={coverSrc} focus={coverFocus} onChange={setCoverFocus} />
              </details>
            ) : null}
          </section>

          <div className="lm-publish__field">
            <label className="lm-field__label" htmlFor="mod-publish-title">作品名称（必填）</label>
            <input id="mod-publish-title" required className="lm-input" value={title} maxLength={80} placeholder="输入作品名称" onChange={(event) => setTitle(event.target.value)} />
          </div>

          <div className="lm-publish__field">
            <label className="lm-field__label" htmlFor="mod-publish-intro">设计简介</label>
            <textarea id="mod-publish-intro" className="lm-textarea" value={intro} maxLength={500} rows={4} placeholder="作品特点、适配说明" onChange={(event) => setIntro(event.target.value)} />
          </div>

          <section className="lm-publish__field" aria-label="分类与适配">
            <span className="lm-field__label">改件分类</span>
            <ChipRow items={CATEGORY_ITEMS} activeKey={category} onChange={setCategory} ariaLabel="改件分类" />
            <label className="lm-field__label" htmlFor="mod-publish-fit">适配机体（选填）</label>
            <input id="mod-publish-fit" className="lm-input" placeholder="如：MG 独角兽" value={fitText} maxLength={120} onChange={(event) => setFitText(event.target.value)} />
            <KitSelector multiple allowLines label="关联产品线或机体" value={[...fitScopes, ...kitSel]} owned={ownedKits}
              onChange={ids => {
                setFitScopes(ids.filter(isFitScope));
                setKitSel(ids.filter(id => !isFitScope(id)));
              }} />
          </section>

          <section className="lm-publish__field" aria-label="3D 模型">
            <span className="lm-field__label">3D 模型文件（选填）</span>
            {work?.glbKey ? (
              <Link href={"/me/parts/" + encodeURIComponent(work.id) + "/place"} className="lm-publish__part-link">编辑模型摆位</Link>
            ) : (
              <>
                <label className="lm-btn lm-btn--secondary lm-mod-publish__file">
                  {glb ? "更换 3D 文件" : "添加 3D 文件"}
                  {/* Android WebView 的 SAF 文件选择器按 MIME 过滤：不少文件管理器把 .glb/.stl
                      识别为 application/octet-stream。补上该 MIME 后仍由 pickModel 按扩展名校验，
                      不改变浏览器端行为，也不放宽文件类型。 */}
                  <input type="file" accept=".glb,.stl,model/gltf-binary,model/stl,application/octet-stream" className="lm-mpp-file-input" onChange={(event) => {
                    pickModel(event.target.files?.[0]);
                    event.target.value = "";
                  }} />
                </label>
                <p className="lm-meta">{modGlbConfig.formats.map(ext => "." + ext).join(" / ")} · 最大 {Math.round(modGlbConfig.maxBytes / MB)} MB · 可补传</p>
                {glb ? (
                  <>
                    <span className="lm-mod-publish__filename">{glb.name}</span>
                    <Button type="button" variant="soft" onClick={() => {
                      setGlb(null);
                      setConfirmed(false);
                      uploadedKey.current = "";
                      ticketRef.current = null;
                    }}>移除文件</Button>
                    <p className="lm-meta">请确认你是文件作者或已取得书面授权。文件上传存在被盗用风险，平台可按举报处理违规内容。</p>
                    <label className="lm-mod-publish__confirm">
                      <input type="checkbox" checked={confirmed} onChange={(event) => setConfirmed(event.target.checked)} />
                      我确认文件权属并理解上传风险
                    </label>
                  </>
                ) : null}
              </>
            )}
            {(glb || work?.glbKey) ? (
              <>
                <span className="lm-field__label">授权方式</span>
                <ChipRow items={LICENSE_ITEMS} activeKey={license} onChange={(key) => {setLicense(key as ModPartLicense);setRights({...rights,agree:false,grant:""});}} ariaLabel="授权方式" />
                <p className="lm-meta">{modPartLicenseMeta[license].desc}</p>
                <DisplayModeField value={displayBody} onChange={setDisplayBody} />
              </>
            ) : null}
          </section>

          <Declaration model={!!(glb||work?.glbKey)} value={rights} onChange={setRights} license={license}/>
          <section className="lm-publish__field" aria-label="商品链接">
            <label className="lm-field__label" htmlFor="mod-publish-buy">商品链接（选填）</label>
            <input
              id="mod-publish-buy"
              className="lm-input"
              inputMode="url"
              autoComplete="off"
              placeholder="https://…"
              maxLength={500}
              value={buyUrl}
              onChange={(event) => setBuyUrl(event.target.value)}
            />
            <label className="lm-field__label" htmlFor="mod-publish-buy-label">链接说明（选填）</label>
            <input
              id="mod-publish-buy-label"
              className="lm-input"
              placeholder="如：淘宝现货 / 闲鱼同款"
              maxLength={40}
              value={buyLabel}
              onChange={(event) => setBuyLabel(event.target.value)}
            />
            <p className="lm-meta">
              仅支持 HTTPS，优先展示商品链接。
            </p>
          </section>

          {shops.length ? (
            <section className="lm-publish__field" aria-label="设计师店铺">
              <span className="lm-field__label">关联设计师店铺（选填）</span>
              <div className="lm-mod-publish__options">
                {shops.map((shop) => (
                  <label key={shop.id}>
                    <input type="checkbox" checked={shopIds.includes(shop.id)} onChange={(event) => {
                      setShopIds((current) => event.target.checked ? [...current, shop.id] : current.filter((id) => id !== shop.id));
                    }} />
                    {shop.label || shopPlatformMeta[shop.platform].label}
                  </label>
                ))}
              </div>
            </section>
          ) : (
            <Link className="lm-publish__part-link" href="/me/shops">添加店铺</Link>
          )}
          {isDraft && (
            <p className="lm-publish__policy">
              请隐去个人信息。公开图文可能由阿里云 AI 审核，存疑时转人工。模型附件和商品链接由人工核验。
              <Link href="/about">隐私政策</Link>
            </p>
          )}
        </fieldset>

        <div className="lm-publish__bar">
          <div className="lm-publish__bar-inner">
            {error ? <p className="lm-field__error" role="alert">{error}</p> : null}
            {error && work?.status === "draft" ? (
              <Link href="/me/parts">到「我的投稿」继续这份草稿</Link>
            ) : null}
            <span className="lm-publish__sr" role="status">{busy}</span>
            <Button type="submit" block loading={Boolean(busy)}>{busy || (isDraft ? "发布作品" : "保存修改")}</Button>
          </div>
        </div>
      </form>
    </>
  );
}
