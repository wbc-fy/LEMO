"use client";

/**
 * 添加藏品抽屉（规范 §05.3 / §07.3 最短任务流）
 * 流程：拍照/选择照片 → 名称 → 状态 → 保存（其他属性折叠为选填）
 * 鲁棒性要求：
 * - 草稿自动保留（storageKeys.addItemDraft）：中断/失败后重开不丢内容
 * - 保存失败：错误 Toast + 重试入口，且不清空表单
 * - 名称必填校验：错误文案紧贴字段下方
 */
import { useEffect, useMemo, useState } from "react";
import Sheet from "@/components/ui/Sheet";
import Button from "@/components/ui/Button";
import ChipRow from "@/components/ui/Chips";
import Cover from "@/components/ui/Cover";
import { useToast } from "@/components/ui/Toast";
import { addOwnedModel } from "@/lib/api";
import { cabinetStatusFilters, storageKeys } from "@/lib/config";
import type { CabinetStatus, CoverStyle, OwnedModel } from "@/lib/types";
import { storageGet, storageRemove, storageSet, uid } from "@/lib/utils";

/** 模拟"拍照"的预设封面（真实版调用相机/相册；这里用渐变+emoji 占位） */
const PRESET_COVERS: CoverStyle[] = [
  { gradient: ["#1e3a8a", "#60a5fa"], emoji: "🤖" },
  { gradient: ["#78350f", "#d97706"], emoji: "🛞" },
  { gradient: ["#7f1d1d", "#dc2626"], emoji: "🗡️" },
  { gradient: ["#14532d", "#4ade80"], emoji: "🌿" },
  { gradient: ["#312e81", "#a5b4fc"], emoji: "🛸" },
  { gradient: ["#701a75", "#e879f9"], emoji: "🦾" },
  { gradient: ["#0c4a6e", "#38bdf8"], emoji: "🏎️" },
  { gradient: ["#44403c", "#a8a29e"], emoji: "📦" },
];

/** 表单草稿结构（与最终提交结构解耦，便于容错恢复） */
interface DraftState {
  coverIndex: number;
  customCoverDataUrl?: string; // 用户上传图的本地预览（objectURL 不持久，仅当次会话）
  name: string;
  brand: string;
  boxes: number;
  status: CabinetStatus;
  note: string;
  showMore: boolean; // 选填区折叠状态
}

const DEFAULT_DRAFT: DraftState = {
  coverIndex: 0,
  name: "",
  brand: "",
  boxes: 1,
  status: "stash",
  note: "",
  showMore: false,
};

interface AddItemSheetProps {
  open: boolean;
  onClose: () => void;
  ownerId: string;
  /** 保存成功后回调（父组件把新藏品插入列表，模拟后端返回） */
  onAdded: (model: OwnedModel) => void;
}

