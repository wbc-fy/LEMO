"use client";

/**
 * 预拼装型号展示层编辑器（/admin「内容」页签）。
 * 只管展示字段：封面真图（上传/移除/取景）+ 封面文字 + 角标 + 排版行开关；
 * 几何（234 分件/步骤）不在此处——仍走 Blender 管线代码（展示层 CMS 决策）。
 * 表单取舍同 AnnouncementsPanel：轻量受控表单，不上 react-hook-form。
 */
import { useState } from "react";
import Button from "@/components/ui/Button";
import Cover from "@/components/ui/Cover";
import CoverFocusPicker from "@/components/ui/CoverFocusPicker";
import { IconCamera, IconTrash } from "@/components/ui/Icons";
import { useToast } from "@/components/ui/Toast";
import {
  adminClearBuildModelCover,
  adminUpdateBuildModel,
  adminUploadBuildModelCover,
} from "@/lib/api";
import type { AdminBuildModelRow } from "@/lib/api/admin";
import { errText } from "./shared";

interface Props {
  row: AdminBuildModelRow;
  onSaved: (next: AdminBuildModelRow) => void;
  onClose: () => void;
}

export default function BuildModelAdminEditor({ row, onSaved, onClose }: Props) {
  const toast = useToast();
  const [name, setName] = useState(row.name);
  const [series, setSeries] = useState(row.series);
  const [category, setCategory] = useState(row.category);
  const [difficulty, setDifficulty] = useState(row.difficulty);
  const [integrity, setIntegrity] = useState(row.integrity);
  const [est, setEst] = useState(row.estQuickMinutes ?? 0);
  const [parts, setParts] = useState(row.partsCount);
  const [steps, setSteps] = useState(row.stepsCount);
  const [sourceNote, setSourceNote] = useState(row.sourceNote ?? "");
  const [showSeriesRow, setShowSeriesRow] = useState(row.layout?.showSeriesRow !== false);
  const [showScaleRow, setShowScaleRow] = useState(row.layout?.showScaleRow !== false);
  const [focus, setFocus] = useState<[number, number] | undefined>(row.cover.focus);
  const [coverUrl, setCoverUrl] = useState<string | undefined>(row.cover.url);
  const [coverFilename, setCoverFilename] = useState<string | undefined>(row.coverFilename);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);

  const onUpload = async (file: File) => {
    setUploading(true);
    try {
      const res = await adminUploadBuildModelCover(row.id, file);
      setCoverUrl(res.url);
      setCoverFilename(res.filename);
      toast.show("封面已上传——保存后列表生效", "success");
    } catch (err) {
      toast.show(`上传失败：${errText(err)}`, "error");
    } finally {
      setUploading(false);
    }
  };

  const onClearCover = async () => {
    if (!coverFilename) return;
    if (!window.confirm("移除封面真图？将回落渐变+线描占位封面。")) return;
    try {
      await adminClearBuildModelCover(row.id, coverFilename);
      setCoverUrl(undefined);
      setCoverFilename(undefined);
      setFocus(undefined);
      toast.show("已移除封面真图", "success");
    } catch (err) {
      toast.show(`移除失败：${errText(err)}`, "error");
    }
  };

  const onSave = async () => {
    setSaving(true);
    try {
      const patch = {
        name,
        series,
        category,
        difficulty,
        integrity,
        estQuickMinutes: est,
        partsCount: parts,
        stepsCount: steps,
        sourceNote,
        cover: {
          gradient: row.cover.gradient,
          emoji: row.cover.emoji,
          focus,
        },
        layout: { showSeriesRow, showScaleRow },
      };
      await adminUpdateBuildModel(row.id, patch);
      onSaved({
        ...row,
        ...patch,
        estQuickMinutes: est || undefined,
        sourceNote: sourceNote || undefined,
        cover: { ...row.cover, focus, url: coverUrl },
        coverFilename,
      });
      toast.show("已保存——预拼装列表与工作台即时生效", "success");
    } catch (err) {
      toast.show(`保存失败：${errText(err)}`, "error");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="lm-card lm-card--pad lm-col" style={{ gap: 12 }}>
      <div className="lm-row lm-row--between" style={{ gap: 8 }}>
        <b className="lm-ellipsis-1">编辑型号：{row.name}</b>
        <Button size="sm" variant="secondary" onClick={onClose}>收起</Button>
      </div>

      {/* 封面真图 */}
      <section className="lm-col" style={{ gap: 8 }}>
        <span className="lm-field__label">封面图（不上传则用渐变+线描占位）</span>
        <div className="lm-row" style={{ gap: 12, alignItems: "flex-start" }}>
          <div style={{ width: 96, flex: "none" }}>
            <Cover cover={{ gradient: row.cover.gradient, emoji: row.cover.emoji, url: coverUrl, focus }} ratio="4-5" artSize={30} />
          </div>
          <div className="lm-col" style={{ gap: 8 }}>
            <label className="lm-btn lm-btn--secondary lm-btn--sm" style={{ cursor: uploading ? "wait" : "pointer" }}>
              <IconCamera size={14} strokeWidth={2} /> {coverUrl ? "更换封面图" : "上传封面图"}
              <input
                type="file"
                accept="image/*"
                style={{ display: "none" }}
                disabled={uploading}
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void onUpload(f);
                  e.target.value = "";
                }}
              />
            </label>
            {coverFilename ? (
              <Button size="sm" variant="secondary" onClick={() => void onClearCover()}>
                <IconTrash size={14} strokeWidth={1.8} /> 移除真图
              </Button>
            ) : null}
          </div>
        </div>
        {coverUrl ? <CoverFocusPicker src={coverUrl} focus={focus} onChange={setFocus} /> : null}
      </section>

      {/* 封面文字 */}
      <label className="lm-field">
        <span className="lm-field__label">名称（必填）</span>
        <input className="lm-input" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
      </label>
      <div className="lm-row" style={{ gap: 8 }}>
        <label className="lm-field" style={{ flex: 1 }}>
          <span className="lm-field__label">系列</span>
          <input className="lm-input" value={series} maxLength={40} onChange={(e) => setSeries(e.target.value)} />
        </label>
        <label className="lm-field" style={{ flex: 1 }}>
          <span className="lm-field__label">品类</span>
          <input className="lm-input" value={category} maxLength={20} onChange={(e) => setCategory(e.target.value)} />
        </label>
      </div>
      <div className="lm-row" style={{ gap: 8 }}>
        <label className="lm-field" style={{ flex: 1 }}>
          <span className="lm-field__label">难度（1-5）</span>
          <select className="lm-input" value={difficulty} onChange={(e) => setDifficulty(Number(e.target.value) as 1 | 2 | 3 | 4 | 5)}>
            {[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
        </label>
        <label className="lm-field" style={{ flex: 1 }}>
          <span className="lm-field__label">数据精度</span>
          <select className="lm-input" value={integrity} onChange={(e) => setIntegrity(e.target.value as "verified" | "beta")}>
            <option value="verified">已验证</option>
            <option value="beta">测试版</option>
          </select>
        </label>
      </div>
      <div className="lm-row" style={{ gap: 8 }}>
        <label className="lm-field" style={{ flex: 1 }}>
          <span className="lm-field__label">零件数</span>
          <input className="lm-input" type="number" min={0} value={parts} onChange={(e) => setParts(Number(e.target.value) || 0)} />
        </label>
        <label className="lm-field" style={{ flex: 1 }}>
          <span className="lm-field__label">步骤数</span>
          <input className="lm-input" type="number" min={0} value={steps} onChange={(e) => setSteps(Number(e.target.value) || 0)} />
        </label>
        <label className="lm-field" style={{ flex: 1 }}>
          <span className="lm-field__label">快速体验分钟（0=不显示）</span>
          <input className="lm-input" type="number" min={0} value={est} onChange={(e) => setEst(Number(e.target.value) || 0)} />
        </label>
      </div>
      <label className="lm-field">
        <span className="lm-field__label">数据来源与授权说明（已验证必须带授权记录编号）</span>
        <textarea className="lm-textarea" value={sourceNote} maxLength={500} onChange={(e) => setSourceNote(e.target.value)} />
      </label>

      {/* 排版行开关 */}
      <section className="lm-col" style={{ gap: 8 }}>
        <span className="lm-field__label">卡片排版（标题恒显示；信息行可隐藏）</span>
        <label className="lm-row" style={{ gap: 8, alignItems: "center", cursor: "pointer" }}>
          <input type="checkbox" checked={showSeriesRow} onChange={(e) => setShowSeriesRow(e.target.checked)} />
          <span className="lm-meta">显示「系列 · 品类 · 难度」行</span>
        </label>
        <label className="lm-row" style={{ gap: 8, alignItems: "center", cursor: "pointer" }}>
          <input type="checkbox" checked={showScaleRow} onChange={(e) => setShowScaleRow(e.target.checked)} />
          <span className="lm-meta">显示「零件 · 步骤 · 预计时长」行</span>
        </label>
      </section>

      <div className="lm-row" style={{ gap: 8, justifyContent: "flex-end" }}>
        <Button variant="secondary" onClick={onClose}>取消</Button>
        <Button loading={saving} onClick={() => void onSave()}>保存</Button>
      </div>
    </div>
  );
}