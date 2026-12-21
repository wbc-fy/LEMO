"use client";
import { featureFlags } from "@/lib/config";

/**
 * 收藏集分区面板（own 模式含新建/编辑入口；public 模式只读陈列）。
 * 2026-10 模块化重构自 CabinetView.tsx 拆出，DOM 与文案逐字迁移。
 * 编辑入口为卡片右下角绝对定位按钮（own 模式独有）；
 *   新建与编辑共用 onOpenEditor（null = 新建，传 set = 编辑）。
 */
import Button from "@/components/ui/Button";
import { IconArchive, IconPlus } from "@/components/ui/Icons";
import { EmptyState } from "@/components/ui/States";
import CollectionSetCard from "@/features/cabinet/CollectionSetCard";
import type { CollectionSet } from "@/lib/types";

interface SetsSectionProps {
  mode: "own" | "public";
  sets: CollectionSet[];
  columns?: number;
  inspect?: (item:CollectionSet)=>void;
  /** null = 新建收藏集；传 set = 编辑该收藏集 */
  onOpenEditor: (set: CollectionSet | null) => void;
}

export default function SetsSection({ mode, sets, onOpenEditor, columns=2, inspect }: SetsSectionProps) {
  return (
    <div className="lm-col" style={{ gap: 12 }}>
      {mode === "own" ? (
        <Button
          variant="soft"
          onClick={() => {
            onOpenEditor(null);
          }}
        >
          <IconPlus size={16} /> 新建收藏集
        </Button>
      ) : null}
      {sets.length === 0 ? (
        /* 公开访客看到的是"TA 还没有"，不是教主人怎么建——owner 口吻文案只给 own 模式 */
        <EmptyState
          icon={<IconArchive size={40} strokeWidth={1.5} />}
          text={
            mode === "own"
              ? "还没有收藏集"
              : "TA 还没有公开收藏集"
          }
        />
      ) : (
        /* ---- 收藏集卡片双列网格；own 模式叠加编辑入口 ---- */
        <div className="lm-grid-2col" style={{gridTemplateColumns:"repeat("+columns+",minmax(0,1fr))"}}>
          {sets.map((s) => (
            <div key={s.id} style={{ position: "relative" }}>
              <CollectionSetCard set={s} />
            {inspect&&<button className="lm-btn lm-btn--text" style={{background:"transparent",border:0,borderRadius:0,padding:0,fontSize:12}} onClick={()=>inspect(s)}>{featureFlags.cabinetPosters ? "集内搜索与海报" : "集内搜索"}</button>}
              {/* own 模式：非公开草稿提供编辑入口 */}
              {mode === "own" ? (
                <button
                  type="button"
                  className="lm-btn lm-btn--secondary lm-btn--sm"
                  style={{ position: "absolute", right: 8, bottom: 8 }}
                  onClick={() => {
                    onOpenEditor(s);
                  }}
                >
                  编辑
                </button>
              ) : null}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
