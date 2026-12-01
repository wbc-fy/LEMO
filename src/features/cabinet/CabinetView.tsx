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
 * - CabinetHeader.tsx    —— 资料头卡（横幅/头像/统计/分享）
 * - PhysicalSection.tsx  —— 实体收藏面板（筛选/两布局/网格空态）
 * - VirtualSection.tsx   —— 虚拟收藏面板（预拼装成果独立分区）
 * - SetsSection.tsx      —— 收藏集面板（新建/编辑入口）
 * - ModelDetailSheet.tsx —— 藏品详情抽屉
 * 本文件保留：双模式布局组合 + AddItemSheet/CollectionEditor 挂载 + 快捷 FAB。
 */
import { useEffect, useState } from "react";
import Link from "next/link";
import { IconShare, IconSliders, IconUser } from "@/components/ui/Icons";
import TopBar from "@/components/ui/TopBar";
import Tabs from "@/components/ui/Tabs";
import AddItemSheet from "@/features/cabinet/AddItemSheet";
import CollectionEditor from "@/features/cabinet/CollectionEditor";
import { CABINET_ADD_EVENT, cabinetSections, featureFlags } from "@/lib/config";
import { consumeCabinetAddRequest } from "@/lib/cabinetAddIntent";
import type { ModPartPage } from "@/lib/api/modparts";
import { modPartCover } from "@/features/modparts/ModPartCard";
import ProfileWorks from "@/features/profile/ProfileWorks";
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
  works: ModPartPage | null;
  totalLikes?: number;
  publicExhibitIds?: string[];
}

export default function CabinetView({ mode, owner, initialModels, initialVirtual, initialSets, works, totalLikes, publicExhibitIds }: CabinetViewProps) {
  const own = mode === "own";
  const showWorks = Boolean(featureFlags.modPartsIndex && (own || works?.totalItems));
  const workTab = { key: "works", label: "设计作品" };
  const tabs = !showWorks ? [...cabinetSections] : own ? [...cabinetSections, workTab] : [workTab, ...cabinetSections];
  const data = useCabinetData({ mode, owner, initialModels, initialVirtual, initialSets, showWorks });
  const { openAddNew } = data;
  const [manage, setManage] = useState(false);
  const manageTools = own && manage;
  const photoWork = works?.parts.find((part) => part.effectPhotos[0]?.url);
  const banner = (photoWork ? modPartCover(photoWork) : undefined) ??
    data.models.find((model) => model.cover.url)?.cover ??
    data.virtual.find((item) => item.cover.url)?.cover;

  /* 底部「+」→「添加藏品」落地入口（own 模式）：
     - 跨页进入（/xxx → /cabinet#add）：挂载时读 hash 打开，随即清掉 hash；
     - **已在展柜页**再点「+ → 添加藏品」：同路径 push 只改 hash，App Router 不一定派发
       hashchange（评审实测抽屉打不开），故对同页点击直发 CABINET_ADD_EVENT；
     - 加载期点击时正文尚未挂载、监听器不存在 → 请求先落 window 缓冲，挂载时补消费
       （见 lib/cabinetAddIntent.ts）；
     - 两条通道都走同一个 openAddNew，不分叉。 */
  useEffect(() => {
    if (mode !== "own") return;
    const openFromHash = () => {
      if (window.location.hash !== "#add") return;
      window.history.replaceState(null, "", `${window.location.pathname}${window.location.search}`);
      openAddNew();
    };
    const openFromEvent = () => {
      consumeCabinetAddRequest(); // 本次已响应，清缓冲避免重挂载再补弹
      openAddNew();
    };
    openFromHash(); // 挂载即判（跨页落地）
    if (consumeCabinetAddRequest()) openAddNew(); // 加载期点击的补偿
    window.addEventListener("hashchange", openFromHash);
    window.addEventListener(CABINET_ADD_EVENT, openFromEvent);
    return () => {
      window.removeEventListener("hashchange", openFromHash);
      window.removeEventListener(CABINET_ADD_EVENT, openFromEvent);
    };
  }, [mode, openAddNew]);

  return (
    <>
    <TopBar title={own ? "我的展柜" : `${owner.name}的展柜`} showBack={!own} centerTitle={!own} backHref={`/u/${encodeURIComponent(owner.handle)}`}>
      <button type="button" className="lm-icon-btn" onClick={() => void data.onShare()} aria-label="分享展柜">
        <IconShare size={21} />
      </button>
      {own ? (
        <>
          <button type="button" className="lm-icon-btn" onClick={() => setManage(!manage)} aria-pressed={manage} aria-label="管理展柜">
            <IconSliders size={21} />
          </button>
          <Link href="/me" className="lm-icon-btn lm-topbar__mobile-action" aria-label="我的"><IconUser size={21} /></Link>
        </>
      ) : null}
    </TopBar>
    <div className="lm-page lm-v3-cabinet-page lm-col lm-v3-cabinet">
      <CabinetHeader
        owner={owner}
        mode={mode}
        banner={banner}
        totalBoxes={data.totalBoxes}
        virtualCount={data.virtual.length}
        setsCount={data.sets.length}
        worksCount={works?.totalItems}
        totalLikes={totalLikes}
      />
      <Tabs
        tabs={tabs}
        activeKey={data.section}
        className="lm-v3-profile-tabs"
        onChange={(next) => {
          if (next === data.section) return;
          data.setSection(next);
          /* 三个分区共用 document 滚动：切走时不回位，短分区会停在半空 */
          requestAnimationFrame(() => window.scrollTo({ top: 0 }));
        }}
        panels={{
          physical: (
            <PhysicalSection
              filteredModels={data.filteredModels}
              models={data.models}
              mode={mode}
              manage={manageTools}
              onToggleManage={() => setManage(!manage)}
              publicExhibitIds={publicExhibitIds}
              ownerHandle={owner.handle}
              statusFilter={data.statusFilter}
              onStatusFilter={data.setStatusFilter}
              query={data.query}
              onQuery={data.setQuery}
              sortKey={data.sortKey}
              sortDir={data.sortDir}
              onCycleSort={data.cycleSort}
              layout={data.layout}
              onChangeLayout={data.changeLayout}
              gridClass={data.gridClass}
              onOpenDetail={data.setDetailModel}
              onOpenAdd={data.openAddNew}
            />
          ),
          virtual: (
            <VirtualSection
              virtual={data.virtual}
              gridClass={data.gridClass}
              layout={data.layout}
              isOwner={own}
              canEdit={manageTools}
              onCoverChanged={data.onVirtualUpdated}
            />
          ),
          sets: (
            <SetsSection
              mode={mode}
              manage={manageTools}
              sets={data.sets}
              onOpenEditor={(set: CollectionSet | null) => {
                data.setEditingSet(set);
                data.setEditorOpen(true);
              }}
            />
          ),
          ...(showWorks ? { works: <ProfileWorks authorId={owner.id} firstPage={works} canManage={manageTools} /> } : {}),
        }}
      />

      {/* ---------- 藏品详情抽屉（点击卡片进入；批次3：own 模式解禁编辑/删除） ---------- */}
      <ModelDetailSheet
        model={data.detailModel}
        onClose={() => data.setDetailModel(null)}
        canEdit={manageTools}
        canShare={own}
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
        </>
      ) : null}
    </div>
    </>
  );
}
