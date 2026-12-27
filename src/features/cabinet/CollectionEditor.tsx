"use client";

/**
 * 收藏集编辑器（规范 §04.2 / §05.3）—— M4：react-hook-form + useFieldArray
 * - 手机友好的纵向模块编辑：标题 / 段落 / 藏品组 / 心愿单 / 横幅 / 分隔线
 * - 收藏集 = 已拥有的藏品 + 期望拥有的模型（心愿单），可同集编排
 * - 支持排序、草稿（自动保留）、预览（与公开页同一渲染器）、公开发布
 * - 藏品组"引用"藏品而非重复上传（底层藏品数据唯一）；
 *   心愿单为快照内嵌（心愿对象尚不属于用户，记录当下意愿）
 * - 首版不做自由画布
 * M4 改造要点：
 * - 标题/副标题/封面/模块列表全部纳入 RHF 契约（zod 单一来源）；
 *   模块列表用 useFieldArray（append/swap/remove/update），文本块直接 register
 * - 草稿自动保存 = watch 订阅即写（仅新建时；编辑已发布内容不打扰原稿）
 * - 心愿选择器/藏品选择器等"挑选暂存"仍为局部 UI 状态（不属于发布数据契约）
 *
 * 2026-10 模块化重构拆分导览：
 * - BlockList.tsx          —— 模块列表 + 六块型行内编辑控件（BLOCK_KIND_LABEL 随迁）
 * - ModelPicker.tsx        —— 藏品选择器（内嵌展开，§04.2 模态禁止多层嵌套）
 * - WishPicker.tsx         —— 心愿选择器（型号库勾选 / 手动录入，挑选暂存状态内化）
 * - collectionPresets.ts   —— BANNER/SET_COVER/WISH_COVER 三组预设（与 PRESET_COVERS 归拢）
 * - @/lib/useDraftForm.ts  —— 草稿生命周期共享 hook（watch 即写/skip 吞写/读与清）
 * 本文件保留：useForm + useFieldArray + open 初始化编排 + 块操作 + 提交 + 预览快照。
 */
import { zodResolver } from "@hookform/resolvers/zod";
import { useEffect, useMemo, useRef, useState } from "react";
import { useFieldArray, useForm } from "react-hook-form";
import Sheet from "@/components/ui/Sheet";
import Button from "@/components/ui/Button";
import Cover from "@/components/ui/Cover";
import { IconPlus } from "@/components/ui/Icons";
import CollectionBlocks from "@/features/cabinet/CollectionBlocks";
import { useToast } from "@/components/ui/Toast";
import { saveCollectionSet } from "@/lib/api";
import { storageKeys } from "@/lib/config";
import { collectionSetFormSchema, SET_FORM_DEFAULT, type CollectionSetFormValues } from "@/lib/formSchemas";
import type {
  BuildModelSummary,
  CollectionBlock,
  CollectionSet,
  OwnedModel,
  WishItem,
} from "@/lib/types";
import useDraftForm from "@/lib/useDraftForm";
import { formatDate, uid } from "@/lib/utils";
import BlockList from "./BlockList";
import ModelPicker from "./ModelPicker";
import WishPicker from "./WishPicker";
import { BANNER_PRESETS, SET_COVER_PRESETS } from "./collectionPresets";

/* 表单契约见 @/lib/formSchemas（zod 单一来源：校验文案 + 类型 + 草稿结构；
   blocks 复用 schemas.ts 的 collectionBlockSchema，与远程行契约保持同构） */

interface CollectionEditorProps {
  open: boolean;
  onClose: () => void;
  ownerId: string;
  ownerHandle: string;
  /** 可引用的自有藏品（含虚拟区外的实体藏品） */
  ownModels: OwnedModel[];
  /** 型号库（心愿单可从中挑选期望拥有的模型；缺省时仅支持手动录入） */
  catalogModels?: BuildModelSummary[];
  /** 传入表示编辑已有收藏集；不传为新建 */
  editingSet?: CollectionSet | null;
  onSaved: (set: CollectionSet) => void;
}

