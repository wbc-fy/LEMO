"use client";

/**
 * 添加藏品抽屉（规范 §05.3 / §07.3 最短任务流）—— M4：react-hook-form + zod
 * 流程：选照片或填名称 → 保存（其他属性直接展示，均为选填）
 * 鲁棒性要求（与首版一致，改由 RHF 承接）：
 * - 草稿自动保留（storageKeys.addItemDraft + ":user:" + ownerId）：watch 订阅即写；打开时 reset 恢复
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
import { IconChevronRight, IconGallery, IconGlobe, IconLock } from "@/components/ui/Icons";
import styles from "./entry.module.css";
import Sheet from "@/components/ui/Sheet";
import Button from "@/components/ui/Button";
import ChipRow from "@/components/ui/Chips";
import dynamic from "next/dynamic";
import KitSelector, { useKitRecords } from "@/features/kits/KitSelector";
import { useKitCover } from "@/features/kits/KitCovers";
import { productTags, detachProduct, editProduct } from "@/lib/collectionTags";
import { noteText, kitChangeForEdit, kitReference, partCountOf, selectSiteKit, siteKit, unavailable } from "@lemo/cabinet/links";
import { useKitLabels } from "./CollectionTagLinks";
const CollectionTagPicker = dynamic(() => import("./CollectionTagPicker"), { loading: () => <p>加载中…</p> });
import { useToast } from "@/components/ui/Toast";
import { addOrQueue } from "./offline";
import { finishEditDraft, restoreValues, type EditDraft } from "./editDraft";
import { useEditDraft } from "./useEditDraft";
import { listModTagsByLegacy, saveOwnedModel, syncOwnedModTags, type OwnedModTag } from "@/lib/api";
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
import {JournalContext} from "./JournalContext";
import { BatchEntry } from "./BatchEntry";
import MultiPhotoPicker from "./MultiPhotoPicker";
import { PRESET_COVERS } from "./collectionPresets";
import { usePhotoEditState } from "./usePhotoEditState";

/* 表单契约见 @/lib/formSchemas（zod 单一来源：校验文案 + 类型 + 草稿结构） */

const validateItem = zodResolver(addItemFormSchema);

