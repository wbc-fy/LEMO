"use client";

/**
 * 改件管理编辑器（/admin「内容」页签）：管理员代设计师改展示内容。
 * 封面=首张效果图（modPartCover 教义）→「点图设封面」= moveFirst 重排，
 * 提交走 PhotoEdit.reorder 纯重排路径（core.applyPhotoEdit）。
 * authorId/status 不动：身份钩子回滚改走者，处置走「稿件处置」页签。
 */
import { useEffect, useState } from "react";
import Button from "@/components/ui/Button";
import CoverFocusPicker from "@/components/ui/CoverFocusPicker";
import { useToast } from "@/components/ui/Toast";
import MultiPhotoPicker from "@/features/cabinet/MultiPhotoPicker";
import { usePhotoEditState } from "@/features/cabinet/usePhotoEditState";
import { adminEditModPartPhotos, adminUpdateModPart } from "@/lib/api";
import type { AdminModPartRow } from "@/lib/api/admin";
import { modPartCategories, modPartLicenseMeta } from "@/lib/config";
import type { ModPartLicense } from "@/lib/types";
import { errText } from "./shared";

const CATEGORY_OPTIONS = modPartCategories.filter((c) => c !== "全部");

interface Props {
  row: AdminModPartRow;
  onSaved: (next: AdminModPartRow) => void;
  onClose: () => void;
}

export default function ModPartAdminEditor({ row, onSaved, onClose }: Props) {
  const toast = useToast();
  const [title, setTitle] = useState(row.title);
  const [intro, setIntro] = useState(row.intro ?? "");
  const [fitText, setFitText] = useState(row.fitText ?? "");
  const [category, setCategory] = useState(row.category ?? "");
  const [license, setLicense] = useState<ModPartLicense>(row.license);
  const [focus, setFocus] = useState<[number, number] | undefined>(row.coverFocus);
  const [saving, setSaving] = useState(false);
  const photo = usePhotoEditState({ maxFiles: 6, onError: (m) => toast.show(m, "info") });

  useEffect(() => {
    photo.init(row.effectPhotos);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- 按行 id 重置编辑态
  }, [row.id]);

  const onSave = async () => {
    setSaving(true);
    try {
      await adminUpdateModPart(row.id, {
        title,
        intro,
        fitText,
        category,
        license,
        coverFocus: focus ?? null,
      });
      const edit = photo.buildEdit();
      let photos = row.effectPhotos;
      if (edit) {
        photos = await adminEditModPartPhotos(row.id, edit);
        // 重置基线顺序：否则下次纯文字保存会把已落库顺序当「纯重排」再重传一遍 kept
        photo.init(photos);
      }
      onSaved({
        ...row,
        title: title.trim(),
        intro: intro.trim() || undefined,
        fitText: fitText.trim() || undefined,
        category: category || undefined,
        license,
        coverFocus: focus,
        effectPhotos: photos,
      });
      toast.show("已保存——改件列表与详情即时生效", "success");
    } catch (err) {
      toast.show(`保存失败：${errText(err)}`, "error");
    } finally {
      setSaving(false);
    }
  };

  const previewSrc = photo.entries[0]?.src ?? row.effectPhotos[0]?.url;

  return (
    <div className="lm-card lm-card--pad lm-col" style={{ gap: 12 }}>
      <div className="lm-row lm-row--between" style={{ gap: 8 }}>
        <b className="lm-ellipsis-1">编辑改件：{row.title}</b>
        <Button size="sm" variant="secondary" onClick={onClose}>收起</Button>
      </div>

      <MultiPhotoPicker
        entries={photo.entries}
        coverKey={photo.effectiveCoverKey()}
        presets={[]}
        presetIndex={0}
        maxFiles={6}
        label="效果图（首图=封面；点图设为封面即移到首位）"
        showPresets={false}
        busy={saving}
        onAddFiles={photo.addFiles}
        onRemove={photo.removeEntry}
        onPickCover={photo.moveFirst}
        onSelectPreset={() => undefined}
      />
      {previewSrc ? <CoverFocusPicker src={previewSrc} focus={focus} onChange={setFocus} /> : null}

      <label className="lm-field">
        <span className="lm-field__label">标题（必填）</span>
        <input className="lm-input" value={title} maxLength={80} onChange={(e) => setTitle(e.target.value)} />
      </label>
      <label className="lm-field">
        <span className="lm-field__label">简介</span>
        <textarea className="lm-textarea" value={intro} maxLength={500} onChange={(e) => setIntro(e.target.value)} />
      </label>
      <label className="lm-field">
        <span className="lm-field__label">适配机体自填文本（、分隔；优先于机体关联显示）</span>
        <input className="lm-input" value={fitText} maxLength={120} onChange={(e) => setFitText(e.target.value)} />
      </label>
      <div className="lm-row" style={{ gap: 8 }}>
        <label className="lm-field" style={{ flex: 1 }}>
          <span className="lm-field__label">门类</span>
          <select className="lm-input" value={category} onChange={(e) => setCategory(e.target.value)}>
            <option value="">未标</option>
            {CATEGORY_OPTIONS.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
        </label>
        <label className="lm-field" style={{ flex: 1 }}>
          <span className="lm-field__label">授权档</span>
          <select className="lm-input" value={license} onChange={(e) => setLicense(e.target.value as ModPartLicense)}>
            {(Object.keys(modPartLicenseMeta) as ModPartLicense[]).map((k) => (
              <option key={k} value={k}>{modPartLicenseMeta[k].label}</option>
            ))}
          </select>
        </label>
      </div>

      <div className="lm-row" style={{ gap: 8, justifyContent: "flex-end" }}>
        <Button variant="secondary" onClick={onClose}>取消</Button>
        <Button loading={saving} onClick={() => void onSave()}>保存</Button>
      </div>
    </div>
  );
}