export default function AddItemSheet({ open, onClose, ownerId, onAdded }: AddItemSheetProps) {
  const [draft, setDraft] = useState<DraftState>(DEFAULT_DRAFT);
  const [nameError, setNameError] = useState("");
  const [saving, setSaving] = useState(false);
  const toast = useToast();

  /* 打开时恢复草稿（若有）；关闭时不销毁草稿（容错保留） */
  useEffect(() => {
    if (!open) return;
    const saved = storageGet<DraftState | null>(storageKeys.addItemDraft, null);
    if (saved && typeof saved === "object") {
      setDraft({ ...DEFAULT_DRAFT, ...saved });
      toast.show("已恢复上次未提交的草稿", "info");
    }
    // 仅在打开时执行一次
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  /* 草稿自动保存：内容变化即写入本地存储（失败静默，不打断填写） */
  const update = (patch: Partial<DraftState>) => {
    setDraft((prev) => {
      const next = { ...prev, ...patch };
      storageSet(storageKeys.addItemDraft, next);
      return next;
    });
    if (patch.name !== undefined) setNameError("");
  };

  const cover = useMemo<CoverStyle>(() => {
    if (draft.customCoverDataUrl) {
      return { gradient: ["#e6eaf0", "#f2f5f8"], emoji: undefined };
    }
    return PRESET_COVERS[draft.coverIndex % PRESET_COVERS.length];
  }, [draft.customCoverDataUrl, draft.coverIndex]);

  /** 模拟拍照/选择照片：读取本地文件为 dataURL 预览（限制 5MB，防内存暴涨） */
  const onPickPhoto = (file?: File | null) => {
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      toast.show("只支持图片文件", "error");
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      toast.show("图片超过 5MB，正式版将自动压缩，演示版请选择小图", "error");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => update({ customCoverDataUrl: String(reader.result ?? "") });
    reader.onerror = () => toast.show("图片读取失败，请重试或选择预设封面", "error");
    reader.readAsDataURL(file);
  };

  const onSave = async () => {
    /* 校验：名称必填（错误文案紧贴字段下方） */
    if (!draft.name.trim()) {
      setNameError("请填写藏品名称");
      return;
    }
    if (saving) return; // 防重复提交
    setSaving(true);
    const newItem: OwnedModel = {
      id: uid("om"),
      ownerId,
      modelName: draft.name.trim(),
      brand: draft.brand.trim() || undefined,
      status: draft.status,
      cover,
      addedAt: new Date().toISOString(),
      boxes: Math.max(1, Math.min(99, Math.round(draft.boxes) || 1)),
      note: draft.note.trim() || undefined,
      progress: draft.status === "building" ? 0 : undefined,
    };
    try {
      await addOwnedModel(newItem);
      // 成功：清草稿、重置表单、通知父组件
      storageRemove(storageKeys.addItemDraft);
      setDraft(DEFAULT_DRAFT);
      setNameError("");
      toast.show("藏品已入库 🎉");
      onAdded(newItem);
      onClose();
    } catch (err) {
      // 失败：保留表单内容，提供重试（规范 §04.2）
      toast.show(err instanceof Error ? err.message : "保存失败，请重试", "error", () => {
        void onSave();
      });
    } finally {
      setSaving(false);
    }
  };

  const statusChips = cabinetStatusFilters.filter((f) => f.key !== "all");

  return (
    <Sheet open={open} onClose={onClose} title="添加藏品">
      <div className="lm-col" style={{ gap: 20 }}>
        {/* ---- 第一步：拍照 / 选择照片 ---- */}
        <section className="lm-col" style={{ gap: 8 }}>
          <span className="lm-field__label">① 拍照 / 选择照片</span>
          <div className="lm-row" style={{ gap: 12 }}>
            <div style={{ width: 84, flex: "none", borderRadius: 12, overflow: "hidden" }}>
              {draft.customCoverDataUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={draft.customCoverDataUrl} alt="藏品照片预览" style={{ width: "100%", aspectRatio: "1/1", objectFit: "cover" }} />
              ) : (
                <Cover cover={cover} ratio="1-1" emojiSize={30} />
              )}
            </div>
            <div className="lm-col" style={{ gap: 8 }}>
              <label className="lm-btn lm-btn--secondary lm-btn--sm" style={{ cursor: "pointer" }}>
                📷 从相册选择
                <input
                  type="file"
                  accept="image/*"
                  style={{ display: "none" }}
                  onChange={(e) => onPickPhoto(e.target.files?.[0])}
                />
              </label>
              {draft.customCoverDataUrl ? (
                <button type="button" className="lm-btn lm-btn--soft lm-btn--sm" onClick={() => update({ customCoverDataUrl: undefined })}>
                  改用预设封面
                </button>
              ) : null}
            </div>
          </div>
          {!draft.customCoverDataUrl ? (
            <div style={{ display: "grid", gridTemplateColumns: "repeat(8, 1fr)", gap: 8 }}>
              {PRESET_COVERS.map((c, i) => (
                <button
                  key={i}
                  type="button"
                  aria-label={`选择预设封面 ${i + 1}`}
                  aria-pressed={draft.coverIndex === i}
                  onClick={() => update({ coverIndex: i })}
                  style={{
                    borderRadius: 10,
                    overflow: "hidden",
                    border: draft.coverIndex === i ? "2px solid var(--lemo-primary)" : "2px solid transparent",
                    cursor: "pointer",
                    padding: 0,
                    background: "none",
                  }}
                >
                  <Cover cover={c} ratio="1-1" emojiSize={18} />
                </button>
              ))}
            </div>
          ) : null}
        </section>

        {/* ---- 第二步：名称（必填） ---- */}
        <section className="lm-field">
          <label className="lm-field__label" htmlFor="item-name">② 名称 *</label>
          <input
            id="item-name"
            className={`lm-input ${nameError ? "lm-input--error" : ""}`}
            placeholder="如：星空侦察机甲 LM-01"
            value={draft.name}
            maxLength={60}
            onChange={(e) => update({ name: e.target.value })}
            aria-invalid={Boolean(nameError)}
          />
          {nameError ? <span className="lm-field__error">{nameError}</span> : null}
        </section>

        {/* ---- 第三步：状态 ---- */}
        <section className="lm-col" style={{ gap: 8 }}>
          <span className="lm-field__label">③ 状态</span>
          <ChipRow
            items={statusChips.map((s) => ({ key: s.key, label: s.label }))}
            activeKey={draft.status}
            onChange={(key) => update({ status: key as CabinetStatus })}
            ariaLabel="藏品状态"
          />
        </section>

        {/* ---- 选填属性（默认折叠，保持轻量流程） ---- */}
        <section className="lm-col" style={{ gap: 8 }}>
          <button
            type="button"
            className="lm-btn lm-btn--soft lm-btn--sm"
            style={{ alignSelf: "flex-start" }}
            onClick={() => update({ showMore: !draft.showMore })}
            aria-expanded={draft.showMore}
          >
            {draft.showMore ? "收起选填项 ▲" : "更多属性（品牌 / 盒数 / 备注）▼"}
          </button>
          {draft.showMore ? (
            <div className="lm-col" style={{ gap: 12 }}>
              <div className="lm-field">
                <label className="lm-field__label" htmlFor="item-brand">品牌（选填）</label>
                <input id="item-brand" className="lm-input" placeholder="如：星河重工" value={draft.brand} maxLength={30} onChange={(e) => update({ brand: e.target.value })} />
              </div>
              <div className="lm-field">
                <label className="lm-field__label" htmlFor="item-boxes">同型号盒数（批量入库仍创建独立记录）</label>
                <input
                  id="item-boxes"
                  className="lm-input"
                  type="number"
                  min={1}
                  max={99}
                  value={draft.boxes}
                  onChange={(e) => update({ boxes: Number(e.target.value) })}
                />
              </div>
              <div className="lm-field">
                <label className="lm-field__label" htmlFor="item-note">备注（选填）</label>
                <textarea id="item-note" className="lm-textarea" placeholder="制作心得、版本信息…" value={draft.note} maxLength={200} onChange={(e) => update({ note: e.target.value })} />
              </div>
            </div>
          ) : null}
        </section>

        <Button block loading={saving} onClick={onSave}>
          {saving ? "保存中…" : "保存入库"}
        </Button>
        <p className="lm-meta" style={{ textAlign: "center" }}>
          草稿自动保留在本机，中断后可恢复；正式版将同步至账户云端
        </p>
      </div>
    </Sheet>
  );
}