interface AddItemSheetProps {
  /** 离线重启只编辑本机稿，恢复联网的瞬间也不得直接写云端。 */
  localOnly?: boolean;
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

/** OwnedModel → 表单初值（编辑预填）：封面映射回预设索引。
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
    isPublic: m.isPublic === true,
    privateThought: Boolean(m.note),
    note: m.note ?? "",
    craftNote: m.craftNote ?? "",
    modPartIds: [], // 标签不在 owned_models 行上，编辑预填走 listModTagsByLegacy
    modNote: "",
  };
}

export default function AddItemSheet({ localOnly = false, protectedBoxes=0,initialKit, open, onClose, ownerId, author, onAdded, editModel, onUpdated }: AddItemSheetProps) {
  const isEdit = Boolean(editModel);
  const toast = useToast();
  const photos = usePhotoEditState({ preparePhotos: true, localOnly, localFirst: !isEdit, onError: (m) => toast.show(m, "error") });
  const canAutoName = !isEdit && photos.entries.length > 0;
  // 临时名称仅用于本次提交，不写进文字草稿，移除照片后仍要求填写名称。
  const suggestedName = useMemo(() => {
    if (!canAutoName) return "";
    const now = new Date();
    const pad = (n: number) => String(n).padStart(2, "0");
    return `藏品 ${now.getMonth() + 1}月${now.getDate()}日 ${pad(now.getHours())}:${pad(now.getMinutes())}`;
  }, [canAutoName]);
  const {
    register,
    getValues,
    handleSubmit,
    watch,
    setValue,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<AddItemFormValues>({
    resolver: (values, context, options) => validateItem(
      {
        ...values,
        name: suggestedName && !values.name.trim() ? suggestedName : values.name,
        price: values.price ?? undefined,
      },
      context, options,
    ),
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
  const creationId = useRef("");
  const createdAt = useRef("");
  const busyRef = useRef(false); // 防重复提交（异步保存期间）
  const [incomplete, setIncomplete] = useState<{ saved: OwnedModel; retry: () => Promise<boolean> }>();
  const [retrying, setRetrying] = useState(false);
  const originalLinks = useRef<OwnedModTag[]>([]);
  const verifyCurrentKit = useRef(false);
  const modPartsOn = !localOnly && featureFlags.modPartsIndex && apiConfig.backend !== "mock";
  const [tagStatus, setTagStatus] = useState<"loading" | "ready" | "error">("ready");
  const { editKey, localEdit, editSession, failedEdit, setFailedEdit, loadingDraft, offlineSaved, backupBeforeSubmit } =
    useEditDraft({ open, localOnly, ownerId, editModel, photos, labels, tagsReady: tagStatus === "ready", isSubmitting: isSubmitting || !!incomplete, modelToForm, getValues, watch });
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
  const displayId = kitId || modPartIds.find(siteKit);
  const [loadedKit] = useKitRecords(!localOnly && open && displayId && (siteKit(displayId) || initialKit?.id !== displayId) ? [displayId] : []);
  const manualName = useRef(false);
  const selectedKit = kitId && initialKit?.id === kitId ? initialKit : loadedKit?.id === kitId ? loadedKit : undefined;
  const [chosenKit, setChosenKit] = useState<Kit>();
  const catalogKit = chosenKit?.id === kitId ? chosenKit : selectedKit;
  const preview = useKitCover(catalogKit);
  const libraryImage = catalogKit?.photos?.[0]?.urlLg || catalogKit?.imageUrl || catalogKit?.photos?.[0]?.url || preview?.image;
  const owned = useMemo(() => new Set((journal?.data.models ?? []).flatMap(m => m.kitId ? [m.kitId] : [])), [journal?.data.models]);
  const partCount = marketPartIds.length + partCountOf(modPartIds);
  const specs = useKitLabels(open ? catalogKit ?? (loadedKit?.id === displayId ? loadedKit : undefined) : undefined);
  const libraryLabels = [brand, productLine.split(" · ")[1], ...specs, modPartIds.some(siteKit) ? "本站型号" : "", partCount ? partCount + " 件改件" : ""]
    .filter(Boolean);
  /* 草稿生命周期：watch 即写 / skip 吞写 / 读与清（三件同构事收进共享 hook）
     编辑态 autoSave=false：改已有藏品不写"新建草稿"，避免污染下次新建的恢复内容 */
  const draft = useDraftForm<AddItemFormValues>({ key: storageKeys.addItemDraft + ":user:" + ownerId, watch, autoSave: !isEdit && !initialKit });

  const coverIndex = watch("coverIndex");
  const [previewStarted, setPreviewStarted] = useState(false);
  const stage = useRef<{id:string; value:Settings} | null>(null);
  const name = watch("name");
  const entry = photos.entries.find(e => e.key === photos.effectiveCoverKey()) ?? photos.entries[0];
  const previewItems = useMemo(() => entry ? [{id:entry.key, title:name.trim() || suggestedName, src:entry.src}] : [], [entry,name,suggestedName]);
  const status = watch("status");
  const isPublic = watch("isPublic") === true;
  const isPrivate = watch("privateThought") === true;
  const textField = isPrivate ? "note" : "craftNote";
  const thoughtLength = watch(textField)?.length ?? 0;
  const [bothTexts, setBothTexts] = useState(false);
  function changeVisibility(nextPrivate: boolean) {
    if (nextPrivate === isPrivate) return;
    // 旧记录若同时有两段文字，只切换编辑目标，不把私人内容拼入公开心得。
    if (!bothTexts) {
      const target = nextPrivate ? "note" : "craftNote";
      setValue(target, getValues(textField), { shouldDirty: true });
      setValue(textField, "", { shouldDirty: true });
    }
    setValue("privateThought", nextPrivate, { shouldDirty: true });
  }

