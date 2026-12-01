"use client";

/**
 * 藏品封面选择区（添加藏品表单第①步）：照片预览 / 相册选择 / 预设网格。
 * 2026-10 模块化重构自 AddItemSheet.tsx 拆出，DOM 与文案逐字迁移。
 * 纯受控展示：照片读取（5MB 校验/FileReader/toast）与 setValue 留在
 *   AddItemSheet（依赖表单实例与 toast 上下文），本组件只收回调。
 * 尺寸依据（规范 §04.1）：主预览 84×84 保证单手指可辨内容；预设 8 列
 *   网格使全部 8 个方案单屏可见、触控目标 ≥40px（移动端不换行）。
 */
import Cover from "@/components/ui/Cover";
import { IconCamera } from "@/components/ui/Icons";
import type { CoverStyle } from "@/lib/types";

interface CoverPickerProps {
  coverIndex: number;
  /** 用户自选照片的 dataURL；存在时隐藏预设网格并显示照片预览。
   *  注意 dataURL 为内存放大形态（base64 ≈ 原文件 1.37 倍），故限制 5MB 源文件。
   *  批次5⑤：编辑态也接受远程照片 url（img src 通吃两种形态，发布页预填先例） */
  customCoverDataUrl?: string;
  presets: CoverStyle[];
  /** 区块标题（AddItemSheet 步骤编号"①"语境默认值；发布页无步骤编号，传"封面"） */
  label?: string;
  onSelectPreset: (index: number) => void;
  onPickPhoto: (file?: File | null) => void;
  onClearCustom: () => void;
}

export default function CoverPicker({
  coverIndex,
  customCoverDataUrl,
  presets,
  label = "① 拍照 / 选择照片",
  onSelectPreset,
  onPickPhoto,
  onClearCustom,
}: CoverPickerProps) {
  return (
    <section className="lm-col" style={{ gap: 8 }}>
      <span className="lm-field__label">{label}</span>
      {/* ---- 主预览 + 相册入口 ---- */}
      <div className="lm-row" style={{ gap: 12 }}>
        <div style={{ width: 84, flex: "none", borderRadius: 12, overflow: "hidden" }}>
          {customCoverDataUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={customCoverDataUrl} alt="封面照片预览" loading="lazy" decoding="async" style={{ width: "100%", aspectRatio: "1/1", objectFit: "cover" }} />
          ) : (
            <Cover cover={presets[coverIndex % presets.length]} ratio="1-1" artSize={30} />
          )}
        </div>
        <div className="lm-col" style={{ gap: 8 }}>
          <label className="lm-btn lm-btn--secondary lm-btn--sm" style={{ cursor: "pointer" }}>
            <IconCamera size={14} strokeWidth={2} /> 从相册选择
            <input
              type="file"
              accept="image/*"
              style={{ display: "none" }}
              onChange={(e) => onPickPhoto(e.target.files?.[0])}
            />
          </label>
          {customCoverDataUrl ? (
            <button
              type="button"
              className="lm-btn lm-btn--soft lm-btn--sm"
              onClick={onClearCustom}
            >
              改用预设封面
            </button>
          ) : null}
        </div>
      </div>
      {/* ---- 预设封面 8 列网格（选了照片后隐藏） ---- */}
      {!customCoverDataUrl ? (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(8, 1fr)", gap: 8 }}>
          {presets.map((c, i) => (
            <button
              key={i}
              type="button"
              aria-label={`选择预设封面 ${i + 1}`}
              aria-pressed={coverIndex === i}
              onClick={() => onSelectPreset(i)}
              style={{
                borderRadius: 10,
                overflow: "hidden",
                border: coverIndex === i ? "2px solid var(--lemo-action-background)" : "2px solid transparent",
                cursor: "pointer",
                padding: 0,
                background: "none",
              }}
            >
              <Cover cover={c} ratio="1-1" artSize={18} />
            </button>
          ))}
        </div>
      ) : null}
    </section>
  );
}
