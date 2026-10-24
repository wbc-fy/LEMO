"use client";

/**
 * 藏品卡片（规范 §04.1：封面 1:1、圆角 16；名称 + 状态）
 * 交互组件（onClick/onKeyDown 事件处理器）——必须声明为客户端组件，
 * 否则被服务端组件渲染时事件函数无法跨 RSC 边界序列化。
 * - 同型号多盒：右上角 ×N 合并显示数量（规划 §04.1）
 * - 带制作进度的藏品（旧"制作中"并入堆积中）：显示进度条（不只靠颜色，附百分比文字）
 * - 点击进入详情；长按不承担唯一操作
 */
import { useState } from "react";
import Button from "@/components/ui/Button";
import Cover from "@/components/ui/Cover";
import Sheet from "@/components/ui/Sheet";
import { StatusBadge, VirtualBadge } from "@/components/ui/Badges";
import { IconBolt, IconGallery, IconWrench } from "@/components/ui/Icons";
import { useToast } from "@/components/ui/Toast";
import { saveVirtualPhotos } from "@/lib/api";
import { uploadConfig } from "@/lib/config";
import type { OwnedModel, VirtualCollectible } from "@/lib/types";
import { clamp } from "@/lib/utils";
import MultiPhotoPicker from "./MultiPhotoPicker";
import { PRESET_COVERS } from "./collectionPresets";
import { usePhotoEditState } from "./usePhotoEditState";

interface OwnedModelCardProps {
  model: OwnedModel;
  /** 紧凑模式（紧凑陈列布局：只显示封面与名称角标） */
  compact?: boolean;
  onClick?: () => void;
}