  /* 打开时初始化：编辑态预填藏品字段 + **旧图**（photos 三档派生；无 photos 但
     cover.url 有值 = 本地副本/mock 行 → local 展示项）；新建态恢复草稿（若有）。
     关闭时不销毁草稿（容错保留） */
  useEffect(() => {
    setIncomplete(undefined);
    setRetrying(false);
    if (!open) { creationId.current=""; createdAt.current=""; photos.reset(); return; }
    setPicking(false);
    setTagStatus("ready");
    setBothTexts(Boolean(editModel?.craftNote && editModel.note));
    stage.current = null;
    setPreviewStarted(false);
    setChosenKit(undefined);
    manualName.current = false;

    if (editModel) {
      originalLinks.current = [];
      verifyCurrentKit.current = false;
      reset(modelToForm(editModel));
      photos.init(editModel.photos, editModel.kitId && !editModel.cover?.photo && !editModel.photos?.length ? undefined : editModel.cover?.url, editModel.cover?.photo);
      // M2-b 标签预填：关系表读回（modPartIds + 自由文本行）
      if (modPartsOn) {
        let active = true;
        setTagStatus("loading");
        listModTagsByLegacy(editModel.id, true, ownerId).then((tags) => {
          if (!active) return;
          originalLinks.current = tags;
          setValue("modPartIds", tags.map(t => t.modPartId).filter(Boolean));
          const text = noteText(tags);
          setValue("modNote", text.length > 200 ? "" : text);
          setTagStatus("ready");
        }).catch(() => { if (active) setTagStatus("error"); });
        return () => { active = false; };
      }
      return;
    }
    photos.reset(); // 新建态：上次会话的图片选择不残留（草稿只保文本字段）
    if (initialKit) {
      // 专属型号仅保留关联，藏品名称由本人填写，避免把专属标题和图库发给工具库。
      reset({ ...ADD_ITEM_DEFAULT, ...(siteKit(initialKit.id) ? selectSiteKit([], initialKit.id) : productTags(initialKit)) });
      return;
    }
    const saved = draft.readDraft();
    // 空白草稿不继承上一次的收藏状态。有实际内容时保留用户的选择。
    if (saved && (saved.name?.trim() || saved.brand || saved.note?.trim() || saved.craftNote?.trim() ||
        saved.kitId || saved.price != null || saved.modNote || saved.productLine || saved.modPartIds?.length ||
        saved.marketPartIds?.length || saved.coverIndex || (saved.boxes && saved.boxes !== 1))) {
      setBothTexts(Boolean(saved.craftNote && saved.note));
      // 旧草稿可能携带已废除状态（building/sealed），恢复前归一为新四值
      // 旧草稿的空价格经 JSON 序列化后为 null，0 元仍是有效价格。
      reset({
        ...ADD_ITEM_DEFAULT, ...saved, isPublic: false,
        privateThought: saved.privateThought ?? Boolean(saved.note),
        price: saved.price ?? undefined,
        status: saved.status ? normalizeCabinetStatus(saved.status) : ADD_ITEM_DEFAULT.status,
      });
      toast.show("已恢复上次未提交的草稿", "info");
    } else reset({ ...ADD_ITEM_DEFAULT, privateThought: saved?.privateThought ?? false });
    // 仅在打开（或编辑目标变化）时执行
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, editModel, editKey, ownerId, reset]);

  /* 提交用封面派生：
     - 编辑态且图片区/预设都未动 → 保留原封面（含 photo 选中键与 url，避免误改）
     - 有图 → 浅灰占底（照片本身即视觉主体；cover.photo 选中键由 api 层按
       coverIndex 从上传响应回写——服务端 filename 与本地不同名，前端不猜）
     - 无自传图 → 优先使用模型库图片，缺图时保留原有占位 */
  const cover = useMemo<CoverStyle>(() => {
    if (isEdit && !photos.touched && editModel?.cover && (photos.entries.length || (!kitId && !editModel.kitId))) {
      return editModel.cover;
    }
    if (photos.entries.length) {
      return { gradient: ["#e6eaf0", "#f2f5f8"], emoji: undefined };
    }
    if (isEdit && !photos.touched && kitId && kitId === editModel?.kitId && !libraryImage && editModel.cover) return editModel.cover;
    const base = PRESET_COVERS[coverIndex % PRESET_COVERS.length];
    return libraryImage ? { ...base, url: libraryImage } : base;
  }, [photos.touched, photos.entries.length, libraryImage, kitId, coverIndex, isEdit, editModel]);

