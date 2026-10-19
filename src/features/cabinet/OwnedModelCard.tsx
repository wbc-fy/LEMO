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
import Cover from "@/components/ui/Cover";
import { StatusBadge, VirtualBadge } from "@/components/ui/Badges";
import { IconBolt, IconWrench } from "@/components/ui/Icons";
import { useToast } from "@/components/ui/Toast";
import { saveVirtualPhoto } from "@/lib/api";
import { uploadConfig } from "@/lib/config";
import type { OwnedModel, VirtualCollectible } from "@/lib/types";
import { clamp } from "@/lib/utils";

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
        <Cover cover={model.cover} ratio="1-1" emojiSize={compact ? 26 : 34} />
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
 * 批次5⑤：own 模式（canEdit）显示"换封面"入口——隐藏 file input + uploadConfig
 * 前端预检（AddItemSheet onPickPhoto 同款）→ saveVirtualPhoto（photo 文件两步写，
 * mock 种子项先提升为真实行）→ 成功以返回值原地刷新（onCoverChanged），失败 toast。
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
  if (!item) return null;

  const onPickPhoto = async (file?: File | null) => {
    if (!file || busy) return;
    if (!uploadConfig.mimeTypes.includes(file.type)) {
      toast.show("只支持 JPG / PNG / GIF / WebP / AVIF 图片", "error");
      return;
    }
    if (file.size > uploadConfig.maxBytes) {
      toast.show("图片超过 5MB，请压缩后再上传", "error");
      return;
    }
    setBusy(true);
    const saved = await saveVirtualPhoto(item, file);
    setBusy(false);
    if (saved) {
      onCoverChanged?.(saved);
      toast.show("封面已更新", "success");
    } else {
      toast.show("换封面失败：请确认后端在线后重试", "error");
    }
  };

  return (
    <div className="lm-card" aria-label={`虚拟收藏 ${item.modelName}`}>
      <div style={{ position: "relative" }}>
        <span className="lm-corner-badge">
          <VirtualBadge />
        </span>
        <Cover cover={item.cover} ratio="1-1" emojiSize={compact ? 26 : 34} />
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
              <label
                className="lm-btn lm-btn--soft lm-btn--sm"
                style={{ cursor: busy ? "wait" : "pointer" }}
              >
                {busy ? "上传中…" : "📷 换封面"}
                <input
                  type="file"
                  accept="image/*"
                  style={{ display: "none" }}
                  disabled={busy}
                  onChange={(e) => {
                    void onPickPhoto(e.target.files?.[0]);
                    e.target.value = ""; // 允许重选同一文件
                  }}
                />
              </label>
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  );
}
