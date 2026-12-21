"use client";

/**
 * 添加藏品抽屉（规范 §05.3 / §07.3 最短任务流）—— M4：react-hook-form + zod
 * 流程：拍照/选择照片 → 名称 → 状态 → 保存（其他属性折叠为选填）
 * 鲁棒性要求（与首版一致，改由 RHF 承接）：
 * - 草稿自动保留（storageKeys.addItemDraft）：watch 订阅即写；打开时 reset 恢复
 * - 保存失败：错误 Toast + 重试入口，且不清空表单
 * - 名称必填校验：错误文案紧贴字段下方（zod 契约 + reValidateMode=onChange）
 *
 * 2026-10 模块化重构拆分导览：
 * - CoverPicker.tsx        —— 单图封面选择区（publish/me-edit 继续消费，本表单已迁多图）
 * - MultiPhotoPicker.tsx   —— ① 多图选择区（批次13④：≤9 张、点图设封面、预设回落）
 * - usePhotoEditState.ts   —— 图片状态机（keep/remove/add + 封面选中键，两处消费共用）
 * - collectionPresets.ts   —— PRESET_COVERS 等四组预设（与收藏集域归拢）
 * - @/lib/useDraftForm.ts  —— 草稿生命周期共享 hook（watch 即写/skip 吞写/读与清）
 * 本文件保留：useForm + 草稿接入 + cover 派生 + 提交 + ②③与选填区。
 *
 * 批次13④ 图片契约升级（单 File → 多图）：
 * - 编辑态预填**显示旧图**（modelToForm 旧实现 customCoverDataUrl:undefined 的
 *   「编辑不显旧图」缺口对齐 publish postToForm 预填先例——photos 三档派生直喂
 *   MultiPhotoPicker，existing 项吃 640x0 thumb url）；
 * - 提交走 saveOwnedModel(item, PhotoEdit, coverIndex) / addOwnedModel(item, File[], coverIndex)
 *   （cabinet.ts 批次13④ 契约：keep 重传/remove photo- 标记/add 追加，P-I3 探针实证语义）；
 * - customCoverDataUrl 表单键退役（图片不进 RHF——File 数组由 hook 状态机管，
 *   zod 契约只管文本字段；formSchemas 同步删键，旧草稿携带该键被 zod strip 无害）。
 */
