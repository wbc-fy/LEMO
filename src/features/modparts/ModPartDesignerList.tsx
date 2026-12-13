"use client";

/**
 * 指南 03「设计师」tab：公开作品数降序的创作者发现入口（Batch 03A 起与
 * /designers 共用 DesignerEntryCard，仅信息密度更低：不渲染代表作行）。
 * 头像/昵称进公开主页、关注按钮独立交互；作品数来自公开作品聚合
 * （无公开作品的不进列表）。完整的设计师索引页仍属指南 04。
 */
import Link from "next/link";
import { EmptyState } from "@/components/ui/States";
import DesignerEntryCard from "@/features/designers/DesignerEntryCard";
import type { ModPartDesigner } from "@/lib/api";

export default function ModPartDesignerList({
  designers,
  keyword,
}: {
  designers: ModPartDesigner[];
  /** 搜索词（本 tab 在前端按昵称/乐模号过滤，不打断设计师索引） */
  keyword: string;
}) {
  const kw = keyword.trim().toLowerCase();
  const visible = kw
    ? designers.filter((d) => d.name.toLowerCase().includes(kw) || d.handle.toLowerCase().includes(kw))
    : designers;

  if (!visible.length) {
    return <EmptyState text={kw ? "没有匹配的设计师" : "还没有公开作品的设计师"} />;
  }

  return (
    <div className="lm-discovery__designers">
      <div className="lm-discovery__designers-head">
        <span className="lm-meta">按公开作品数排序</span>
        <Link href="/designers" className="lm-discovery__designers-all">
          全部设计师 ›
        </Link>
      </div>
      {visible.map((designer) => (
        <DesignerEntryCard key={designer.id} designer={designer} compact />
      ))}
    </div>
  );
}
