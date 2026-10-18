"use client";

/**
 * 收藏集模块列表（useFieldArray 纵向编排 + 排序 + 六块型行内编辑）。
 * 2026-10 模块化重构自 CollectionEditor.tsx 拆出，DOM 与文案逐字迁移。
 * register 为 RHF 稳定引用：子组件内 {...register(`blocks.${i}.text`)}
 *   与原内联写法逐字节等价（文本块直接注册进父表单，不经本地 state）。
 * 块增删/移动/心愿移除/心愿选择器打开均经回调由父级执行（父级持有
 *   useFieldArray 的 append/swap/remove/update 与 blockId 上下文）。
 */
import Button from "@/components/ui/Button";
import Cover from "@/components/ui/Cover";
import {
  IconArrowDown,
  IconArrowUp,
  IconClose,
  IconPlus,
  IconTrash,
} from "@/components/ui/Icons";
import type { CollectionSetFormValues } from "@/lib/formSchemas";
import type { OwnedModel } from "@/lib/types";
import type { FieldArrayWithId, UseFormRegister } from "react-hook-form";

/** 块类型中文标签（模块行头部徽标）。
 *  契约三角警示：kind 六值 ["title","paragraph","models","wishlist",
 *  "banner","divider"] 在 formSchemas.ts / schemas.ts / types.ts 三处
 *  逐字一致（收藏集块结构同构契约），增删块型必须三处同步。 */
const BLOCK_KIND_LABEL: Record<string, string> = {
  title: "章节标题",
  paragraph: "段落",
  models: "藏品组",
  wishlist: "心愿单",
  banner: "横幅",
  divider: "分隔线",
};

interface BlockListProps {
  fields: FieldArrayWithId<CollectionSetFormValues, "blocks">[];
  register: UseFormRegister<CollectionSetFormValues>;
  /** 藏品查找表（models 块渲染引用藏品名/emoji；藏品被删时显示占位文案） */
  modelsById: Record<string, OwnedModel | undefined>;
  onMove: (index: number, dir: -1 | 1) => void;
  onRemove: (index: number) => void;
  onRemoveWish: (blockId: string, wishId: string) => void;
  onOpenWishPicker: (blockId: string) => void;
}

export default function BlockList({
  fields,
  register,
  modelsById,
  onMove,
  onRemove,
  onRemoveWish,
  onOpenWishPicker,
}: BlockListProps) {
  return (
    <div className="lm-col" style={{ gap: 8 }}>
      <span className="lm-field__label">内容模块（{fields.length}）</span>
      {fields.length === 0 ? (
        <p className="lm-meta" style={{ padding: "12px 0" }}>
          还没有模块。用下方按钮添加章节标题、段落、藏品组、心愿单、横幅或分隔线。
        </p>
      ) : null}
      {fields.map((field, i) => (
        <div key={field.id} className="lm-panel" style={{ padding: 10 }}>
          {/* ---- 模块行头部：类型徽标 + 上移/下移/删除 ---- */}
          <div className="lm-row--between" style={{ marginBottom: 6 }}>
            <span className="lm-badge lm-badge--neutral">{BLOCK_KIND_LABEL[field.kind] ?? field.kind}</span>
            <span className="lm-row" style={{ gap: 2 }}>
              <button type="button" className="lm-icon-btn" style={{ width: 34, height: 34 }} aria-label="上移" onClick={() => onMove(i, -1)}>
                <IconArrowUp size={16} />
              </button>
              <button type="button" className="lm-icon-btn" style={{ width: 34, height: 34 }} aria-label="下移" onClick={() => onMove(i, 1)}>
                <IconArrowDown size={16} />
              </button>
              <button type="button" className="lm-icon-btn" style={{ width: 34, height: 34, color: "var(--lemo-danger)" }} aria-label="删除模块" onClick={() => onRemove(i)}>
                <IconTrash size={16} />
              </button>
            </span>
          </div>
          {/* ---- 按块类型渲染对应的编辑控件（文本块直接 register 进表单；
                 maxLength 与 formSchemas 的 zod 上限双保险：前端限输入、契约限提交） ---- */}
          {field.kind === "title" ? (
            <input className="lm-input" placeholder="章节标题" maxLength={30} {...register(`blocks.${i}.text`)} />
          ) : null}
          {field.kind === "paragraph" ? (
            <textarea className="lm-textarea" placeholder="故事段落…" maxLength={500} {...register(`blocks.${i}.text`)} />
          ) : null}
          {/* ---- 藏品组：引用展示（底层藏品数据唯一，不重复上传） ---- */}
          {field.kind === "models" ? (
            <div className="lm-row" style={{ flexWrap: "wrap", gap: 6 }}>
              {(field.modelIds ?? []).map((id) => {
                const m = modelsById[id];
                return (
                  <span key={id} className="lm-badge lm-badge--neutral">
                    {m ? `${m.cover.emoji ?? ""} ${m.modelName}` : "（藏品已删除）"}
                  </span>
                );
              })}
              {(field.modelIds ?? []).length === 0 ? <span className="lm-meta">未选择藏品</span> : null}
            </div>
          ) : null}
          {/* ---- 心愿单：快照内嵌条目 + 追加入口 ---- */}
          {field.kind === "wishlist" ? (
            <div className="lm-col" style={{ gap: 8 }}>
              <div className="lm-row" style={{ flexWrap: "wrap", gap: 6 }}>
                {(field.wishes ?? []).map((w) => (
                  <span key={w.id} className="lm-badge lm-badge--info" style={{ gap: 4 }}>
                    ☆ {w.modelName}
                    <button
                      type="button"
                      aria-label={`移除心愿 ${w.modelName}`}
                      onClick={() => onRemoveWish(field.id, w.id)}
                      style={{ display: "inline-flex", background: "none", border: "none", cursor: "pointer", color: "inherit", padding: 0 }}
                    >
                      <IconClose size={12} strokeWidth={2.2} />
                    </button>
                  </span>
                ))}
                {(field.wishes ?? []).length === 0 ? <span className="lm-meta">还没有心愿，点击下方按钮添加</span> : null}
              </div>
              <Button variant="soft" size="sm" onClick={() => onOpenWishPicker(field.id)}>
                <IconPlus size={14} /> 添加心愿
              </Button>
            </div>
          ) : null}
          {field.kind === "banner" ? <Cover cover={field.cover} height={72} emojiSize={26} rounded /> : null}
          {field.kind === "divider" ? <div style={{ height: 1, background: "var(--lemo-border)" }} aria-hidden /> : null}
        </div>
      ))}
    </div>
  );
}
