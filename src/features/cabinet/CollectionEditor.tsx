"use client";

/**
 * 收藏集编辑器（规范 §04.2 / §05.3）
 * - 手机友好的纵向模块编辑：标题 / 段落 / 藏品组 / 心愿单 / 横幅 / 分隔线
 * - 收藏集 = 已拥有的藏品 + 期望拥有的模型（心愿单），可同集编排
 * - 支持排序、草稿（自动保留）、预览（与公开页同一渲染器）、公开发布
 * - 藏品组"引用"藏品而非重复上传（底层藏品数据唯一）；
 *   心愿单为快照内嵌（心愿对象尚不属于用户，记录当下意愿）
 * - 首版不做自由画布
 */
import { useEffect, useMemo, useState } from "react";
import Sheet from "@/components/ui/Sheet";
import Button from "@/components/ui/Button";
import Cover from "@/components/ui/Cover";
import ChipRow from "@/components/ui/Chips";
import {
  IconArrowDown,
  IconArrowUp,
  IconClose,
  IconPlus,
  IconStar,
  IconTrash,
} from "@/components/ui/Icons";
import CollectionBlocks from "@/features/cabinet/CollectionBlocks";
import { useToast } from "@/components/ui/Toast";
import { saveCollectionSet } from "@/lib/api";
import { storageKeys } from "@/lib/config";
import type {
  BuildModelSummary,
  CollectionBlock,
  CollectionSet,
  CoverStyle,
  OwnedModel,
  WishItem,
} from "@/lib/types";
import { formatDate, storageGet, storageRemove, storageSet, uid } from "@/lib/utils";

/** 可选横幅封面预设 */
const BANNER_PRESETS: CoverStyle[] = [
  { gradient: ["#0c4a6e", "#38bdf8"], emoji: "🌌" },
  { gradient: ["#7f1d1d", "#f87171"], emoji: "🔥" },
  { gradient: ["#14532d", "#86efac"], emoji: "🏞️" },
  { gradient: ["#312e81", "#a5b4fc"], emoji: "✨" },
];

const SET_COVER_PRESETS: CoverStyle[] = [
  { gradient: ["#1e3a8a", "#60a5fa"], emoji: "📘" },
  { gradient: ["#7f1d1d", "#dc2626"], emoji: "📕" },
  { gradient: ["#14532d", "#4ade80"], emoji: "📗" },
  { gradient: ["#713f12", "#fcd34d"], emoji: "📙" },
];

/** 手动录入心愿时的封面预设（星星主题渐变） */
const WISH_COVER_PRESETS: CoverStyle[] = [
  { gradient: ["#312e81", "#a5b4fc"], emoji: "⭐" },
  { gradient: ["#0c4a6e", "#38bdf8"], emoji: "🌠" },
  { gradient: ["#701a75", "#e879f9"], emoji: "✨" },
  { gradient: ["#713f12", "#fcd34d"], emoji: "🌟" },
];

/** 编辑器草稿结构 */
interface EditorDraft {
  title: string;
  subtitle: string;
  coverIndex: number;
  blocks: CollectionBlock[];
}

const EMPTY_DRAFT: EditorDraft = { title: "", subtitle: "", coverIndex: 0, blocks: [] };

