"use client";

/**
 * 数字展柜视图（双核心之二，规范 §05.3 / §07）
 * own 模式（/cabinet）：管理自己的展柜 —— 快速录入、状态筛选、布局切换、新建收藏集
 * public 模式（/u/[handle]）：只读公开浏览 —— 分享入口、封面与基础主题
 * 关键规则：
 * - 实体收藏与虚拟收藏严格分区展示，不合并计算（规划 §04.1）
 * - 布局切换不改变藏品数据（规范 §07.2）
 * - 添加藏品最短任务流：拍照 → 名称 → 状态 → 保存（§07.3）
 *
 * 2026-10 模块化重构拆分导览：
 * - useCabinetData.ts    —— 11 state + 6 effect + 派生 + 操作
 *   （含挂载时 localStorage 合并回落，后端接入后可整体移除）
 * - CabinetHeader.tsx    —— 资料头卡（头像/统计/分享）
 * - PhysicalSection.tsx  —— 实体收藏面板（筛选/三布局/网格空态）
 * - VirtualSection.tsx   —— 虚拟收藏面板（预拼装成果独立分区）
 * - SetsSection.tsx      —— 收藏集面板（新建/编辑入口）
 * - ModelDetailSheet.tsx —— 藏品详情抽屉
 * 本文件保留：双模式布局组合 + AddItemSheet/CollectionEditor 挂载 + 快捷 FAB。
 */
import { IconPlus } from "@/components/ui/Icons";
import Tabs from "@/components/ui/Tabs";
import AddItemSheet from "@/features/cabinet/AddItemSheet";
import CollectionEditor from "@/features/cabinet/CollectionEditor";
import { cabinetSections } from "@/lib/config";
import type { CollectionSet, OwnedModel, User, VirtualCollectible } from "@/lib/types";
import CabinetHeader from "./CabinetHeader";
import ModelDetailSheet from "./ModelDetailSheet";
import PhysicalSection from "./PhysicalSection";
import SetsSection from "./SetsSection";
import useCabinetData from "./useCabinetData";
import VirtualSection from "./VirtualSection";

interface CabinetViewProps {
  mode: "own" | "public";
  owner: User;
  initialModels: OwnedModel[];
  initialVirtual: VirtualCollectible[];
  initialSets: CollectionSet[];
}

export default function CabinetView({ mode, owner, initialModels, initialVirtual, initialSets }: CabinetViewProps) {
  const data = useCabinetData({ mode, owner, initialModels, initialVirtual, initialSets });

  return (
    <div className="lm-col" style={{ gap: 16 }}>
      {/* ---------- 展柜顶部：资料头卡（头像/昵称/统计/分享，规范 §05.3） ---------- */}
      <CabinetHeader
        owner={owner}
        totalBoxes={data.totalBoxes}
        virtualCount={data.virtual.length}
        setsCount={data.sets.length}
        onShare={data.onShare}
      />

      {/* ---------- 分区标签：实体 / 虚拟 / 收藏集 ---------- */}
      {/* M3：分区面板迁入 Tabs（Radix 常驻挂载，滚动位置互不干扰） */}
      <Tabs
        tabs={[...cabinetSections]}
        activeKey={data.section}
        onChange={data.setSection}
        panels={{
          /* ============ 实体收藏 ============ */
          physical: (
            <PhysicalSection
              filteredModels={data.filteredModels}
              modelsCount={data.models.length}
              mode={mode}
              statusFilter={data.statusFilter}
              onStatusFilter={data.setStatusFilter}
              query={data.query}
              onQuery={data.setQuery}
              sortKey={data.sortKey}
              sortDir={data.sortDir}
              onSort={data.changeSort}
              layout={data.layout}
              onChangeLayout={data.changeLayout}
              gridClass={data.gridClass}
              onOpenDetail={data.setDetailModel}
              onOpenAdd={data.openAddNew}
            />
          ),
          /* ============ 虚拟收藏（预拼装成果，独立分区） ============ */
          virtual: (
            <VirtualSection
              virtual={data.virtual}
              gridClass={data.gridClass}
              layout={data.layout}
              canEdit={mode === "own"}
              onCoverChanged={data.onVirtualUpdated}
            />
          ),
          /* ============ 收藏集 ============ */
          sets: (
            <SetsSection
              mode={mode}
              sets={data.sets}
              onOpenEditor={(set: CollectionSet | null) => {
                data.setEditingSet(set);
                data.setEditorOpen(true);
              }}
            />
          ),
        }}
      />

      {/* ---------- 藏品详情抽屉（点击卡片进入；批次3：own 模式解禁编辑/删除） ---------- */}
      <ModelDetailSheet
        model={data.detailModel}
        onClose={() => data.setDetailModel(null)}
        canEdit={mode === "own"}
        onEdit={data.onEditModel}
        onDelete={(m) => void data.onDeleted(m)}
      />

      {/* ---------- 添加/编辑藏品 / 收藏集编辑器（仅 own 模式挂载） ---------- */}
      {mode === "own" ? (
        <>
          <AddItemSheet
            open={data.addOpen}
            onClose={data.closeAdd}
            ownerId={owner.id}
            onAdded={data.onAdded}
            editModel={data.editingModel}
            onUpdated={data.onUpdated}
          />
          <CollectionEditor
            open={data.editorOpen}
            onClose={() => data.setEditorOpen(false)}
            ownerId={owner.id}
            ownerHandle={owner.handle}
            ownModels={data.models}
            catalogModels={data.catalogModels}
            editingSet={data.editingSet}
            onSaved={data.onSetSaved}
          />
          {/* 快捷入库悬浮按钮（最短任务流入口） */}
          {data.section === "physical" ? (
            <button type="button" className="lm-fab" aria-label="添加藏品" onClick={data.openAddNew}>
              <IconPlus size={24} strokeWidth={2.2} />
            </button>
          ) : null}
        </>
      ) : null}
    </div>
  );
}