export default function CollectionEditor({
  open,
  onClose,
  ownerId,
  ownerHandle,
  ownModels,
  catalogModels,
  editingSet,
  onSaved,
}: CollectionEditorProps) {
  const {
    register,
    control,
    handleSubmit,
    watch,
    setValue,
    getValues,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<CollectionSetFormValues>({
    resolver: zodResolver(collectionSetFormSchema),
    defaultValues: SET_FORM_DEFAULT,
    reValidateMode: "onChange", // 首次提交报错后，边改边消错
  });
  const { fields, append, remove, swap, update } = useFieldArray({ control, name: "blocks" });

  const [isPublic, setPublic] = useState(false);
  const [preview, setPreview] = useState(false);
  const [picking, setPicking] = useState(false); // 藏品选择器开关
  const toast = useToast();
  const creationId = useRef("");
  const busyRef = useRef(false); // 防重复提交（异步发布期间）

  /* ---- 心愿选择器开关状态 ----
     wishPicker.blockId 为 null 表示新建心愿单模块，否则为向已有模块追加。
     挑选暂存（tab/待添加列表/手动录入表单）已内化进 WishPicker：
     条件挂载 = 每次打开全新 state，等价于原 openWishPicker 的显式重置 */
  const [wishPicker, setWishPicker] = useState<{ blockId: string | null } | null>(null);

  /* 草稿生命周期：编辑已发布内容时 autoSave 关闭（不打扰原稿，
     原 watch 回调内 if (editingSet) return 守卫的布尔化） */
  const draft = useDraftForm<CollectionSetFormValues>({
    key: storageKeys.setEditorDraft + ":user:" + ownerId,
    watch,
    autoSave: !editingSet,
  });

  /* 编辑区需要即时响应的字段（封面选中态等） */
  const coverIndex = watch("coverIndex");

  /* 打开时初始化：编辑已有 → 载入其内容；新建 → 尝试恢复草稿 */
  useEffect(() => {
    if (!open) { creationId.current = ""; return; }
    setPreview(false);
    setPicking(false);
    setWishPicker(null);
    draft.skipNextSave(); // 初始化 reset 不算"用户编辑"，不写草稿
    setPublic(editingSet?.isPublic === true);
    if (editingSet) {
      reset({
        title: editingSet.title ?? "",
        subtitle: editingSet.subtitle ?? "",
        // CollectionSet 存 cover 对象无索引反查，编辑回载取预设 0 为近似
        //（封面区选中态仅作编辑起点，保存时按当时选择重新落盘）
        coverIndex: 0,
        blocks: (editingSet.blocks ?? []) as CollectionSetFormValues["blocks"],
      });
      return;
    }
    const saved = draft.readDraft((s) => Array.isArray(s.blocks));
    if (saved) {
      reset({ ...SET_FORM_DEFAULT, ...saved });
      toast.show("已恢复收藏集草稿", "info");
    } else {
      reset(SET_FORM_DEFAULT);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, editingSet?.id, reset]);

  /* 块操作（useFieldArray）：添加 / 上移 / 下移 / 删除；文本编辑走 register */
  const addBlock = (block: Omit<CollectionBlock, "id">) =>
    append({ ...block, id: uid("b") } as CollectionSetFormValues["blocks"][number]);

  const moveBlock = (index: number, dir: -1 | 1) => {
    const target = index + dir;
    if (target < 0 || target >= fields.length) return;
    swap(index, target);
  };

  /* ---- 心愿单操作（挑选过程在 WishPicker 内完成，这里只承接确认结果） ---- */

  /** 确认挑选：合并进目标块（null = 新建 wishlist 块）。
   *  pending 由 WishPicker 提交（其卸载即清空暂存，无需再显式重置） */
  const confirmWishes = (pending: WishItem[]) => {
    if (pending.length === 0) return;
    const target = wishPicker?.blockId ?? null;
    if (target === null) {
      addBlock({ kind: "wishlist", wishes: pending });
    } else {
      const idx = fields.findIndex((f) => f.id === target);
      if (idx >= 0) {
        const cur = getValues(`blocks.${idx}`);
        update(idx, { ...cur, wishes: [...(cur.wishes ?? []), ...pending] });
      }
    }
    setWishPicker(null);
  };

  /** 从块中移除单条心愿 */
  const removeWish = (blockId: string, wishId: string) => {
    const idx = fields.findIndex((f) => f.id === blockId);
    if (idx < 0) return;
    const cur = getValues(`blocks.${idx}`);
    update(idx, { ...cur, wishes: (cur.wishes ?? []).filter((w) => w.id !== wishId) });
  };

  /* 藏品查找表（预览渲染 + BlockList 引用展示用） */
  const modelsById = useMemo(() => {
    const map: Record<string, OwnedModel | undefined> = {};
    for (const m of ownModels ?? []) map[m.id] = m;
    return map;
  }, [ownModels]);

  const onSubmit = handleSubmit(async (data) => {
    if (busyRef.current) return;
    if (isPublic && data.blocks.some(block => block.kind === "models" && block.modelIds?.some(id => {
      const model = modelsById[id];
      return model && (!model.isPublic || !!model.reviewKey);
    }))) {
      toast.show("请移除尚未公开的藏品，或保存为仅自己可见", "error");
      return;
    }
    busyRef.current = true;
    const set: CollectionSet = {
      id: editingSet?.id ?? (creationId.current ||= uid("set")),
      ownerId,
      ownerHandle,
      baseUpdated: editingSet?.baseUpdated,
      title: data.title,
      subtitle: data.subtitle.trim() || undefined,
      cover: SET_COVER_PRESETS[data.coverIndex % SET_COVER_PRESETS.length],
      blocks: data.blocks as CollectionBlock[],
      updatedAt: new Date().toISOString(),
      isPublic,
    };
    try {
      const result = await saveCollectionSet(set);
      // 成功：清草稿、重置表单、通知父组件
      if (!editingSet) draft.clearDraft();
      reset(SET_FORM_DEFAULT);
      toast.show(isPublic ? "收藏集已提交公开审核" : "已保存，仅自己可见");
      onSaved(result.saved);
      onClose();
    } catch (err) {
      // 失败：保留编辑内容，提供重试（规范 §04.2）
      toast.show(err instanceof Error ? err.message : "发布失败，请重试", "error", () => {
        void onSubmit();
      });
    } finally {
      busyRef.current = false;
    }
  });

  /* 预览快照：预览模式下不可编辑，取切换瞬间的表单值即可 */
  const snapshot = preview ? getValues() : null;

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={editingSet ? "编辑收藏集" : "新建收藏集"}
      headerExtra={
        <button type="button" className="lm-btn lm-btn--soft lm-btn--sm" onClick={() => setPreview((p) => !p)}>
          {preview ? "返回编辑" : "预览"}
        </button>
      }
    >
      {snapshot ? (
        /* ---------- 预览模式：与公开页共用渲染器，所见即所得 ---------- */
        <div className="lm-col" style={{ gap: 16 }}>
          <Cover cover={SET_COVER_PRESETS[snapshot.coverIndex % SET_COVER_PRESETS.length]} ratio="16-9" artSize={48} rounded />
          <div>
            <h2 style={{ fontSize: 21, fontWeight: 800 }}>{snapshot.title || "（未命名收藏集）"}</h2>
            {snapshot.subtitle ? <p className="lm-muted">{snapshot.subtitle}</p> : null}
          </div>
          <CollectionBlocks blocks={snapshot.blocks as CollectionBlock[]} modelsById={modelsById} />
        </div>
      ) : (
        /* ---------- 编辑模式 ---------- */
        <div className="lm-col" style={{ gap: 16 }}>
          {/* ---- 基本信息：标题 / 副标题（maxLength 30/50 与 formSchemas 的
                 zod 上限双保险：前端限输入、契约限提交） ---- */}
            <label><input type="checkbox" checked={isPublic} onChange={e => setPublic(e.target.checked)} /> 公开此收藏集</label>
            <small>{isPublic ? "收藏集中的文字和图片可送阿里云 AI 审核。请勿加入私人信息。" : "仅自己可见，不送公开审核。"}</small>
          <div className="lm-field">
            <label className="lm-field__label" htmlFor="set-title">标题 *</label>
            <input
              id="set-title"
              className={`lm-input ${errors.title ? "lm-input--error" : ""}`}
              placeholder="如：我的机甲之路"
              maxLength={30}
              aria-invalid={Boolean(errors.title)}
              {...register("title")}
            />
            {errors.title ? <span className="lm-field__error">{errors.title.message}</span> : null}
          </div>
          <div className="lm-field">
            <label className="lm-field__label" htmlFor="set-subtitle">副标题（选填）</label>
            <input
              id="set-subtitle"
              className={`lm-input ${errors.subtitle ? "lm-input--error" : ""}`}
              placeholder="一句话介绍这个专题"
              maxLength={50}
              aria-invalid={Boolean(errors.subtitle)}
              {...register("subtitle")}
            />
            {errors.subtitle ? <span className="lm-field__error">{errors.subtitle.message}</span> : null}
          </div>
          {/* ---- 封面：四方案 56px 定宽一行排开（与 AddItemSheet 的 84px
                 自适应 8 列网格场景不同——收藏集预设仅 4 个且无照片上传，
                 两处 DOM 差异大，不强行复用 CoverPicker，保持逐字节等价） ---- */}
          <div className="lm-field">
            <span className="lm-field__label">封面</span>
            <div className="lm-row" style={{ gap: 8 }}>
              {SET_COVER_PRESETS.map((c, i) => (
                <button
                  key={i}
                  type="button"
                  aria-label={`封面方案 ${i + 1}`}
                  aria-pressed={coverIndex === i}
                  onClick={() => setValue("coverIndex", i)}
                  style={{
                    width: 56, borderRadius: 10, overflow: "hidden", padding: 0, cursor: "pointer",
                    border: coverIndex === i ? "2px solid var(--lemo-primary)" : "2px solid transparent",
                    background: "none",
                  }}
                >
                  <Cover cover={c} ratio="1-1" artSize={20} />
                </button>
              ))}
            </div>
          </div>

          {/* ---- 模块列表（纵向编排 + 排序 + 六块型行内编辑，见 BlockList） ---- */}
          <BlockList
            fields={fields}
            register={register}
            modelsById={modelsById}
            onMove={moveBlock}
            onRemove={remove}
            onRemoveWish={removeWish}
            onOpenWishPicker={(blockId) => setWishPicker({ blockId })}
          />

          {/* ---- 添加模块按钮组（六块型入口；藏品组/心愿单先开挑选器再建块） ---- */}
          <div className="lm-row" style={{ flexWrap: "wrap", gap: 8 }}>
            <Button variant="soft" size="sm" onClick={() => addBlock({ kind: "title", text: "" })}><IconPlus size={14} /> 章节标题</Button>
            <Button variant="soft" size="sm" onClick={() => addBlock({ kind: "paragraph", text: "" })}><IconPlus size={14} /> 段落</Button>
            <Button variant="soft" size="sm" onClick={() => setPicking(true)}><IconPlus size={14} /> 藏品组</Button>
            <Button variant="soft" size="sm" onClick={() => setWishPicker({ blockId: null })}><IconPlus size={14} /> 心愿单</Button>
            <Button
              variant="soft"
              size="sm"
              onClick={() => addBlock({ kind: "banner", cover: BANNER_PRESETS[fields.length % BANNER_PRESETS.length] })}
            >
              <IconPlus size={14} /> 横幅
            </Button>
            <Button variant="soft" size="sm" onClick={() => addBlock({ kind: "divider" })}><IconPlus size={14} /> 分隔线</Button>
          </div>

          {/* ---- 藏品选择器（内嵌展开；勾选暂存内化于 ModelPicker，
                 条件挂载 = 每次打开全新 state，等价原打开前清空） ---- */}
          {picking ? (
            <ModelPicker
              ownModels={ownModels}
              onConfirm={(ids) => {
                addBlock({ kind: "models", modelIds: ids });
                setPicking(false);
              }}
              onCancel={() => setPicking(false)}
            />
          ) : null}

          {/* ---- 心愿选择器（型号库勾选 / 手动录入；挑选暂存内化于 WishPicker） ---- */}
          {wishPicker ? (
            <WishPicker
              catalogModels={catalogModels}
              onConfirm={confirmWishes}
              onCancel={() => setWishPicker(null)}
            />
          ) : null}

          <Button block loading={isSubmitting} onClick={onSubmit}>
            {isSubmitting ? "保存中…" : isPublic ? "提交公开展示" : "保存为仅自己可见"}
          </Button>
          <p className="lm-meta" style={{ textAlign: "center" }}>
            本机草稿 · {formatDate(new Date().toISOString())}
          </p>
        </div>
      )}
    </Sheet>
  );
}
