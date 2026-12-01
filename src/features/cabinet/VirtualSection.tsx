"use client";

/**
 * 虚拟收藏分区面板（预拼装成果，独立分区，不冒充实体拥有）。
 * 2026-10 模块化重构自 CabinetView.tsx 拆出，DOM 与文案逐字迁移。
 * 空态行动入口跳转 /build（预拼装型号列表），与实体区空态入口区分。
 */
import Button from "@/components/ui/Button";
import { IconSpark } from "@/components/ui/Icons";
import { EmptyState } from "@/components/ui/States";
import { VirtualCard } from "@/features/cabinet/OwnedModelCard";
import type { CabinetLayout, VirtualCollectible } from "@/lib/types";

interface VirtualSectionProps {
  virtual: VirtualCollectible[];
  gridClass: string;
  layout: CabinetLayout;
  /** 批次5⑤：own 模式传 true → 卡片显示"换封面"入口（他人展柜只读） */
  canEdit?: boolean;
  isOwner?: boolean;
  /** 换封面成功后按 id 原地替换列表项（useCabinetData.onVirtualUpdated） */
  onCoverChanged?: (item: VirtualCollectible) => void;
}

export default function VirtualSection({ virtual, gridClass, layout, canEdit, isOwner, onCoverChanged }: VirtualSectionProps) {
  return virtual.length === 0 ? (
    /* 公开访客看到的是"TA 还没有"；「去预拼装」是主人侧行动入口，不给访客 */
    <EmptyState
      icon={<IconSpark size={40} strokeWidth={1.5} />}
      text={isOwner ? "完成预拼装后自动收入这里" : "TA 还没有虚拟收藏"}
      action={
        isOwner ? (
          <Button variant="soft" onClick={() => { if (typeof window !== "undefined") window.location.href = "/build"; }}>去预拼装</Button>
        ) : undefined
      }
    />
  ) : (
    <div className={gridClass}>
      {virtual.map((v) => (
        <VirtualCard
          key={v.id}
          item={v}
          compact={layout === "compact"}
          canEdit={canEdit}
          onCoverChanged={onCoverChanged}
        />
      ))}
    </div>
  );
}