  // 主记录已保存时只补关系。等待期间不得再提交主表、重新上传照片或重复创建藏品。
  const syncTags = async (saved: OwnedModel, data: AddItemFormValues, session: typeof editSession.current) => {
    if (!modPartsOn || tagStatus !== "ready" || (!isEdit && !data.modPartIds.length && !data.modNote)) return true;
    if (editSession.current !== session) return false;
    const before = editModel ? originalLinks.current : undefined;
    const baseline = before?.map(t => t.modPartId).filter(Boolean) ?? [];
    const retry = () => syncOwnedModTags(saved.id, data.modPartIds, data.modNote, ownerId, baseline, before).catch(() => false);
    const ok = await retry();
    if (session !== editSession.current) return false;
    if (!ok) {
      if (!isEdit && !initialKit) draft.clearDraft();
      setIncomplete({ saved, retry });
    }
    return ok;
  };

  /** 提交：busyRef 防连点重复入库；成功 = 清草稿 + 重置 + 通知父组件更新列表；
   *  失败 = 保留填写内容并以可重试 toast 反馈（规范 §04.2 错误态约束） */
  const onSubmit = handleSubmit(async (data) => {
    if (localOnly && (!localEdit || !editModel || !editSession.current.source)) return;
    if (incomplete || tagStatus === "loading" || busyRef.current || loadingDraft || failedEdit || photos.reading) return;
    if (tagStatus === "error" && editModel && (editModel.kitId ?? "") !== (data.kitId ?? "")) {
      toast.show("未能读取原型号关联，请重新打开后再更换型号", "error");
      return;
    }
    if (data.modPartIds.some(siteKit) && !modPartsOn && !localOnly) {
      toast.show("型号关联暂不可用，请稍后重试", "error");
      return;
    }
    busyRef.current = true;
    const session = editSession.current;
    let backup: EditDraft | null = null;
    let confirmedPhotos: OwnedModel["photos"];
    // 共有字段归一（新建/编辑同一取值规则）
    const boxes = clamp(Math.round(data.boxes), 1, 99); // 99 = 展柜统计行显示位数上限
    // 入手价格（选填）：兼容旧表单的 NaN，归一为未填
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
        const edit = photos.buildEdit();
        if (localEdit) {
          backup = await backupBeforeSubmit(editModel, data);
          if (editSession.current !== session) return;
          if (localOnly && backup) {
            toast.show(backup.album ? "文字和照片已存本机，联网后可继续保存" : "文字草稿已存本机");
            return;
          }
          if (localOnly || !navigator.onLine) throw Error("网络已断开");
        }
        // 编辑：保留 id/ownerId/addedAt/progress/buildLog 等，只改表单可编辑字段
        const updated: OwnedModel = {
          ...editModel,
          baseUpdated: session.base,
          kitId: data.kitId ?? "",
          productLine: data.productLine ?? "",
          marketPartIds: data.marketPartIds ?? [],
          modelName: data.name,
          isPublic: data.isPublic === true,
          brand: data.brand || undefined, // zod 契约已 trim
          status: data.status,
          cover: photos.touched && !edit && entry?.filename ? { ...cover, photo: entry.filename, url: entry.src } : cover,
          boxes,
          price,
          note: data.note || undefined, // zod 契约已 trim
          craftNote: data.craftNote || undefined,
          ...previews,
        };
        // 批次13④：PhotoEdit 契约（null = 未动图，api 层不发文件键——P-I3.a 语义）；
        // coverIndex 指向终态 [keep..., add...]（重传会重命名 kept，选中键由 api 层回写）
        const saved = await saveOwnedModel(updated, edit, edit ? photos.coverIndexOf() : null,
          apiConfig.backend !== "mock" && !!editModel.isPublic !== !!updated.isPublic, (version, list, kits) => {
            if (editSession.current !== session) return;
            session.base = version;
            confirmedPhotos = list;
            if (kits) {
              originalLinks.current = [...originalLinks.current.filter(tag => !kitReference(tag.modPartId)), ...kits];
              verifyCurrentKit.current = true;
            }
          }, modPartsOn && tagStatus === "ready"
            ? kitChangeForEdit(originalLinks.current, updated.kitId, data.modPartIds, verifyCurrentKit.current) : undefined);
        if (localEdit) await finishEditDraft(editKey, session.id).catch(() => {
          toast.show("云端已保存，本机草稿清理失败", "info");
        });
        if (editSession.current !== session) return;
        setFailedEdit(null);
        saveLabels(saved.id);
        if (!await syncTags(saved, data, session)) return;
        reset(ADD_ITEM_DEFAULT);
        photos.reset();
        const previewOnly = apiConfig.backend === "mock" && !previews.photos && entry?.kind === "new";
        toast.show(previewOnly ? "照片仅在当前页面预览" : "藏品已更新");
        if (entry && stage.current?.id === entry.key && saved.cover.url) remember(saved,stage.current.value);
        onUpdated?.(previewOnly ? { ...saved, cover: { ...saved.cover, url: entry.src } } : saved);
        onClose();
      } else {
        const newItem: OwnedModel = {
          id: creationId.current ||= uid("om"),
          ownerId,
          kitId: data.kitId,
          productLine: data.productLine,
          marketPartIds: data.marketPartIds,
          modelName: data.name,
          isPublic: data.isPublic === true,
          brand: data.brand || undefined,
          status: data.status,
          cover,
          addedAt: createdAt.current ||= new Date().toISOString(),
          boxes,
          price,
          note: data.note || undefined,
          craftNote: data.craftNote || undefined,
          ...previews,
        };
        const files = photos.entries
          .filter((e) => e.kind === "new" && e.file)
          .map((e) => e.file as File);
        const coverIndex = photos.coverIndexOf() ?? 0;
        const { saved, queued } = await addOrQueue({
          item: newItem, files, coverIndex, parts: data.modPartIds ?? [], modNote: data.modNote ?? "",
        });
        saveLabels(saved.id);
        if (queued) {
          if (!initialKit) draft.clearDraft();
          reset(ADD_ITEM_DEFAULT);
          photos.reset();
          onAdded(saved);
          onClose();
          toast.show("已存本机，等待上传", "info");
          return;
        }
        if (!await syncTags(saved, data, session)) return;
        if (entry && stage.current?.id === entry.key && saved.cover.url) remember(saved,stage.current.value);
        // 成功：清草稿、重置表单、通知父组件（用带 photos/cover.url 的返回值）
        if (!initialKit) draft.clearDraft();
        reset(ADD_ITEM_DEFAULT);
        photos.reset();
        if (apiConfig.backend === "mock" && entry && !saved.cover.url) {
          // 演示页只在内存中显示照片，避免把大图写入本地草稿或占满存储。
          const pet = useMascotStore.getState();
          if (featureFlags.mascot && pet.enabled) pet.setBubble(welcomeLine(saved.modelName) + " 照片仅在当前页面预览");
          else toast.show("已入柜，照片仅在当前页面预览");
          onAdded({
            ...saved,
            cover: { ...saved.cover, url: entry.src, photo: entry.key },
            photos: photos.entries.map(e => ({ filename: e.key, url: e.src, urlLg: e.src, urlFull: e.src })),
          });
        } else {
          const pet = useMascotStore.getState();
          if (files.length && !saved.cover.url) {
            toast.show("藏品已入库，照片未同步，请编辑补传");
          } else if (featureFlags.mascot && pet.enabled) {
            pet.setBubble(welcomeLine(saved.modelName));
          } else {
            toast.show("藏品已入库");
          }
          onAdded(saved);
        }
        onClose();
      }
    } catch (err) {
      if (confirmedPhotos && backup?.album)
        await finishEditDraft(editKey, backup.id, confirmedPhotos.map(p => p.filename)).catch(() => {});
      if (editModel && editSession.current !== session) return;
      let message = err instanceof Error ? err.message : "保存失败，请重试";
      if (confirmedPhotos) {
        const chosen = confirmedPhotos[photos.coverIndexOf() ?? 0];
        photos.init(confirmedPhotos, undefined, chosen?.filename);
        if (chosen) photos.pickCover(chosen.filename);
        message = "照片已上传，封面未确认，请重试保存";
      }
      const hint = !localEdit ? "" : !backup ? "。本机存储不足或不可用，请保留当前页面"
        : backup.album ? "。文字和照片已存本机，联网后可继续保存" : "。文字草稿已存本机";
      toast.show(message + hint, "error");
    } finally {
      busyRef.current = false;
    }
  });

  if (incomplete) {
    const finish = () => {
      if (isEdit) onUpdated?.(incomplete.saved);
      else onAdded(incomplete.saved);
      onClose();
    };
    const retryLinks = async () => {
      if (busyRef.current) return;
      const session = editSession.current;
      busyRef.current = true;
      setRetrying(true);
      try {
        const ok = await incomplete.retry();
        if (editSession.current !== session) return;
        if (ok) {
          toast.show("关联已保存");
          finish();
        } else toast.show("尚未确认关联，请联网重试或稍后编辑核对", "error");
      } finally {
        busyRef.current = false;
        setRetrying(false);
      }
    };
    return <Sheet open={open} title="藏品已保存" onClose={() => { if (!retrying) finish(); }}>
      <div className={styles.fields}>
        <p role="alert">型号、改件或备注尚未全部确认。重试只补充关联，不会重复入柜。关闭后请在藏品中重新核对。</p>
        <Button onClick={retryLinks} disabled={retrying}>{retrying ? "正在核对…" : "重试保存关联"}</Button>
        <Button variant="secondary" disabled={retrying} onClick={finish}>稍后编辑</Button>
      </div>
    </Sheet>;
  }

  /* 状态选项复用展柜筛选元数据，但剔除"全部"——表单选的是单件确定状态 */
  const statusChips = cabinetStatusFilters.filter((f) => f.key !== "all");

  return (
    <Sheet className={isEdit ? styles.sheet : [styles.sheet, styles.create].join(" ")} open={open} full={isEdit ? undefined : true} dismissFromFull={!isEdit}
      toggleOnGrip={isEdit} onClose={picking ? finishPicking : onClose}
      onStepBack={picking ? finishPicking : undefined} title={picking ? "从模型库选择" : isEdit ? "编辑藏品" : "添加藏品"}>
      {picking && <CollectionTagPicker library={{ owned, selected: catalogKit, existing: isEdit, keepName: manualName.current }} initial={{ name, brand, kitId, productLine, modPartIds, marketPartIds }}
        allowParts={modPartsOn && tagStatus === "ready"} cancel={finishPicking}
        onSave={(tags, kit) => {
          if (kit || tags.kitId !== kitId) setChosenKit(kit);
          setValue("name", tags.name, { shouldValidate: !!tags.name });
          setValue("brand", tags.brand, { shouldValidate: true });
          setValue("productLine", tags.productLine);
          setValue("kitId", tags.kitId);
          setValue("modPartIds", tags.modPartIds);
          setValue("marketPartIds", tags.marketPartIds, { shouldValidate: true });
          finishPicking();
        }} />}
      <div className={styles.fields} hidden={picking}>
        {editModel && failedEdit && <div>
          <p>{failedEdit.base !== editModel.baseUpdated ? "云端版本已变化，请核对照片和文字后再保存。" : "上次修改尚未确认。"}
            {failedEdit.album?.confirmed ? "照片已上传，可恢复封面选择。" :
              failedEdit.album?.files.length ? `本机保留了 ${failedEdit.album.files.length} 张照片。` : null}</p>
          <Button variant="soft" disabled={photos.reading || tagStatus === "loading"} onClick={async () => {
            const session = editSession.current;
            try {
              if (localOnly && failedEdit.album?.confirmed) throw Error("照片已上传，请联网核对云端相册后再恢复封面");
              if (failedEdit.album && !await photos.restoreAlbum(failedEdit.album)) return;
              if (session !== editSession.current) return;
              const restored = restoreValues(failedEdit, getValues(), editModel.baseUpdated, tagStatus === "ready");
              reset(restored);
              if (failedEdit.base === editModel.baseUpdated && failedEdit.labels != null) setLabels(failedEdit.labels);
              setBothTexts(Boolean(restored.craftNote && restored.note));
              setFailedEdit(null);
            } catch (error) {
              if (session === editSession.current) toast.show(error instanceof Error ? error.message : "草稿读取失败", "error");
            }
          }}>{failedEdit.album ? "恢复图文草稿" : "恢复文字草稿"}</Button>
          {!localOnly && <Button variant="secondary" disabled={photos.reading} onClick={() => setFailedEdit(null)}>使用当前内容</Button>}
        </div>}
        <div className={styles.sources} data-empty={!entry && !libraryImage && !kitId}>
          <MultiPhotoPicker
            cabinet
            libraryImage={libraryImage}
            entries={photos.entries}
            coverKey={photos.effectiveCoverKey()}
            presets={PRESET_COVERS}
            presetIndex={coverIndex}
            maxFiles={uploadConfig.maxPhotos}
            busy={isSubmitting || photos.reading}
            onAddFiles={photos.addFiles}
            onRemove={photos.removeEntry}
            onPickCover={photos.pickCover}
            onSelectPreset={i => setValue("coverIndex", i)}
          />
          {!localOnly && <section>
            <KitSelector library label="从模型库选择" owned={owned} triggerRef={tagTrigger}
              hint={kitId ? undefined : entry ? "保留照片，补全资料" : "带入图片、名称和标签"}
              onOpenLibrary={() => setPicking(true)}
              selected={catalogKit} value={kitId ? [kitId] : []}
              onChange={ids => {
                if (ids.length) return;
                const tags = {name, brand, productLine, kitId};
                const next = isEdit ? editProduct(tags) : detachProduct(tags, catalogKit, manualName.current);
                setValue("kitId", "");
                setValue("name", next.name);
                setValue("brand", next.brand);
                setValue("productLine", next.productLine);
                setChosenKit(undefined);
              }}
            />
            {!!libraryLabels.length && (
              <div className={styles.libraryLabels} aria-label="模型标签">
                {[...new Set(libraryLabels)].map(text => <span key={text}>#{text}</span>)}
              </div>
            )}
            {modPartIds.some(id => id.startsWith("hidden")) && <p role="status" className="lm-meta">{unavailable}，可在模型库选择中移除或更换。</p>}
            {tagStatus === "error" && <span role="status" className="lm-meta">原型号和改件关联未加载，保存时会保留</span>}
            {errors.brand || errors.modPartIds || errors.marketPartIds || errors.productLine ?
              <span className="lm-field__error">{errors.brand?.message || errors.modPartIds?.message || "请检查标签"}</span> : null}
          </section>}
        </div>

        {/* ---- 第二步：名称（新建有图时可留空） ---- */}
        <section className="lm-field">
          <label className="lm-field__label" htmlFor="item-name">藏品名称 <small>{kitId ? "可修改" : suggestedName ? "留空自动命名" : isEdit ? "必填" : "选模型自动填写"}</small></label>
          <div className={styles.nameLine}>
            <input
              id="item-name"
              className={`lm-input ${errors.name ? "lm-input--error" : ""}`}
              maxLength={60}
              aria-invalid={Boolean(errors.name && !suggestedName)}
              {...register("name", { onChange: e => { manualName.current = !!e.target.value.trim(); } })}
            />
          </div>
          {errors.name && !suggestedName ? <span className="lm-field__error">{errors.name.message}</span> : null}
        </section>

        <section className="lm-field">

          <div className={styles.thoughtHeader}>
            <span className="lm-field__label">藏品可见范围</span>
            <div role="group" aria-label="藏品可见范围" className={styles.visibility}>
              <button type="button" aria-pressed={!isPublic} onClick={() => setValue("isPublic", false, { shouldDirty: true })}>仅自己</button>
              <button type="button" aria-pressed={isPublic} onClick={() => setValue("isPublic", true, { shouldDirty: true })}>公开展示</button>
            </div>
          </div>
          <small>{isPublic ? "公开文字和图片可送阿里云 AI 审核。通过后，原公开图集、进展与留言也会展示。价格和私人心得仅自己可见。" : "整件藏品仅自己可见，不送公开审核。以后公开时，请检查心得和图集。"}</small>
        </section>
        <section className="lm-field">
          <div className={styles.thoughtHeader}>
            <label className="lm-field__label" htmlFor="item-note">藏品心得</label>
            {bothTexts ? (
              <button type="button" className={styles.legacyThought} onClick={() => changeVisibility(!isPrivate)}>
                {isPrivate ? "正在编辑私人心得 · 切换到公开" : "正在编辑公开心得 · 切换到私人"}
              </button>
            ) : (
              <div role="group" aria-label="心得可见范围" className={styles.visibility}>
                <button type="button" aria-pressed={!isPrivate} onClick={() => changeVisibility(false)}>
                  <IconGlobe size={15} />公开
                </button>
                <button type="button" aria-pressed={isPrivate} onClick={() => changeVisibility(true)}>
                  <IconLock size={15} />仅自己可见
                </button>
              </div>
            )}
          </div>
          <textarea
            key={textField}
            id="item-note"
            className={`lm-textarea ${styles.thoughts} ${errors[textField] ? "lm-input--error" : ""}`}
            maxLength={500}
            aria-invalid={Boolean(errors[textField])}
            {...register(textField)}
          />
          {!isEdit && <span className={styles.count}>{thoughtLength} / 500</span>}
          {errors[textField] && <span className="lm-field__error">{errors[textField]?.message}</span>}
        </section>


        <section className={styles.attributes}>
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
              {...register("price", { setValueAs: value => value === "" || value == null ? undefined : Number(value) })}
            />
            {errors.price ? <span className="lm-field__error">{errors.price.message}</span> : null}
          </div>
          {journal?.own&&journal.ready&&<label className={styles.customTags}><span className="lm-field__label">自定义标签（公开展示时访客可见）</span><input className="lm-input" placeholder="例如 机甲 重涂，空格分隔" maxLength={120} value={labels} onChange={e=>setLabels(e.target.value)}/></label>}
          {modPartsOn && tagStatus === "ready" ? (
            <div className="lm-field">
              <label className="lm-field__label" htmlFor="item-modnote">其他改件（选填）</label>
              <input
                id="item-modnote"
                className="lm-input"
                readOnly={isEdit && noteText(originalLinks.current).length > 200}
                placeholder={isEdit && noteText(originalLinks.current).length > 200 ? "历史说明超过 200 字，原样保留" : "其他改件（选填）"}
                maxLength={200}
                {...register("modNote")}
              />
              {errors.modNote ? <span className="lm-field__error">{errors.modNote.message}</span> : null}
            </div>
          ) : null}
          {/* 盒数 1-99 与提交侧 clamp 上限一致（§04.1：输入约束前后双保险） */}
          <div className="lm-field">
            <label className="lm-field__label" htmlFor="item-boxes">同型号盒数</label>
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
          {!isEdit && !initialKit && <BatchEntry close={onClose} />}
        </section>
        {!localOnly && featureFlags.cabinetPosters && open && entry && (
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

      </div>
      {!picking && <footer className={styles.footer}>
        <span>{offlineSaved ? "草稿已存本机" : entry ? isPublic ? "原照可能公开" : "仅自己可见" : kitId ? libraryImage ? "使用模型库图片" : "可无图入柜" : isEdit ? "" : "文字自动存草稿"}</span>
        <Button disabled={photos.reading || isSubmitting || loadingDraft || !!failedEdit || tagStatus === "loading"} aria-busy={isSubmitting || undefined} onClick={onSubmit}>
          {isSubmitting ? "保存中…" : photos.reading ? photos.progress || "读取中…" : localOnly ? "存到本机" : (isEdit ? "保存修改" : "保存入库") + (photos.progress ? " · "+photos.progress : "")}
        </Button>
      </footer>}
    </Sheet>
  );
}
