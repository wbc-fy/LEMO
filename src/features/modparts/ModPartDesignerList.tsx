"use client";

/**
 * 指南 03「设计师」tab：公开作品数降序的设计师索引行。
 * 头像/昵称进公开主页；作品数来自公开作品聚合（无公开作品的不进列表）。
 * 本 tab 只做发现入口，完整的设计师索引页属指南 04。
 */
import Link from "next/link";
import AvatarLink from "@/components/ui/AvatarLink";
import { EmptyState } from "@/components/ui/States";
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
        <div key={designer.id} className="lm-discovery__designer">
          <AvatarLink
            handle={designer.handle}
            name={designer.name}
            cover={designer.avatar}
            size={44}
            artSize={24}
          />
          <div className="lm-discovery__designer-text">
            <Link href={`/u/${encodeURIComponent(designer.handle)}`} className="lm-discovery__designer-name lm-ellipsis-1">
              {designer.name}
            </Link>
            <span className="lm-meta lm-ellipsis-1">
              @{designer.handle} · {designer.worksCount} 件公开作品
            </span>
          </div>
          <Link
            href={`/u/${encodeURIComponent(designer.handle)}`}
            className="lm-discovery__designer-cta"
            aria-label={`查看 ${designer.name} 的主页`}
          >
            ›
          </Link>
        </div>
      ))}
    </div>
  );
}
