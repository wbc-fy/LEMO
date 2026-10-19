"use client";

/**
 * 展柜资料头卡（规范 §05.3：头像/昵称/封面/统计/分享）。
 * 2026-10 模块化重构自 CabinetView.tsx 拆出，DOM 与文案逐字迁移。
 * 统计行遵守"实体与虚拟分开计数，不合并"规则（规划 §04.1）：
 *   实体按盒数累计（totalBoxes 由 useCabinetData 派生），虚拟/收藏集按条目数。
 */
import Button from "@/components/ui/Button";
import Cover from "@/components/ui/Cover";
import { IconShare } from "@/components/ui/Icons";
import type { User } from "@/lib/types";

interface CabinetHeaderProps {
  owner: User;
  /** 实体藏品盒数累计（同型号多盒按 boxes 求和） */
  totalBoxes: number;
  virtualCount: number;
  setsCount: number;
  onShare: () => void;
}

export default function CabinetHeader({ owner, totalBoxes, virtualCount, setsCount, onShare }: CabinetHeaderProps) {
  return (
    <div className="lm-card lm-card--pad">
      <div className="lm-row" style={{ gap: 12 }}>
        <div style={{ width: 56, height: 56, borderRadius: "50%", overflow: "hidden", flex: "none" }}>
          <Cover cover={owner.avatar} height={56} emojiSize={26} />
        </div>
        <div className="lm-col" style={{ flex: 1, minWidth: 0, gap: 2 }}>
          <div className="lm-row" style={{ gap: 6 }}>
            <span style={{ fontSize: 18, fontWeight: 700 }} className="lm-ellipsis-1">{owner.name}</span>
            {/* 官方认证徽章读 official（批次6①与邮箱验证 verified 解耦） */}
            {owner.official ? <span className="lm-badge lm-badge--verify">✓ 认证</span> : null}
          </div>
          {owner.bio ? <div className="lm-muted lm-ellipsis-1" style={{ fontSize: 13 }}>{owner.bio}</div> : null}
        </div>
        <Button variant="secondary" size="sm" onClick={onShare}><IconShare size={15} /> 分享</Button>
      </div>
      {/* 统计行：实体与虚拟分开计数，不合并 */}
      <div className="lm-row" style={{ gap: 20, marginTop: 12, justifyContent: "space-around" }}>
        <span className="lm-meta">实体藏品 <b style={{ color: "var(--lemo-text)", fontSize: 16 }}>{totalBoxes}</b></span>
        <span className="lm-meta">虚拟收藏 <b style={{ color: "var(--lemo-text)", fontSize: 16 }}>{virtualCount}</b></span>
        <span className="lm-meta">收藏集 <b style={{ color: "var(--lemo-text)", fontSize: 16 }}>{setsCount}</b></span>
        <span className="lm-meta">关注者 <b style={{ color: "var(--lemo-text)", fontSize: 16 }}>{owner.stats?.followers ?? 0}</b></span>
      </div>
    </div>
  );
}
