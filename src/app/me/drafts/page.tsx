"use client";

/**
 * 草稿箱（路由 /me/drafts）
 * 集中查看/删除本机自动保存的表单草稿。当前草稿来源为展柜两个表单
 * （useDraftForm watch 订阅即写）：藏品录入草稿（addItemDraft）与
 * 收藏集编辑器草稿（setEditorDraft）；发布页无草稿机制（busyRef 防重提交）。
 * 草稿是本地优先设计（断网/中断保留未提交内容），不依赖后端——
 * 重新打开展柜中对应表单即自动恢复，此页提供集中管理入口。
 * 草稿是无类型本地存储 blob：字段一律防御性读取（typeof 收窄），坏数据按无草稿处理。
 */
import { useState } from "react";
import Link from "next/link";
import TopBar from "@/components/ui/TopBar";
import { EmptyState } from "@/components/ui/States";
import {
  IconArchive,
  IconCabinet,
  IconChevronRight,
  IconStar,
  type IconProps,
} from "@/components/ui/Icons";
import { useToast } from "@/components/ui/Toast";
import { storageKeys } from "@/lib/config";
import { storageGet, storageRemove } from "@/lib/utils";

interface DraftEntry {
  key: string;
  label: string;
  preview: string;
  icon: (p: IconProps) => React.ReactElement;
}

/** 防御性取字符串字段（trim 后空串视为未填） */
function str(obj: Record<string, unknown>, field: string): string {
  const v = obj[field];
  return typeof v === "string" ? v.trim() : "";
}

/** 扫描本机草稿（与两个表单的 readDraft 校验语义对齐：
 *  藏品草稿有实际填写内容才算；收藏集草稿须 blocks 为数组——CollectionEditor 同款校验） */
function collectDrafts(): DraftEntry[] {
  const out: DraftEntry[] = [];
  const item = storageGet<Record<string, unknown> | null>(storageKeys.addItemDraft, null);
  if (item && typeof item === "object") {
    const name = str(item, "name");
    const note = str(item, "note");
    if (name || note) {
      out.push({
        key: storageKeys.addItemDraft,
        label: "藏品录入草稿",
        preview: name || note,
        icon: IconCabinet,
      });
    }
  }
  const set = storageGet<Record<string, unknown> | null>(storageKeys.setEditorDraft, null);
  if (set && typeof set === "object" && Array.isArray(set.blocks)) {
    const title = str(set, "title");
    if (title || set.blocks.length > 0) {
      out.push({
        key: storageKeys.setEditorDraft,
        label: "收藏集编辑草稿",
        preview: title || `${set.blocks.length} 个内容块`,
        icon: IconStar,
      });
    }
  }
  return out;
}

export default function DraftsPage() {
  // 初始化函数只在客户端挂载时执行一次（本页 "use client"，localStorage 可用）
  const [drafts, setDrafts] = useState<DraftEntry[]>(collectDrafts);
  const toast = useToast();

  /** 删除草稿 = 破坏性操作，需确认（规范 §04.2 全局交互约束） */
  const onDelete = (entry: DraftEntry) => {
    if (!window.confirm(`确定删除「${entry.label}」吗？删除后不可恢复。`)) return;
    storageRemove(entry.key);
    setDrafts(collectDrafts());
    toast.show("草稿已删除", "success");
  };

  return (
    <>
      <TopBar title="草稿箱" showBack backHref="/me" />
      <div className="lm-page lm-col" style={{ gap: 16, maxWidth: 720 }}>
        <p className="lm-meta">
          在展柜录入藏品或编辑收藏集时，表单内容会自动保存在本机浏览器（断网/中断不丢失）；
          重新打开对应表单即自动恢复，可在此集中删除。
        </p>

        {drafts.length === 0 ? (
          <EmptyState
            icon={<IconArchive size={40} strokeWidth={1.5} />}
            text="没有待恢复的草稿"
          />
        ) : (
          <section className="lm-col" style={{ gap: 8 }}>
            <div className="lm-panel">
              {drafts.map((entry, i) => (
                <div key={entry.key}>
                  {i > 0 ? <div className="lm-panel__divider" /> : null}
                  <div className="lm-list-item">
                    <span className="lm-list-item__icon" aria-hidden>
                      <entry.icon size={19} strokeWidth={1.7} />
                    </span>
                    <span className="lm-list-item__main">
                      {entry.label}
                      <span className="lm-meta lm-ellipsis-1" style={{ display: "block", fontSize: 12 }}>
                        {entry.preview}
                      </span>
                    </span>
                    <button
                      type="button"
                      onClick={() => onDelete(entry)}
                      style={{
                        flex: "none", border: "none", background: "none", cursor: "pointer",
                        color: "var(--lemo-danger)", fontSize: 13, padding: "8px 4px",
                      }}
                      aria-label={`删除${entry.label}`}
                    >
                      删除
                    </button>
                    <Link
                      href="/cabinet"
                      className="lm-list-item__arrow"
                      aria-label="去展柜继续编辑"
                      style={{ display: "inline-flex", alignItems: "center", gap: 2, color: "var(--lemo-text-muted)", fontSize: 12, textDecoration: "none" }}
                    >
                      去展柜
                      <IconChevronRight size={15} strokeWidth={2} />
                    </Link>
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}
      </div>
    </>
  );
}