const BLOCK_KIND_LABEL: Record<string, string> = {
  title: "章节标题",
  paragraph: "段落",
  models: "藏品组",
  wishlist: "心愿单",
  banner: "横幅",
  divider: "分隔线",
};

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
  const [draft, setDraft] = useState<EditorDraft>(EMPTY_DRAFT);
  const [preview, setPreview] = useState(false);
  const [picking, setPicking] = useState(false); // 藏品选择器开关
  const [pickedIds, setPickedIds] = useState<string[]>([]);
  const [titleError, setTitleError] = useState("");
  const [saving, setSaving] = useState(false);
  const toast = useToast();

  /* ---- 心愿选择器状态 ----
     wishPicker.blockId 为 null 表示新建心愿单模块，否则为向已有模块追加 */
  const [wishPicker, setWishPicker] = useState<{ blockId: string | null } | null>(null);
  const [wishTab, setWishTab] = useState<"catalog" | "manual">("catalog");
  /** 本次挑选暂存的心愿条目（型号库勾选 + 手动录入统一进这里） */
  const [pendingWishes, setPendingWishes] = useState<WishItem[]>([]);
  /* 手动录入表单 */
  const [wishName, setWishName] = useState("");
  const [wishNote, setWishNote] = useState("");
  const [wishCoverIdx, setWishCoverIdx] = useState(0);

  /* 打开时初始化：编辑已有 → 载入其内容；新建 → 尝试恢复草稿 */
  useEffect(() => {
    if (!open) return;
    setPreview(false);
    setPicking(false);
    setPickedIds([]);
    setWishPicker(null);
    setPendingWishes([]);
    setTitleError("");
    if (editingSet) {
      setDraft({
        title: editingSet.title ?? "",
        subtitle: editingSet.subtitle ?? "",
        coverIndex: 0,
        blocks: editingSet.blocks ?? [],
      });
      return;
    }
    const saved = storageGet<EditorDraft | null>(storageKeys.setEditorDraft, null);
    if (saved && typeof saved === "object" && Array.isArray(saved.blocks)) {
      setDraft({ ...EMPTY_DRAFT, ...saved });
      toast.show("已恢复收藏集草稿", "info");
    } else {
      setDraft(EMPTY_DRAFT);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, editingSet?.id]);

  /* 草稿自动保存（仅新建时；编辑已发布内容不打扰原稿） */
  const update = (patch: Partial<EditorDraft>) => {
    setDraft((prev) => {
      const next = { ...prev, ...patch };
      if (!editingSet) storageSet(storageKeys.setEditorDraft, next);
      return next;
    });
    if (patch.title !== undefined) setTitleError("");
  };

  /* 块操作：添加 / 上移 / 下移 / 删除 / 更新文本 */
  const addBlock = (block: Omit<CollectionBlock, "id">) =>
    update({ blocks: [...draft.blocks, { ...block, id: uid("b") }] });

  const moveBlock = (index: number, dir: -1 | 1) => {
    const next = [...draft.blocks];
    const target = index + dir;
    if (target < 0 || target >= next.length) return;
    [next[index], next[target]] = [next[target], next[index]];
    update({ blocks: next });
  };

  const removeBlock = (index: number) =>
    update({ blocks: draft.blocks.filter((_, i) => i !== index) });

  const updateBlockText = (index: number, text: string) =>
    update({
      blocks: draft.blocks.map((b, i) => (i === index ? { ...b, text } : b)),
    });

  /* ---- 心愿单操作 ---- */

  /** 打开心愿选择器（blockId 为 null = 新建心愿单模块） */
  const openWishPicker = (blockId: string | null) => {
    setPendingWishes([]);
    setWishName("");
    setWishNote("");
    setWishCoverIdx(0);
    setWishTab((catalogModels?.length ?? 0) > 0 ? "catalog" : "manual");
    setWishPicker({ blockId });
  };

  /** 型号库勾选/取消勾选（转为心愿快照条目；id 带 wc- 前缀标识来源便于取消） */
  const toggleCatalogWish = (m: BuildModelSummary) => {
    const wid = `wc-${m.id}`;
    setPendingWishes((list) =>
      list.some((w) => w.id === wid)
        ? list.filter((w) => w.id !== wid)
        : [...list, { id: wid, modelName: m.name, brand: m.series, cover: m.cover }]
    );
  };

  /** 手动录入一条心愿（名称必填；封面用预设；备注选填） */
  const addManualWish = () => {
    const name = wishName.trim();
    if (!name) {
      toast.show("请填写模型名称", "error");
      return;
    }
    setPendingWishes((list) => [
      ...list,
      {
        id: uid("w"),
        modelName: name,
        cover: WISH_COVER_PRESETS[wishCoverIdx % WISH_COVER_PRESETS.length],
        note: wishNote.trim() || undefined,
      },
    ]);
    setWishName("");
    setWishNote("");
  };

  /** 确认挑选：合并进目标块（null = 新建 wishlist 块） */
  const confirmWishes = () => {
    if (pendingWishes.length === 0) return;
    const target = wishPicker?.blockId ?? null;
    if (target === null) {
      addBlock({ kind: "wishlist", wishes: pendingWishes });
    } else {
      update({
        blocks: draft.blocks.map((b) =>
          b.id === target ? { ...b, wishes: [...(b.wishes ?? []), ...pendingWishes] } : b
        ),
      });
    }
    setWishPicker(null);
    setPendingWishes([]);
  };

  /** 从块中移除单条心愿 */
  const removeWish = (blockId: string, wishId: string) =>
    update({
      blocks: draft.blocks.map((b) =>
        b.id === blockId ? { ...b, wishes: (b.wishes ?? []).filter((w) => w.id !== wishId) } : b
      ),
    });

  /* 藏品查找表（预览渲染用） */
  const modelsById = useMemo(() => {
    const map: Record<string, OwnedModel | undefined> = {};
    for (const m of ownModels ?? []) map[m.id] = m;
    return map;
  }, [ownModels]);

  const onPublish = async () => {
    if (!draft.title.trim()) {
      setTitleError("请填写收藏集标题");
      return;
    }
    if (saving) return;
    setSaving(true);
    const set: CollectionSet = {
      id: editingSet?.id ?? uid("set"),
      ownerId,
      ownerHandle,
      title: draft.title.trim(),
      subtitle: draft.subtitle.trim() || undefined,
      cover: SET_COVER_PRESETS[draft.coverIndex % SET_COVER_PRESETS.length],
      blocks: draft.blocks,
      updatedAt: new Date().toISOString(),
      isPublic: true,
    };
    try {
      await saveCollectionSet(set);
      storageRemove(storageKeys.setEditorDraft);
      setDraft(EMPTY_DRAFT);
      toast.show("收藏集已公开发布 🎉");
      onSaved(set);
      onClose();
    } catch (err) {
      toast.show(err instanceof Error ? err.message : "发布失败，请重试", "error", () => {
        void onPublish();
      });
    } finally {
      setSaving(false);
    }
  };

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
      {preview ? (
        /* ---------- 预览模式：与公开页共用渲染器，所见即所得 ---------- */
        <div className="lm-col" style={{ gap: 16 }}>
          <Cover cover={SET_COVER_PRESETS[draft.coverIndex % SET_COVER_PRESETS.length]} ratio="16-9" emojiSize={48} rounded />
          <div>
            <h2 style={{ fontSize: 21, fontWeight: 800 }}>{draft.title || "（未命名收藏集）"}</h2>
            {draft.subtitle ? <p className="lm-muted">{draft.subtitle}</p> : null}
          </div>
          <CollectionBlocks blocks={draft.blocks} modelsById={modelsById} />
        </div>
      ) : (
        /* ---------- 编辑模式 ---------- */
        <div className="lm-col" style={{ gap: 16 }}>
          <div className="lm-field">
            <label className="lm-field__label" htmlFor="set-title">标题 *</label>
            <input
              id="set-title"
              className={`lm-input ${titleError ? "lm-input--error" : ""}`}
              placeholder="如：我的机甲之路"
              value={draft.title}
              maxLength={30}
              onChange={(e) => update({ title: e.target.value })}
              aria-invalid={Boolean(titleError)}
            />
            {titleError ? <span className="lm-field__error">{titleError}</span> : null}
          </div>
          <div className="lm-field">
            <label className="lm-field__label" htmlFor="set-subtitle">副标题（选填）</label>
            <input
              id="set-subtitle"
              className="lm-input"
              placeholder="一句话介绍这个专题"
              value={draft.subtitle}
              maxLength={50}
              onChange={(e) => update({ subtitle: e.target.value })}
            />
          </div>
          <div className="lm-field">
            <span className="lm-field__label">封面</span>
            <div className="lm-row" style={{ gap: 8 }}>
              {SET_COVER_PRESETS.map((c, i) => (
                <button
                  key={i}
                  type="button"
                  aria-label={`封面方案 ${i + 1}`}
                  aria-pressed={draft.coverIndex === i}
                  onClick={() => update({ coverIndex: i })}
                  style={{
                    width: 56, borderRadius: 10, overflow: "hidden", padding: 0, cursor: "pointer",
                    border: draft.coverIndex === i ? "2px solid var(--lemo-primary)" : "2px solid transparent",
                    background: "none",
                  }}
                >
                  <Cover cover={c} ratio="1-1" emojiSize={20} />
                </button>
              ))}
            </div>
          </div>

          {/* ---- 模块列表（纵向编排 + 排序） ---- */}
          <div className="lm-col" style={{ gap: 8 }}>
            <span className="lm-field__label">内容模块（{draft.blocks.length}）</span>
            {draft.blocks.length === 0 ? (
              <p className="lm-meta" style={{ padding: "12px 0" }}>
                还没有模块。用下方按钮添加章节标题、段落、藏品组、心愿单、横幅或分隔线。
              </p>
            ) : null}
            {draft.blocks.map((block, i) => (
              <div key={block.id} className="lm-panel" style={{ padding: 10 }}>
                <div className="lm-row--between" style={{ marginBottom: 6 }}>
                  <span className="lm-badge lm-badge--neutral">{BLOCK_KIND_LABEL[block.kind] ?? block.kind}</span>
                  <span className="lm-row" style={{ gap: 2 }}>
                    <button type="button" className="lm-icon-btn" style={{ width: 34, height: 34 }} aria-label="上移" onClick={() => moveBlock(i, -1)}>
                      <IconArrowUp size={16} />
                    </button>
                    <button type="button" className="lm-icon-btn" style={{ width: 34, height: 34 }} aria-label="下移" onClick={() => moveBlock(i, 1)}>
                      <IconArrowDown size={16} />
                    </button>
                    <button type="button" className="lm-icon-btn" style={{ width: 34, height: 34, color: "var(--lemo-danger)" }} aria-label="删除模块" onClick={() => removeBlock(i)}>
                      <IconTrash size={16} />
                    </button>
                  </span>
                </div>
                {/* 按块类型渲染对应的编辑控件 */}
                {block.kind === "title" ? (
                  <input className="lm-input" value={block.text ?? ""} placeholder="章节标题" maxLength={30} onChange={(e) => updateBlockText(i, e.target.value)} />
                ) : null}
                {block.kind === "paragraph" ? (
                  <textarea className="lm-textarea" value={block.text ?? ""} placeholder="故事段落…" maxLength={500} onChange={(e) => updateBlockText(i, e.target.value)} />
                ) : null}
                {block.kind === "models" ? (
                  <div className="lm-row" style={{ flexWrap: "wrap", gap: 6 }}>
                    {(block.modelIds ?? []).map((id) => {
                      const m = modelsById[id];
                      return (
                        <span key={id} className="lm-badge lm-badge--neutral">
                          {m ? `${m.cover.emoji ?? ""} ${m.modelName}` : "（藏品已删除）"}
                        </span>
                      );
                    })}
                    {(block.modelIds ?? []).length === 0 ? <span className="lm-meta">未选择藏品</span> : null}
                  </div>
                ) : null}
                {block.kind === "wishlist" ? (
                  <div className="lm-col" style={{ gap: 8 }}>
                    <div className="lm-row" style={{ flexWrap: "wrap", gap: 6 }}>
                      {(block.wishes ?? []).map((w) => (
                        <span key={w.id} className="lm-badge lm-badge--info" style={{ gap: 4 }}>
                          ☆ {w.modelName}
                          <button
                            type="button"
                            aria-label={`移除心愿 ${w.modelName}`}
                            onClick={() => removeWish(block.id, w.id)}
                            style={{ display: "inline-flex", background: "none", border: "none", cursor: "pointer", color: "inherit", padding: 0 }}
                          >
                            <IconClose size={12} strokeWidth={2.2} />
                          </button>
                        </span>
                      ))}
                      {(block.wishes ?? []).length === 0 ? <span className="lm-meta">还没有心愿，点击下方按钮添加</span> : null}
                    </div>
                    <Button variant="soft" size="sm" onClick={() => openWishPicker(block.id)}>
                      <IconPlus size={14} /> 添加心愿
                    </Button>
                  </div>
                ) : null}
                {block.kind === "banner" ? <Cover cover={block.cover} height={72} emojiSize={26} rounded /> : null}
                {block.kind === "divider" ? <div style={{ height: 1, background: "var(--lemo-border)" }} aria-hidden /> : null}
              </div>
            ))}
          </div>

          {/* ---- 添加模块按钮组 ---- */}
          <div className="lm-row" style={{ flexWrap: "wrap", gap: 8 }}>
            <Button variant="soft" size="sm" onClick={() => addBlock({ kind: "title", text: "" })}><IconPlus size={14} /> 章节标题</Button>
            <Button variant="soft" size="sm" onClick={() => addBlock({ kind: "paragraph", text: "" })}><IconPlus size={14} /> 段落</Button>
            <Button variant="soft" size="sm" onClick={() => { setPickedIds([]); setPicking(true); }}><IconPlus size={14} /> 藏品组</Button>
            <Button variant="soft" size="sm" onClick={() => openWishPicker(null)}><IconPlus size={14} /> 心愿单</Button>
            <Button
              variant="soft"
              size="sm"
              onClick={() => addBlock({ kind: "banner", cover: BANNER_PRESETS[draft.blocks.length % BANNER_PRESETS.length] })}
            >
              <IconPlus size={14} /> 横幅
            </Button>
            <Button variant="soft" size="sm" onClick={() => addBlock({ kind: "divider" })}><IconPlus size={14} /> 分隔线</Button>
          </div>

          {/* ---- 藏品选择器（内嵌展开，遵守"模态禁止多层嵌套"约束） ---- */}
          {picking ? (
            <div className="lm-panel lm-col" style={{ padding: 12, gap: 10 }}>
              <span className="lm-field__label">选择藏品（引用，不重复上传）</span>
              {(ownModels ?? []).length === 0 ? (
                <p className="lm-meta">展柜里还没有藏品，先去添加第一件吧</p>
              ) : (
                <div style={{ maxHeight: 220, overflowY: "auto" }} className="lm-col">
                  {ownModels.map((m) => {
                    const checked = pickedIds.includes(m.id);
                    return (
                      <label key={m.id} className="lm-row" style={{ cursor: "pointer", minHeight: 44 }}>
                        <input type="checkbox" checked={checked} onChange={() => setPickedIds((ids) => (checked ? ids.filter((x) => x !== m.id) : [...ids, m.id]))} />
                        <span>{m.cover.emoji}</span>
                        <span className="lm-ellipsis-1">{m.modelName}</span>
                      </label>
                    );
                  })}
                </div>
              )}
              <div className="lm-row" style={{ gap: 8 }}>
                <Button
                  size="sm"
                  disabled={pickedIds.length === 0}
                  onClick={() => {
                    addBlock({ kind: "models", modelIds: pickedIds });
                    setPicking(false);
                  }}
                >
                  添加所选（{pickedIds.length}）
                </Button>
                <Button size="sm" variant="secondary" onClick={() => setPicking(false)}>取消</Button>
              </div>
            </div>
          ) : null}

          {/* ---- 心愿选择器：从型号库挑选 或 手动录入期望拥有的模型 ---- */}
          {wishPicker ? (
            <div className="lm-panel lm-col" style={{ padding: 12, gap: 10 }}>
              <span className="lm-field__label">添加心愿（期望拥有的模型）</span>
              <ChipRow
                items={[
                  { key: "catalog", label: "从型号库挑选" },
                  { key: "manual", label: "手动录入" },
                ]}
                activeKey={wishTab}
                onChange={(k) => setWishTab(k as "catalog" | "manual")}
                ariaLabel="心愿来源"
              />

              {wishTab === "catalog" ? (
                (catalogModels?.length ?? 0) === 0 ? (
                  <p className="lm-meta">型号库暂不可用，请切换到「手动录入」</p>
                ) : (
                  <div style={{ maxHeight: 200, overflowY: "auto" }} className="lm-col">
                    {(catalogModels ?? []).map((m) => {
                      const wid = `wc-${m.id}`;
                      const checked = pendingWishes.some((w) => w.id === wid);
                      return (
                        <label key={m.id} className="lm-row" style={{ cursor: "pointer", minHeight: 44 }}>
                          <input type="checkbox" checked={checked} onChange={() => toggleCatalogWish(m)} />
                          <span>{m.cover.emoji}</span>
                          <span className="lm-ellipsis-1">{m.name}</span>
                          <span className="lm-meta" style={{ flex: "none" }}>{m.series}</span>
                        </label>
                      );
                    })}
                  </div>
                )
              ) : (
                <div className="lm-col" style={{ gap: 8 }}>
                  <input
                    className="lm-input"
                    placeholder="模型名称 *（如：星海巡洋舰 旗舰版）"
                    value={wishName}
                    maxLength={40}
                    onChange={(e) => setWishName(e.target.value)}
                  />
                  <input
                    className="lm-input"
                    placeholder="心愿备注（选填，如：等再版、拼完堆积就入手）"
                    value={wishNote}
                    maxLength={60}
                    onChange={(e) => setWishNote(e.target.value)}
                  />
                  <div className="lm-row" style={{ gap: 8 }}>
                    {WISH_COVER_PRESETS.map((c, idx) => (
                      <button
                        key={idx}
                        type="button"
                        aria-label={`心愿封面方案 ${idx + 1}`}
                        aria-pressed={wishCoverIdx === idx}
                        onClick={() => setWishCoverIdx(idx)}
                        style={{
                          width: 44, borderRadius: 10, overflow: "hidden", padding: 0, cursor: "pointer",
                          border: wishCoverIdx === idx ? "2px solid var(--lemo-primary)" : "2px solid transparent",
                          background: "none",
                        }}
                      >
                        <Cover cover={c} ratio="1-1" emojiSize={18} />
                      </button>
                    ))}
                  </div>
                  <Button size="sm" variant="secondary" onClick={addManualWish}>
                    <IconPlus size={14} /> 加入待添加列表
                  </Button>
                </div>
              )}

              {/* 本次已挑选的心愿（两种来源统一暂存） */}
              {pendingWishes.length > 0 ? (
                <div className="lm-row" style={{ flexWrap: "wrap", gap: 6 }}>
                  {pendingWishes.map((w) => (
                    <span key={w.id} className="lm-badge lm-badge--info" style={{ gap: 4 }}>
                      <IconStar size={11} strokeWidth={2} />
                      {w.modelName}
                      <button
                        type="button"
                        aria-label={`移除 ${w.modelName}`}
                        onClick={() => setPendingWishes((list) => list.filter((x) => x.id !== w.id))}
                        style={{ display: "inline-flex", background: "none", border: "none", cursor: "pointer", color: "inherit", padding: 0 }}
                      >
                        <IconClose size={12} strokeWidth={2.2} />
                      </button>
                    </span>
                  ))}
                </div>
              ) : null}

              <div className="lm-row" style={{ gap: 8 }}>
                <Button size="sm" disabled={pendingWishes.length === 0} onClick={confirmWishes}>
                  确认添加（{pendingWishes.length}）
                </Button>
                <Button size="sm" variant="secondary" onClick={() => setWishPicker(null)}>取消</Button>
              </div>
            </div>
          ) : null}

          <Button block loading={saving} onClick={onPublish}>
            {saving ? "发布中…" : editingSet ? "保存并更新" : "公开发布"}
          </Button>
          <p className="lm-meta" style={{ textAlign: "center" }}>
            草稿自动保留在本机 · 最近更新 {formatDate(new Date().toISOString())}
          </p>
        </div>
      )}
    </Sheet>
  );
}