export default function OwnedModelCard({ model, compact = false, onClick }: OwnedModelCardProps) {
  if (!model) return null;
  const progress = clamp(model.progress ?? 0, 0, 100);
  return (
    <div
      className="lm-card"
      role={onClick ? "button" : undefined}
      tabIndex={onClick ? 0 : undefined}
      onClick={onClick}
      onKeyDown={(e) => {
        // 键盘可访问替代方式（规范 §09.1）
        if (onClick && (e.key === "Enter" || e.key === " ")) {
          e.preventDefault();
          onClick();
        }
      }}
      style={{ cursor: onClick ? "pointer" : undefined }}
      aria-label={`藏品 ${model.modelName}，状态 ${model.status}`}
    >
      <div style={{ position: "relative" }}>
        {/* 多盒数量角标 */}
        {model.boxes > 1 ? (
          <span className="lm-corner-badge lm-corner-badge--right lm-badge lm-badge--neutral">
            ×{model.boxes}
          </span>
        ) : null}
        <Cover cover={model.cover} ratio="1-1" artSize={compact ? 26 : 34} />
      </div>
      <div className="lm-card__body" style={{ padding: compact ? "6px 8px" : undefined }}>
        <div className={compact ? "lm-ellipsis-1" : "lm-ellipsis-2"} style={{ fontSize: compact ? 12 : 13, fontWeight: 600 }}>
          {model.modelName}
        </div>
        {!compact ? (
          <div className="lm-col" style={{ gap: 6, marginTop: 6 }}>
            <StatusBadge status={model.status} />
            {/* 有制作进度的存量藏品显示进度条 + 文字（双重表达） */}
            {model.progress != null ? (
              <div>
                <div
                  role="progressbar"
                  aria-valuenow={progress}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-label="制作进度"
                  style={{ height: 6, borderRadius: 3, background: "var(--lemo-surface-soft)", overflow: "hidden" }}
                >
                  <div style={{ width: `${progress}%`, height: "100%", borderRadius: 3, background: "var(--lemo-warning)" }} />
                </div>
                <span className="lm-meta">{progress}%</span>
              </div>
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  );
}

/**
 * 虚拟收藏卡片：独立标记，不冒充实体拥有（规范 §07.1）。
 * 批次5⑤ own 模式（canEdit）"换封面"单文件直传 → 批次13④ 升级「管理图片」Sheet：
 * MultiPhotoPicker 多图编辑（≤9 张、点图设封面）+ usePhotoEditState 状态机
 * （AddItemSheet 同款）→ saveVirtualPhotos(PhotoEdit)（mock 种子项先提升为真实行，
 * 原语义保留）→ 成功以返回值原地刷新（onCoverChanged），失败 toast。
 * 预设渐变不在此 Sheet 提供（showPresets=false——虚拟收藏渐变来自工作台产物，
 * 只编图片防「选了预设却没保存」误导）。模态不嵌套：本 Sheet 独立于详情抽屉。
 */
export function VirtualCard({
  item,
  compact = false,
  canEdit = false,
  onCoverChanged,
}: {
  item: VirtualCollectible;
  compact?: boolean;
  canEdit?: boolean;
  onCoverChanged?: (item: VirtualCollectible) => void;
}) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [manageOpen, setManageOpen] = useState(false);
  const [presetIndex, setPresetIndex] = useState(0); // showPresets=false 下仅占位（契约需要）
  const photos = usePhotoEditState({ onError: (m) => toast.show(m, "error") });
  if (!item) return null;

  const openManage = () => {
    photos.init(item.photos, item.cover?.url); // 编辑预填旧图（批次13④ 缺口修复同款）
    setManageOpen(true);
  };

  const saveManage = async () => {
    const edit = photos.buildEdit();
    if (!edit) {
      setManageOpen(false); // 未动图：直接关闭（无变更可保存）
      return;
    }
    setBusy(true);
    const saved = await saveVirtualPhotos(item, edit, photos.coverIndexOf());
    setBusy(false);
    if (saved) {
      onCoverChanged?.(saved);
      toast.show("图片已更新", "success");
      setManageOpen(false);
    } else {
      toast.show("图片保存失败：请确认后端在线后重试", "error");
    }
  };

  return (
    <div className="lm-card" aria-label={`虚拟收藏 ${item.modelName}`}>
      <div style={{ position: "relative" }}>
        <span className="lm-corner-badge">
          <VirtualBadge />
        </span>
        <Cover cover={item.cover} ratio="1-1" artSize={compact ? 26 : 34} />
      </div>
      <div className="lm-card__body">
        <div className={compact ? "lm-ellipsis-1" : "lm-ellipsis-2"} style={{ fontSize: 13, fontWeight: 600 }}>
          {item.modelName}
        </div>
        {!compact ? (
          <div className="lm-col" style={{ gap: 6, marginTop: 6, alignItems: "flex-start" }}>
            <span className="lm-badge lm-badge--neutral">
              {item.mode === "quick" ? (
                <>
                  <IconBolt size={11} strokeWidth={2} />
                  快速体验
                </>
              ) : (
                <>
                  <IconWrench size={11} strokeWidth={2} />
                  自由完成
                </>
              )}
            </span>
            {canEdit ? (
              <button type="button" className="lm-btn lm-btn--soft lm-btn--sm" onClick={openManage}>
                <IconGallery size={14} strokeWidth={2} /> 管理图片{item.photos?.length ? `（${item.photos.length}）` : ""}
              </button>
            ) : null}
          </div>
        ) : null}
      </div>

      {/* 管理图片抽屉（own 模式专属；模态不嵌套——与实体详情抽屉互斥出现） */}
      <Sheet open={manageOpen} onClose={() => setManageOpen(false)} title="管理图片">
        <div className="lm-col" style={{ gap: 16 }}>
          <MultiPhotoPicker
            entries={photos.entries}
            coverKey={photos.effectiveCoverKey()}
            presets={PRESET_COVERS}
            presetIndex={presetIndex}
            showPresets={false}
            maxFiles={uploadConfig.maxPhotos}
            label="图片（可多张，点图设为封面）"
            busy={busy}
            onAddFiles={photos.addFiles}
            onRemove={photos.removeEntry}
            onPickCover={photos.pickCover}
            onSelectPreset={setPresetIndex}
          />
          <Button block loading={busy} onClick={() => void saveManage()}>
            保存
          </Button>
        </div>
      </Sheet>
    </div>
  );
}