import { zodResolver } from "@hookform/resolvers/zod";
import { useContext, useEffect, useMemo, useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { IconChevronRight, IconGallery } from "@/components/ui/Icons";
import styles from "./entry.module.css";
import Sheet from "@/components/ui/Sheet";
import Button from "@/components/ui/Button";
import ChipRow from "@/components/ui/Chips";
import dynamic from "next/dynamic";
import { productTags } from "@/lib/collectionTags";
import { useTagNames } from "./CollectionTagLinks";
import tagStyles from "./tags.module.css";
const CollectionTagPicker = dynamic(() => import("./CollectionTagPicker"), { loading: () => <p>加载中…</p> });
import { useToast } from "@/components/ui/Toast";
import { addOwnedModel, listModTagsByLegacy, saveOwnedModel, syncOwnedModTags } from "@/lib/api";
import { welcomeLine } from "@/features/mascot/collectionLines";
import { useMascotStore } from "@/features/mascot/mascotStore";
import { apiConfig, cabinetStatusFilters, featureFlags, storageKeys, uploadConfig } from "@/lib/config";
import { ADD_ITEM_DEFAULT, addItemFormSchema, type AddItemFormValues } from "@/lib/formSchemas";
import { normalizeCabinetStatus } from "@/lib/schemas";
import type { CabinetStatus, CoverStyle, Kit, OwnedModel } from "@/lib/types";
import useDraftForm from "@/lib/useDraftForm";
import { clamp, uid } from "@/lib/utils";
import { remember, type Settings } from "./poster";
import { Showcase } from "./Showcase";
import {JournalContext} from "./Journal";
import {BatchEntry} from "./Series";
import MultiPhotoPicker from "./MultiPhotoPicker";
import { PRESET_COVERS } from "./collectionPresets";
import { usePhotoEditState } from "./usePhotoEditState";

/* 表单契约见 @/lib/formSchemas（zod 单一来源：校验文案 + 类型 + 草稿结构） */

interface AddItemSheetProps {
  open: boolean;
  onClose: () => void;
  ownerId: string;
  initialKit?: Kit;
  protectedBoxes?:number;
  author?: string;
  /** 保存成功后回调（父组件把新藏品插入列表，模拟后端返回） */
  onAdded: (model: OwnedModel) => void;
  /** 批次3：非空 = 编辑态（预填该藏品字段，提交走 saveOwnedModel + onUpdated） */
  editModel?: OwnedModel | null;
  /** 批次3：编辑保存成功回调（父组件按 id 原地替换列表项） */
  onUpdated?: (model: OwnedModel) => void;
}

/** 在预设封面里找与给定封面匹配的索引（渐变起止 + emoji 全等）；无匹配返回 -1 */
function presetIndexOf(cover?: CoverStyle | null): number {
  if (!cover?.gradient) return -1;
  return PRESET_COVERS.findIndex(
    (p) =>
      p.gradient[0] === cover.gradient[0] &&
      p.gradient[1] === cover.gradient[1] &&
      p.emoji === cover.emoji
  );
}

/** OwnedModel → 表单初值（编辑预填）：封面映射回预设索引，选填区默认展开。
 *  批次13④：customCoverDataUrl 键退役——旧图预填走 photos 状态机（见 open effect），
 *  不再经表单值（File/dataURL 不进 RHF 的新契约）。 */
function modelToForm(m: OwnedModel): AddItemFormValues {
  const idx = presetIndexOf(m.cover);
  return {
    name: m.modelName ?? "",
    kitId: m.kitId ?? "",
    productLine: m.productLine ?? "",
    marketPartIds: m.marketPartIds ?? [],
    brand: m.brand ?? "",
    boxes: m.boxes ?? 1,
    price: m.price ?? undefined,
    status: normalizeCabinetStatus(m.status),
    coverIndex: idx >= 0 ? idx : 0,
    note: m.note ?? "",
    craftNote: m.craftNote ?? "",
    modPartIds: [], // 标签不在 owned_models 行上，编辑预填走 listModTagsByLegacy
    modNote: "",
    showMore: true, // 编辑态展开选填区，方便一次看全所有字段
  };
}

export default function AddItemSheet({ protectedBoxes=0,initialKit, open, onClose, ownerId, author, onAdded, editModel, onUpdated }: AddItemSheetProps) {
  const isEdit = Boolean(editModel);
  const toast = useToast();
  const {
    register,
    handleSubmit,
    watch,
    setValue,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<AddItemFormValues>({
    resolver: zodResolver(addItemFormSchema),
    defaultValues: ADD_ITEM_DEFAULT,
    reValidateMode: "onChange", // 首次提交报错后，边改边消错（首版"输入即清错"体验）
  });
  const journal=useContext(JournalContext);
  const [labels,setLabels]=useState("");
  useEffect(()=>{
    if(open)setLabels(editModel?journal?.state.tags[editModel.id]?.join(" ")??"":"");
  },[open,editModel?.id,journal?.ready]);
  function saveLabels(id:string){
    if(!journal?.own)return;
    const tags=[...new Set(labels.split(/[\s,，]+/).map(v=>v.replace(/^#+/,"")).filter(Boolean))];
    if(tags.length||journal.state.tags[id]) journal.save({tags:{...journal.state.tags,[id]:tags}});
  }
  const busyRef = useRef(false); // 防重复提交（异步保存期间）
  const modPartsOn = featureFlags.modPartsIndex && apiConfig.backend !== "mock";
  const [tagStatus, setTagStatus] = useState<"loading" | "ready" | "error">("ready");
  const [picking, setPicking] = useState(false);
  const tagTrigger = useRef<HTMLButtonElement>(null);
  const finishPicking = () => {
    setPicking(false);
    requestAnimationFrame(() => tagTrigger.current?.focus({ preventScroll: true }));
  };
  const kitId = watch("kitId") ?? "";
  const brand = watch("brand") ?? "";
  const productLine = watch("productLine") ?? "";
  const marketPartIds = watch("marketPartIds") ?? [];
  const modPartIds = watch("modPartIds") ?? [];
  const names = useTagNames(kitId, [], []);
  const partCount = marketPartIds.length + modPartIds.length;
  const summary = [brand, productLine.split(" · ")[1], partCount ? partCount + " 件改件" : "",
    kitId && (names[kitId] || "已选型号")].filter(Boolean).join(" · ");
  /* 批次13④：图片状态机（entries/coverKey/touched + buildEdit/coverIndexOf）——
     旧 coverTouched+photoFile 双散装的收口替代；预设选择的 touched 单列
     （presetTouched：无图态下换预设也算「动过封面」，编辑态原封面不保留） */
  const photos = usePhotoEditState({ onError: (m) => toast.show(m, "error") });
  const [presetTouched, setPresetTouched] = useState(false);

  /* 草稿生命周期：watch 即写 / skip 吞写 / 读与清（三件同构事收进共享 hook）
     编辑态 autoSave=false：改已有藏品不写"新建草稿"，避免污染下次新建的恢复内容 */
  const draft = useDraftForm<AddItemFormValues>({ key: storageKeys.addItemDraft, watch, autoSave: !isEdit && !initialKit });

  const coverIndex = watch("coverIndex");
  const [previewStarted, setPreviewStarted] = useState(false);
  const stage = useRef<{id:string; value:Settings} | null>(null);
  const name = watch("name");
  const entry = photos.entries.find(e => e.key === photos.effectiveCoverKey()) ?? photos.entries[0];
  const previewItems = useMemo(() => entry ? [{id:entry.key, title:name, src:entry.src}] : [], [entry,name]);
  const status = watch("status");
  const showMore = watch("showMore");

  /* 打开时初始化：编辑态预填藏品字段 + **旧图**（photos 三档派生；无 photos 但
     cover.url 有值 = 本地副本/mock 行 → local 展示项）；新建态恢复草稿（若有）。
     关闭时不销毁草稿（容错保留） */
  useEffect(() => {
    if (!open) return;
    setPicking(false);
    setTagStatus("ready");
    stage.current = null;
    setPreviewStarted(false);
    setPresetTouched(false); // 每次打开重置预设改动标记
    if (editModel) {
      reset(modelToForm(editModel));
      photos.init(editModel.photos, editModel.cover?.url, editModel.cover?.photo);
      // M2-b 标签预填：关系表读回（modPartIds + 自由文本行）
      if (modPartsOn) {
        let active = true;
        setTagStatus("loading");
        listModTagsByLegacy(editModel.id, true).then((tags) => {
          if (!active) return;
          setValue("modPartIds", tags.filter((t) => t.modPartId).map((t) => t.modPartId));
          setValue("modNote", tags.find((t) => !t.modPartId)?.note ?? "");
          setTagStatus("ready");
        }).catch(() => { if (active) setTagStatus("error"); });
        return () => { active = false; };
      }
      return;
    }
    photos.reset(); // 新建态：上次会话的图片选择不残留（草稿只保文本字段）
    if (initialKit) {
      reset({ ...ADD_ITEM_DEFAULT, ...productTags(initialKit) });
      return;
    }
    const saved = draft.readDraft();
    if (saved) {
      // 旧草稿可能携带已废除状态（building/sealed），恢复前归一为新四值
      reset({ ...ADD_ITEM_DEFAULT, ...saved, status: normalizeCabinetStatus(saved.status) });
      toast.show("已恢复上次未提交的草稿", "info");
    } else reset(ADD_ITEM_DEFAULT);
    // 仅在打开（或编辑目标变化）时执行
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, editModel, reset]);

  /* 提交用封面派生：
     - 编辑态且图片区/预设都未动 → 保留原封面（含 photo 选中键与 url，避免误改）
     - 有图 → 浅灰占底（照片本身即视觉主体；cover.photo 选中键由 api 层按
       coverIndex 从上传响应回写——服务端 filename 与本地不同名，前端不猜）
     - 无图 → 预设循环取用 */
  const cover = useMemo<CoverStyle>(() => {
    if (isEdit && !photos.touched && !presetTouched && editModel?.cover) {
      return editModel.cover;
    }
    if (photos.entries.length) {
      return { gradient: ["#e6eaf0", "#f2f5f8"], emoji: undefined };
    }
    return PRESET_COVERS[coverIndex % PRESET_COVERS.length];
  }, [photos.touched, photos.entries.length, presetTouched, coverIndex, isEdit, editModel]);

  /** 标签对账写关系表；失败不阻断主记录（编辑态可补，与效果图补传同纪律） */
  const syncTags = async (legacyId: string, data: AddItemFormValues) => {
    if (!modPartsOn || tagStatus !== "ready") return;
    const ok = await syncOwnedModTags(legacyId, data.modPartIds ?? [], data.modNote ?? "");
    if (!ok) toast.show("已保存，但改件标签没写上，可稍后编辑补", "error");
  };

  /** 提交：busyRef 防连点重复入库；成功 = 清草稿 + 重置 + 通知父组件更新列表；
   *  失败 = 保留填写内容并以可重试 toast 反馈（规范 §04.2 错误态约束） */
  const onSubmit = handleSubmit(async (data) => {
    if (busyRef.current) return;
    busyRef.current = true;
    // 共有字段归一（新建/编辑同一取值规则）
    const boxes = clamp(Math.round(data.boxes), 1, 99); // 99 = 展柜统计行显示位数上限
    // 入手价格（选填）：清空输入经 valueAsNumber 为 NaN，归一为未填
    const price = typeof data.price === "number" && !Number.isNaN(data.price) ? data.price : undefined;
    try {
      if(isEdit && boxes<protectedBoxes){
        toast.show("已记录分盒档案，请在藏品档案中确认移除对应盒子，以免误删日志","info");
        return;
      }
      // 独立演示环境没有附件服务器，在本地保留编辑器选中的图片与封面。
      const previews=apiConfig.backend==="mock" && process.env.NEXT_PUBLIC_CABINET_PREVIEW==="1" && photos.touched?
        {photos:photos.entries.map(e=>({filename:e.key,url:e.src,urlLg:e.src,urlFull:e.src})),cover:{...cover,url:entry?.src,photo:entry?.key}}:{};
      if (isEdit && editModel) {
        // 编辑：保留 id/ownerId/addedAt/progress/buildLog 等，只改表单可编辑字段
        const updated: OwnedModel = {
          ...editModel,
          kitId: data.kitId ?? "",
          productLine: data.productLine ?? "",
          marketPartIds: data.marketPartIds ?? [],
          modelName: data.name,
          brand: data.brand || undefined, // zod 契约已 trim
          status: data.status,
          cover,
          boxes,
          price,
          note: data.note || undefined, // zod 契约已 trim
          craftNote: data.craftNote || undefined,
          ...previews,
        };
        // 批次13④：PhotoEdit 契约（null = 未动图，api 层不发文件键——P-I3.a 语义）；
        // coverIndex 指向终态 [keep..., add...]（重传会重命名 kept，选中键由 api 层回写）
        const edit = photos.buildEdit();
        const saved = await saveOwnedModel(updated, edit, edit ? photos.coverIndexOf() : null);
        saveLabels(saved.id);
        await syncTags(saved.id, data);
        reset(ADD_ITEM_DEFAULT);
        photos.reset();
        const previewOnly = apiConfig.backend === "mock" && !previews.photos && entry?.kind === "new";
        toast.show(previewOnly ? "照片仅在当前页面预览" : "藏品已更新");
        if (entry && stage.current?.id === entry.key && saved.cover.url) remember(saved,stage.current.value);
        onUpdated?.(previewOnly ? { ...saved, cover: { ...saved.cover, url: entry.src } } : saved);
        onClose();
      } else {
        const newItem: OwnedModel = {
          id: uid("om"),
          ownerId,
          kitId: data.kitId,
          productLine: data.productLine,
          marketPartIds: data.marketPartIds,
          modelName: data.name,
          brand: data.brand || undefined,
          status: data.status,
          cover,
          addedAt: new Date().toISOString(),
          boxes,
          price,
          note: data.note || undefined,
          craftNote: data.craftNote || undefined,
          ...previews,
        };
        const files = photos.entries
          .filter((e) => e.kind === "new" && e.file)
          .map((e) => e.file as File);
        const saved = await addOwnedModel(newItem, files.length ? files : null, photos.coverIndexOf() ?? 0);
        saveLabels(saved.id);
        await syncTags(saved.id, data);
        if (entry && stage.current?.id === entry.key && saved.cover.url) remember(saved,stage.current.value);
        // 成功：清草稿、重置表单、通知父组件（用带 photos/cover.url 的返回值）
        if (!initialKit) draft.clearDraft();
        reset(ADD_ITEM_DEFAULT);
        photos.reset();
        const pet = useMascotStore.getState();
        if (files.length && !saved.cover.url) {
          toast.show("藏品已入库，照片未同步，请编辑补传");
        } else if (featureFlags.mascot && pet.enabled) {
          pet.setBubble(welcomeLine(saved.modelName));
        } else {
          toast.show("藏品已入库");
        }
        onAdded(saved);
        onClose();
      }
    } catch (err) {
      // 失败：保留表单内容，提供重试（规范 §04.2）
      toast.show(err instanceof Error ? err.message : "保存失败，请重试", "error", () => {
        void onSubmit();
      });
    } finally {
      busyRef.current = false;
    }
  });

  /* 状态选项复用展柜筛选元数据，但剔除"全部"——表单选的是单件确定状态 */
  const statusChips = cabinetStatusFilters.filter((f) => f.key !== "all");

  return (
    <Sheet className={styles.sheet} open={open} onClose={picking ? finishPicking : onClose}
      title={picking ? "站内标签" : isEdit ? "编辑藏品" : "添加藏品"}>
      {picking && <CollectionTagPicker initial={{ name, brand, kitId, productLine, modPartIds, marketPartIds }}
        allowParts={modPartsOn && tagStatus === "ready"} cancel={finishPicking}
        onSave={tags => {
          setValue("name", tags.name, { shouldValidate: !!tags.name });
          setValue("brand", tags.brand, { shouldValidate: true });
          setValue("productLine", tags.productLine);
          setValue("kitId", tags.kitId);
          setValue("modPartIds", tags.modPartIds);
          setValue("marketPartIds", tags.marketPartIds, { shouldValidate: true });
          finishPicking();
        }} />}
      <div className={styles.fields} hidden={picking}>
        {!isEdit && !initialKit && <BatchEntry close={onClose}/>}
        {/* ---- 第一步：照片（批次13④ 多图：≤9 张、点图设封面、删光回落预设） ---- */}
        <MultiPhotoPicker
          cabinet
          entries={photos.entries}
          coverKey={photos.effectiveCoverKey()}
          presets={PRESET_COVERS}
          presetIndex={coverIndex}
          maxFiles={uploadConfig.maxPhotos}
          busy={isSubmitting || photos.reading}
          onAddFiles={photos.addFiles}
          onRemove={photos.removeEntry}
          onPickCover={photos.pickCover}
          onSelectPreset={(i) => {
            setValue("coverIndex", i);
            setPresetTouched(true);
          }}
        />

        {/* ---- 第二步：名称（必填；maxLength 60 与 zod 上限双保险） ---- */}
        <section className="lm-field">
          <label className="lm-field__label" htmlFor="item-name">藏品名称 <small>必填</small></label>
          <input
            id="item-name"
            className={`lm-input ${errors.name ? "lm-input--error" : ""}`}
            placeholder="例如 星空侦察机甲 LM-01"
            maxLength={60}
            aria-invalid={Boolean(errors.name)}
            {...register("name")}
          />
          {errors.name ? <span className="lm-field__error">{errors.name.message}</span> : null}
        </section>

        <section>
          <button type="button" ref={tagTrigger} className={styles.row} disabled={tagStatus === "loading"} onClick={() => setPicking(true)}>
            <span className={tagStyles.label}>站内标签</span>
            <small className={tagStyles.summary}>{tagStatus === "loading" ? "加载中…" : summary || "品牌、产品线、型号、改件"}</small><IconChevronRight size={16} />
          </button>
          {tagStatus === "error" && <span role="status" className="lm-meta">原改件未加载，保存时会保留</span>}
          {errors.brand || errors.modPartIds || errors.marketPartIds || errors.productLine ?
            <span className="lm-field__error">{errors.brand?.message || errors.modPartIds?.message || "请检查标签"}</span> : null}
        </section>

        {/* ---- 第三步：状态（四值枚举见 CabinetStatus 契约，收藏展示居首） ---- */}
        <section className="lm-col" style={{ gap: 8 }}>
          <span className="lm-field__label">收藏状态</span>
          <ChipRow
            className={styles.status}
            items={statusChips.map((s) => ({ key: s.key, label: s.label }))}
            activeKey={status}
            onChange={(key) => setValue("status", key as CabinetStatus)}
            ariaLabel="藏品状态"
          />
        </section>

        {open && entry && (
          <details className={styles.poster} onToggle={event => {
            if (event.currentTarget.open) setPreviewStarted(true);
          }}>
            <summary className={styles.row}>
              <IconGallery size={17} /> 海报工坊
              <small>预览与导出</small><IconChevronRight size={16} />
            </summary>
            {previewStarted && <Showcase key={entry.key} preview items={previewItems} author={author || "LEMO"}
              onChange={value => { stage.current = { id: entry.key, value }; }} />}
          </details>
        )}

        {/* ---- 选填属性（默认折叠，保持轻量流程） ---- */}
        <section className="lm-col" style={{ gap: 8 }}>
          {/* 折叠开关：aria-expanded 供读屏；默认收起让首屏只露必填三步 */}
          <button
            type="button"
            className={styles.row}
            onClick={() => setValue("showMore", !showMore)}
            aria-expanded={showMore}
          >
            更多属性 <small>盒数、价格与备注</small><IconChevronRight size={16} />
          </button>
          {showMore ? (
            <div className="lm-col" style={{ gap: 12 }}>
              {/* 盒数 1-99 与提交侧 clamp 上限一致（§04.1：输入约束前后双保险） */}
              <div className="lm-field">
                <label className="lm-field__label" htmlFor="item-boxes">同型号盒数（批量入库仍创建独立记录）</label>
                <input
                  id="item-boxes"
                  className={`lm-input ${errors.boxes ? "lm-input--error" : ""}`}
                  type="number"
                  min={1}
                  max={99}
                  aria-invalid={Boolean(errors.boxes)}
                  {...register("boxes", { valueAsNumber: true })}
                />
                {errors.boxes ? <span className="lm-field__error">{errors.boxes.message}</span> : null}
              </div>
              {journal?.own&&journal.ready&&<label className="lm-field__label">自定义标签（访客可见）<input className="lm-input" placeholder="例如 机甲 重涂，空格分隔" maxLength={120} value={labels} onChange={e=>setLabels(e.target.value)}/></label>}
              {/* 入手价格（选填）：用于展柜"按入手价格排序"与详情展示；清空 = 未填 */}
              <div className="lm-field">
                <label className="lm-field__label" htmlFor="item-price">入手价格（元，选填）</label>
                <input
                  id="item-price"
                  className={`lm-input ${errors.price ? "lm-input--error" : ""}`}
                  type="number"
                  min={0}
                  max={9999999}
                  placeholder="如：299"
                  aria-invalid={Boolean(errors.price)}
                  {...register("price", { valueAsNumber: true })}
                />
                {errors.price ? <span className="lm-field__error">{errors.price.message}</span> : null}
              </div>
              <div className="lm-field">
                <label className="lm-field__label" htmlFor="item-note">备注（选填，仅自己可见）</label>
                <textarea
                  id="item-note"
                  className={`lm-textarea ${errors.note ? "lm-input--error" : ""}`}
                  placeholder="制作心得、版本信息…"
                  maxLength={200}
                  aria-invalid={Boolean(errors.note)}
                  {...register("note")}
                />
                {errors.note ? <span className="lm-field__error">{errors.note.message}</span> : null}
              </div>
              {/* 指南 11：公开制作说明——公开展品页会展示，与上面私密备注分开 */}
              <div className="lm-field">
                <label className="lm-field__label" htmlFor="item-craft-note">制作说明（选填，公开展品页可见）</label>
                <textarea
                  id="item-craft-note"
                  className={`lm-textarea ${errors.craftNote ? "lm-input--error" : ""}`}
                  placeholder="分享给访客的制作过程与心得"
                  maxLength={500}
                  aria-invalid={Boolean(errors.craftNote)}
                  {...register("craftNote")}
                />
                {errors.craftNote ? <span className="lm-field__error">{errors.craftNote.message}</span> : null}
              </div>
              {modPartsOn && tagStatus === "ready" ? (
                <div className="lm-field">
                  <label className="lm-field__label" htmlFor="item-modnote">其他改件（选填）</label>
                  <input
                    id="item-modnote"
                    className="lm-input"
                    placeholder="其他改件（选填）"
                    maxLength={200}
                    {...register("modNote")}
                  />
                  {errors.modNote ? <span className="lm-field__error">{errors.modNote.message}</span> : null}
                </div>
              ) : null}
            </div>
          ) : null}
        </section>
      </div>
      {!picking && <footer className={styles.footer}>
        <span>{entry ? "原照可能公开" : isEdit ? "使用预设封面" : "文字自动存草稿"}</span>
        <Button disabled={photos.reading} loading={isSubmitting} onClick={onSubmit}>
          {photos.reading ? "读取中…" : isSubmitting ? "保存中…" : isEdit ? "保存修改" : "保存入库"}
        </Button>
      </footer>}
    </Sheet>
  );
}
