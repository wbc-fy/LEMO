"use client";

/**
 * 敏感词管理面板（批次7）：sensitive_words 集合的可视化增删。
 *
 * 语义（与 moderation.pb.js 钩子联动）：命中任一词的发帖/评论在服务端被拒
 * （400）；词表经 $app 直读，**增删即时生效，无需重启**。建议只收多字词——
 * 匹配是「包含」判定，单字词容易误伤正常内容。
 *
 * 表单取舍：单字段 + 单选 chips 的轻量表单，**不上 react-hook-form/zod**
 * （无校验矩阵/无联动/无草稿需求，受控 useState 足够；与 formSchemas 体系
 * 的多字段业务表单刻意区分）。重复词由 UNIQUE(word) 索引兜底 →
 * addSensitiveWord 走 isUniqueConflict 幂等判定返回 false → toast info。
 * 添加成功后整表重拉（create 不回传新行 id，本地无法拼行；量小无碍）。
 */
import { confirmAction } from "@/components/ui/ActionDialog";
import { useCallback, useEffect, useState } from "react";
import Button from "@/components/ui/Button";
import ChipRow from "@/components/ui/Chips";
import { IconTrash } from "@/components/ui/Icons";
import { EmptyState, ErrorBox, SkeletonRows } from "@/components/ui/States";
import { useToast } from "@/components/ui/Toast";
import { addSensitiveWord, deleteSensitiveWord, listSensitiveWords } from "@/lib/api";
import { reportReasonLabel, sensitiveWordCategories } from "@/lib/config";
import type { SensitiveWord, SensitiveWordCategory } from "@/lib/types";
import { isNotFound, errText } from "./shared";

/** 单词长度上限（UI 层约定；DB text 字段未设限，超长词无拦截意义） */
const WORD_MAX = 30;

export default function WordsPanel() {
  const toast = useToast();
  const [words, setWords] = useState<SensitiveWord[] | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [input, setInput] = useState("");
  const [category, setCategory] = useState<SensitiveWordCategory>(sensitiveWordCategories[0].key);
  const [adding, setAdding] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      setWords(await listSensitiveWords());
    } catch (err) {
      setError(errText(err));
      setWords(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const onAdd = async () => {
    const w = input.trim();
    if (!w) {
      toast.show("请先输入要添加的敏感词", "info");
      return;
    }
    setAdding(true);
    try {
      const ok = await addSensitiveWord(w, category);
      if (ok) {
        setInput("");
        toast.show(`已添加「${w}」，即刻生效`, "success");
        await load(); // create 不回传行 id → 整表重拉（量小）
      } else {
        toast.show(`「${w}」已在词库中`, "info");
      }
    } catch (err) {
      toast.show(`添加失败：${errText(err)}`, "error", () => void onAdd());
    } finally {
      setAdding(false);
    }
  };

  const onDelete = async (w: SensitiveWord) => {
    if (!await confirmAction("删除敏感词", `确认删除敏感词「${w.word}」？删除后含该词的内容即可正常发布（即时生效）。`)) return;
    setDeletingId(w.id);
    try {
      await deleteSensitiveWord(w.id);
      setWords((list) => list?.filter((x) => x.id !== w.id) ?? list);
      toast.show(`已删除「${w.word}」`, "success");
    } catch (err) {
      if (isNotFound(err)) {
        setWords((list) => list?.filter((x) => x.id !== w.id) ?? list);
        toast.show("该词已不存在，已从列表移除", "info");
      } else {
        toast.show(`删除失败：${errText(err)}`, "error");
      }
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div className="lm-col" style={{ gap: 12 }}>
      <p className="lm-meta" style={{ margin: 0 }}>
        命中词库的发帖/评论会被服务端直接拒绝；增删即时生效（无需重启）。匹配为「包含」判定，建议只收多字词，避免单字误伤。
      </p>

      {/* 添加表单（受控轻量表单，取舍见文件头注释） */}
      <section className="lm-card lm-col" style={{ gap: 10, padding: 14 }}>
        <h3 className="lm-section-title" style={{ margin: 0 }}>添加敏感词</h3>
        <label className="lm-field">
          <span className="lm-field__label">词语（{WORD_MAX} 字以内）</span>
          <input
            className="lm-input"
            type="text"
            value={input}
            maxLength={WORD_MAX}
            placeholder="如：代练上分"
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter") void onAdd(); }}
          />
        </label>
        <div className="lm-field">
          <span className="lm-field__label" id="lm-admin-word-cat">分类</span>
          <ChipRow
            items={sensitiveWordCategories.map((c) => ({ key: c.key, label: c.label }))}
            activeKey={category}
            onChange={(k) => setCategory(k as SensitiveWordCategory)}
            ariaLabel="敏感词分类"
          />
        </div>
        <Button loading={adding} onClick={() => void onAdd()} style={{ alignSelf: "flex-start" }}>
          添加到词库
        </Button>
      </section>

      {loading && !words ? (
        <SkeletonRows count={4} />
      ) : error ? (
        <ErrorBox title="词库加载失败" desc={error} onRetry={() => void load()} />
      ) : !words?.length ? (
        <EmptyState text="词库为空——添加第一个敏感词后，命中内容将被服务端拦截" />
      ) : (
        <section className="lm-col" style={{ gap: 8 }}>
          <h3 className="lm-section-title" style={{ margin: 0 }}>词库（共 {words.length} 词）</h3>
          <div className="lm-panel">
            {words.map((w, i) => (
              <div key={w.id}>
                {i > 0 ? <div className="lm-panel__divider" /> : null}
                <div className="lm-row lm-row--between" style={{ gap: 8, padding: "10px 14px" }}>
                  <span className="lm-row" style={{ gap: 8, minWidth: 0, alignItems: "center" }}>
                    <b className="lm-ellipsis-1" style={{ fontSize: 14 }}>{w.word}</b>
                    <span className="lm-badge lm-badge--neutral">{reportReasonLabel(w.category)}</span>
                  </span>
                  <button
                    type="button"
                    className="lm-icon-btn"
                    aria-label={`删除敏感词 ${w.word}`}
                    disabled={deletingId === w.id}
                    onClick={() => void onDelete(w)}
                    style={{ flex: "none", display: "inline-flex", alignItems: "center", color: "var(--lemo-danger)" }}
                  >
                    <IconTrash size={16} strokeWidth={1.8} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
