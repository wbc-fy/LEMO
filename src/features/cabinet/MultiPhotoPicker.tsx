"use client";
import { useState } from "react";
import ReviewImage from "@/components/ui/ReviewImage";

/**
 * 批次13④：藏品多图选择器（AddItemSheet 第①步 / VirtualCard「管理图片」共用）。
 * 纯受控展示组件——状态机在 usePhotoEditState（keep/remove/add + 封面选中键），
 * 本组件只渲染 + 收回调（CoverPicker「照片读取与 setValue 留在调用方」同款分工）。
 *
 * 交互（「从 N 选一」先例三处同构：CoverPicker 预设网格 / CollectionEditor /
 * WishPicker 的 aria-pressed + 2px primary 边框高亮，样式段 lightbox.css lm-mpp-*）：
 * - 有图：网格逐张缩略图，点图 = 设为封面（「封面」角标 + aria-pressed），
 *   右上角 × = 删除（existing 记入 remove 集 / new 直接移出；local 离线项只读）；
 *   尾部「+ 添加」瓦片（input multiple，张数上限与逐张校验在 hook 内）；
 * - 无图：主预览 + 「从相册选择（可多选）」+ 预设渐变 8 枚网格（CoverPicker 布局
 *   延续——预设只在无图时出现，删光图即回落预设封面，与旧单图交互一致）。
 *
 * ⚠️ CoverPicker.tsx 零改动：publish/me-edit 两个单图复用方零回归（批次13 侦察
 * 定案——改 multiple 会波及，双组件并存；预设数据源 PRESET_COVERS 单一来源防漂移）。
 */
import Cover from "@/components/ui/Cover";
import styles from "./entry.module.css";
import { IconCamera, IconGallery } from "@/components/ui/Icons";
import type { CoverStyle } from "@/lib/types";
import type { PhotoEntry } from "./usePhotoEditState";

interface MultiPhotoPickerProps {
  entries: PhotoEntry[];
  /** 有效封面键（调用方传 hook 的 effectiveCoverKey()；null = 无图预设态） */
  coverKey: string | null;
  presets: CoverStyle[];
  presetLabels?: Record<string, string>;
  /** 预设高亮索引（无图态用） */
  presetIndex: number;
  maxFiles: number;
  /** 区块标题（AddItemSheet 步骤编号语境默认值） */
  label?: string;
  /** 无图态是否显示预设渐变网格（默认 true=AddItemSheet 封面回落语义；
   *  VirtualCard「管理图片」传 false——虚拟收藏预设渐变来自工作台产物，
   *  本 Sheet 只编图片，不放预设入口防「选了预设却没保存」的误导） */
  showPresets?: boolean;
  cabinet?: boolean;
  libraryImage?: string;
  compact?: boolean;
  busy?: boolean;
  onAddFiles: (files: File[]) => void;
  onRemove: (key: string) => void;
  onPickCover: (key: string) => void;
  onSelectPreset: (index: number) => void;
}

