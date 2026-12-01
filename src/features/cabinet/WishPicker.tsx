"use client";

/**
 * 心愿选择器：从型号库挑选 或 手动录入期望拥有的模型。
 * 2026-10 模块化重构自 CollectionEditor.tsx 拆出，DOM 与文案逐字迁移。
 * 状态内化等价性：原 openWishPicker 打开时显式重置五个 state，本组件由
 *   父级条件挂载（wishPicker 非 null 才渲染），useState 初值即原重置值
 *   （wishTab 初值对齐原 L202：型号库可用默认 catalog，否则 manual），
 *   关闭即卸载、状态自然清空——行为逐字节等价。
 * 确认后的合并建块由父级 onConfirm(pending) 承接（父级持有 blockId）。
 */
import { useState } from "react";
import Button from "@/components/ui/Button";
import ChipRow from "@/components/ui/Chips";
import Cover from "@/components/ui/Cover";
import { IconClose, IconPlus, IconStar } from "@/components/ui/Icons";
import { useToast } from "@/components/ui/Toast";
import type { BuildModelSummary, WishItem } from "@/lib/types";
import { uid } from "@/lib/utils";
import { WISH_COVER_PRESETS } from "./collectionPresets";

interface WishPickerProps {
  /** 型号库（缺省时仅支持手动录入） */
  catalogModels?: BuildModelSummary[];
  onConfirm: (pending: WishItem[]) => void;
  onCancel: () => void;
}

export default function WishPicker({ catalogModels, onConfirm, onCancel }: WishPickerProps) {
  const toast = useToast();

  /* ---- 挑选暂存状态（初值 = 原 openWishPicker 的显式重置值） ---- */
  const [wishTab, setWishTab] = useState<"catalog" | "manual">((catalogModels?.length ?? 0) > 0 ? "catalog" : "manual");
  /** 本次挑选暂存的心愿条目（型号库勾选 + 手动录入统一进这里） */
  const [pendingWishes, setPendingWishes] = useState<WishItem[]>([]);
  /* 手动录入表单 */
  const [wishName, setWishName] = useState("");
  const [wishNote, setWishNote] = useState("");
  const [wishCoverIdx, setWishCoverIdx] = useState(0);

  /** 型号库勾选/取消勾选（转为心愿快照条目；id 带 wc- 前缀标识来源便于取消。
   *  wc- = wish-from-catalog，与手动录入 uid("w") 的 id 空间不冲突，取消勾选可按 id 反查） */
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

  return (
    <div className="lm-panel lm-col" style={{ padding: 12, gap: 10 }}>
      <span className="lm-field__label">添加心愿（期望拥有的模型）</span>
      {/* ---- 来源切换：型号库勾选 / 手动录入 ---- */}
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
        /* ---- 手动录入：名称必填 + 备注选填 + 星星主题封面 ---- */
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
                  border: wishCoverIdx === idx ? "2px solid var(--lemo-action-background)" : "2px solid transparent",
                  background: "none",
                }}
              >
                <Cover cover={c} ratio="1-1" artSize={18} />
              </button>
            ))}
          </div>
          <Button size="sm" variant="secondary" onClick={addManualWish}>
            <IconPlus size={14} /> 加入待添加列表
          </Button>
        </div>
      )}

      {/* ---- 本次已挑选的心愿（两种来源统一暂存） ---- */}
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
        <Button
          size="sm"
          disabled={pendingWishes.length === 0}
          onClick={() => {
            if (pendingWishes.length === 0) return;
            onConfirm(pendingWishes);
          }}
        >
          确认添加（{pendingWishes.length}）
        </Button>
        <Button size="sm" variant="secondary" onClick={onCancel}>取消</Button>
      </div>
    </div>
  );
}