export default function MultiPhotoPicker({
  entries,
  coverKey,
  presets,
  presetLabels,
  presetIndex,
  maxFiles,
  label = "① 照片",
  showPresets = true,
  cabinet = false,
  libraryImage,
  compact = false,
  busy = false,
  onAddFiles,
  onRemove,
  onPickCover,
  onSelectPreset,
}: MultiPhotoPickerProps) {
  const [showArt, setShowArt] = useState(false);
  const hasEntries = entries.length > 0;
  const canAdd = entries.length < maxFiles && !busy;

  /** 多选 input（隐藏；两处入口共用同一 handler——value 清空允许重选同一文件） */
  const fileInput = (
    <input
      type="file"
      accept="image/*"
      multiple
      className="lm-mpp-file-input"
      disabled={busy}
      onChange={(e) => {
        const files = Array.from(e.target.files ?? []);
        if (files.length) onAddFiles(files);
        e.target.value = "";
      }}
    />
  );

  const selectedArt = presets[presetIndex]?.noteArt;
  const artLabel = selectedArt && presetLabels?.[selectedArt];
  const presetGrid = (
    <div className="lm-mpp-presets">
      {presets.map((c, i) => (
        <button
          key={i}
          type="button"
          className="lm-mpp-preset"
          aria-label={c.noteArt && presetLabels ? presetLabels[c.noteArt] : `选择预设封面 ${i + 1}`}
          aria-pressed={presetIndex === i}
          onClick={() => onSelectPreset(i)}
        >
          <Cover cover={c} ratio={c.noteArt ? "4-5" : "1-1"} artSize={18} />
        </button>
      ))}
    </div>
  );

  if (compact && !hasEntries && showPresets) {
    return (
      <section className="lm-publish-media" aria-label={label}>
        <label className="lm-publish-media__add">
          <IconCamera size={22} aria-hidden />
          <span>添加图片<small>最多 {maxFiles} 张</small></span>
          {fileInput}
        </label>
        <button type="button" className="lm-mpp-presets-toggle" aria-expanded={showArt}
          aria-label={artLabel ? "预设封面，AI 生成，已选" + artLabel : "预设封面，AI 生成"}
          onClick={() => setShowArt(!showArt)}>
          {selectedArt ? (
            <span className="lm-publish-media__thumbnail">
              <Cover cover={presets[presetIndex]} ratio="4-5" artSize={18} />
            </span>
          ) : <IconGallery size={22} aria-hidden />}
          <span className="lm-publish-media__name">{artLabel || "预设封面"}<small>AI 生成</small></span>
        </button>
        {showArt && presetGrid}
      </section>
    );
  }

  if (cabinet && !hasEntries) {
    return (
      <section>
        <label className={libraryImage ? styles.libraryCover : styles.upload}>
          {libraryImage ? (
            <>
              <img src={libraryImage} alt="模型库封面" />
              <span><IconGallery size={16} />换成自己的照片</span>
            </>
          ) : (
            <>
              <IconCamera size={24} />
              <strong>添加藏品照片</strong>
              <span>最多 {maxFiles} 张 · 自动压缩</span>
            </>
          )}
          {fileInput}
        </label>
      </section>
    );
  }

  return (
    <section className="lm-col" style={{ gap: 8 }}>
      <span className="lm-field__label">
        {cabinet ? <>藏品照片
          <small className={styles.photoTools}>
            {entries.length} / {maxFiles}
            {canAdd && <label>＋ 继续添加{fileInput}</label>}
          </small></> : label}
      </span>

      {!hasEntries && !showPresets ? (
        /* 纯图片管理态（VirtualCard）：无图时只给「添加图片」大瓦片 */
        <>
          <div className="lm-mpp-grid">
            {canAdd ? (
              <label className="lm-mpp-add" style={{ cursor: busy ? "wait" : "pointer", aspectRatio: "1 / 1" }}>
                + 添加图片
                {fileInput}
              </label>
            ) : null}
          </div>
          <p className="lm-meta">最多 {maxFiles} 张</p>
        </>
      ) : hasEntries ? (
        <>
          <div className="lm-mpp-grid">
            {entries.map((entry, i) => {
              const isCover = coverKey === entry.key;
              return (
                <div className="lm-mpp-cell" key={entry.key}>
                  <button
                    type="button"
                    className="lm-mpp-thumb"
                    aria-pressed={isCover}
                    aria-label={`第 ${i + 1} 张图${isCover ? "（当前封面）" : ""}，点击设为封面`}
                    title={entry.kind === "local" ? "离线图片：联网保存后由服务端图片接管" : "点击设为封面"}
                    onClick={() => onPickCover(entry.key)}
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element -- src 三态（thumb url/dataURL/本地副本 url）通吃，Cover 组件的渐变占位语义在此不适用 */}
                    <ReviewImage src={entry.src} alt="" loading="lazy" decoding="async" />
                    {isCover ? <span className="lm-mpp-badge">封面</span> : null}
                  </button>
                  {entry.kind !== "local" ? (
                    <button
                      type="button"
                      className="lm-mpp-del"
                      aria-label={`删除第 ${i + 1} 张图`}
                      onClick={() => onRemove(entry.key)}
                    >
                      ×
                    </button>
                  ) : null}
                </div>
              );
            })}
            {!cabinet && canAdd ? (
              <label className="lm-mpp-add" style={{ cursor: busy ? "wait" : "pointer" }}>
                + 添加图片
                {fileInput}
              </label>
            ) : null}
          </div>
          {!compact && (
            <p className="lm-meta" style={{ margin: 0 }}>
              {cabinet ? "轻点照片设为封面" : `点图设为封面，最多 ${maxFiles} 张`}
            </p>
          )}
        </>
      ) : (
        <>
          {/* 无图态：主预览 + 相册入口 + 预设网格（CoverPicker 布局延续） */}
          <div className="lm-row" style={{ gap: 12 }}>
            <div style={{ width: 84, flex: "none", borderRadius: 12, overflow: "hidden" }}>
              <Cover cover={presets[presetIndex % presets.length]} ratio="1-1" artSize={30} />
            </div>
            <div className="lm-col" style={{ gap: 8 }}>
              <label
                className="lm-btn lm-btn--secondary lm-btn--sm"
                style={{ cursor: busy ? "wait" : "pointer" }}
              >
                <IconCamera size={14} strokeWidth={2} /> 从相册选择（可多选）
                {fileInput}
              </label>
              <span className="lm-meta">或选预设封面</span>
            </div>
          </div>
          {presetGrid}
        </>
      )}
    </section>
  );
}
