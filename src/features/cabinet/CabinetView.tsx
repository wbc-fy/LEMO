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
 * - CabinetHeader.tsx    —— 资料头卡（头像/统计/分享；统计行前三项即分区开关）
 * - PhysicalSection.tsx  —— 实体收藏面板（筛选/两布局/网格空态）
 * - VirtualSection.tsx   —— 虚拟收藏面板（预拼装成果独立分区）
 * - SetsSection.tsx      —— 收藏集面板（新建/编辑入口）
 * - ModelDetailSheet.tsx —— 藏品详情抽屉
 * 本文件保留：双模式布局组合 + AddItemSheet/CollectionEditor 挂载 + 快捷 FAB。
 */
import { useEffect, useState } from "react";
import Link from "next/link";
import Button from "@/components/ui/Button";
import { IconForward, IconGlobe, IconGrid, IconPlus } from "@/components/ui/Icons";
import { EmptyState } from "@/components/ui/States";
import WaterfallFeed from "@/components/post/WaterfallFeed";
import AddItemSheet from "@/features/cabinet/AddItemSheet";
import CollectionEditor from "@/features/cabinet/CollectionEditor";
import ModPartCard from "@/features/modparts/ModPartCard";
import { CABINET_ADD_EVENT } from "@/lib/config";
import { consumeCabinetAddRequest } from "@/lib/cabinetAddIntent";
import type { CollectionSet, ModPart, OwnedModel, User, VirtualCollectible } from "@/lib/types";
import { storageGet } from "@/lib/utils";
import { featuredIds } from "./featured";
import styles from "./gallery.module.css";
import { CabinetStage } from "./Showcase";
import CabinetHeader10 from "./CabinetHeader10";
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
  /**
   * 设计作品（只在公开展柜传，指南 10 的「作品 / 实体 / 虚拟 / 收藏集」四分区）。
   * 自己的展柜不传 → 保持三格统计与原分区，零回归。
   */
  works?: ModPart[];
  /** 获赞合计（公开展柜头展示用；由 RSC 从帖子聚合传入） */
  likes?: number;
  /** R-10：公开展柜首屏分页元数据（own 模式不传 → 原行为）。
   *  R-10 后续：`paged` 区分「服务端真分页」与「离线全量回落」——只有真分页才把
   *  搜索/筛选/排序下推服务端；计数一律用返回的 totalItems（不是已加载条数）。 */
  initialPaging?: Partial<Record<"models" | "virtual" | "sets", { page: number; totalItems: number; totalPages: number; perPage: number; paged: boolean }>>;
}

/** 公开展柜分页的“加载更多”：沿用现有 soft 按钮样式，不新增视觉范式。 */
function LoadMore({ kind, data }: { kind: "models" | "virtual" | "sets"; data: ReturnType<typeof useCabinetData> }) {
  const paging = data.paging[kind];
  if (!paging?.paged || paging.page >= paging.totalPages) return null;
  return (
    <div className="lm-row" style={{ justifyContent: "center", marginTop: 12 }}>
      <Button variant="soft" loading={data.loadingMore === kind} onClick={() => void data.loadMore(kind)}>
        加载更多（{paging.page}/{paging.totalPages}）
      </Button>
    </div>
  );
}

export default function CabinetView({ mode, owner, initialModels, initialVirtual, initialSets, works, likes, initialPaging }: CabinetViewProps) {
  const data = useCabinetData({ mode, owner, initialModels, initialVirtual, initialSets, initialPaging });
  const { openAddNew, setSection } = data;
  /* 展示 / 管理（指南 08）：自己的展柜默认「展示」——像公开展柜那样干净陈列；
     点「管理」才出现添加、编辑、筛选、布局与新建收藏集。公开展柜恒为展示态。 */
  const [manage, setManage] = useState(false);
  const [studio, setStudio] = useState("");
  const canManage = mode === "own" && manage;
  // 轮播和卡片共用柜主手动指定的顺序，自动轮播和公开页不标星。
  const preferenceKey = mode === "own" ? "lemo.cabinet.featured.v1." + owner.id : "";
  const [pins, setPins] = useState<string[]>([]);
  useEffect(() => {
    setPins(preferenceKey ? storageGet<string[]>(preferenceKey, []) : []);
  }, [preferenceKey]);
  const ids = preferenceKey ? featuredIds(pins, data.models) : [];

  /* 公开展柜默认落在「设计作品」：访客是来看作品陈列的，不是来看库存表的
     （指南 10「公开展柜负责陈列」）。自己的展柜仍默认实体收藏。 */
  useEffect(() => {
    if (mode === "public" && (works?.length ?? 0) > 0) data.setSection("works");
    // 只在进入时定一次：用户手动切分区后不要抢回
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, works?.length]);

  /* 底部「+」→「添加藏品」落地入口（own 模式）：
     - 跨页进入（/xxx → /cabinet#add）：挂载时读 hash 打开，随即清掉 hash；
     - **已在展柜页**再点「+ → 添加藏品」：同路径 push 只改 hash，App Router 不一定派发
       hashchange（评审实测抽屉打不开），故对同页点击直发 CABINET_ADD_EVENT；
     - 加载期点击时正文尚未挂载、监听器不存在 → 请求先落 window 缓冲，挂载时补消费
       （见 lib/cabinetAddIntent.ts）；
     - 两条通道都走同一个 openAddNew，不分叉。 */
  useEffect(() => {
    if (mode !== "own") return;
    const openRequestedAdd = () => {
      setStudio("");
      setManage(true);
      setSection("physical");
      openAddNew();
    };
    const openFromHash = () => {
      if (window.location.hash !== "#add") return false;
      window.history.replaceState(null, "", `${window.location.pathname}${window.location.search}`);
      consumeCabinetAddRequest();
      openRequestedAdd();
      return true;
    };
    const openFromEvent = () => {
      if (!openFromHash() && consumeCabinetAddRequest()) openRequestedAdd();
    };
    openFromEvent(); // 同时补偿跨页深链与加载期缓冲
    window.addEventListener("hashchange", openFromHash);
    window.addEventListener(CABINET_ADD_EVENT, openFromEvent);
    return () => {
      window.removeEventListener("hashchange", openFromHash);
      window.removeEventListener(CABINET_ADD_EVENT, openFromEvent);
    };
  }, [mode, openAddNew, setSection]);

  return (
    <div className={styles.gallery}>
      <CabinetHeader10
        key={owner.id + (data.models[0]?.id ?? "")}
        ids={ids}
        onPins={setPins}
        preferenceKey={preferenceKey}
        owner={owner} models={data.models} worksCount={works?.length}
        totalBoxes={data.totalBoxes} virtualCount={data.virtualTotal} setsCount={data.setsTotal}
        likes={likes} section={data.section} manage={canManage}
        onDetail={data.setDetailModel}
        add={mode === "own" ? () => { setSection("physical"); setManage(true); openAddNew(); } : undefined}
        onStudio={model=>setStudio(model.id)}
        actions={mode==="own" ? <div className={styles.ownerTools} role="group" aria-label="展柜操作">
              {manage && <Link
                href={owner.handle ? `/u/${encodeURIComponent(owner.handle)}/cabinet` : "#"}
                aria-label="公开版"
                title="查看公开版"
              >
                <IconGlobe size={19} />
              </Link>}
              <button type="button" aria-label="分享" title="分享展柜" onClick={() => void data.onShare()}>
                <IconForward size={20} />
              </button>
              <button
                type="button"
                aria-pressed={manage}
                onClick={() => setManage((value) => !value)}
              >
                {manage ? "完成" : "管理"}
              </button>
            </div> : undefined}
          onSection={(next) => {
            if (next === data.section) return;
            data.setSection(next);
            /* 各分区共用 document 滚动：切走时不回位，短分区会停在半空 */
            requestAnimationFrame(() => window.scrollTo({ top: 0 }));
          }}
        />

      {studio && !canManage && (
        <dialog className={styles.studio} aria-label="海报工坊"
          ref={d=>{if(d && !d.open)d.showModal()}} onClose={()=>setStudio("")}>
          <CabinetStage onClose={()=>setStudio("")} models={[...data.models].sort((a,b)=>Number(b.id===studio)-Number(a.id===studio))}
            author={owner.name} own={mode==="own"}/>
        </dialog>
      )}

      {/* ---------- 分区面板全部常驻挂载（切走不丢各自滚动位置），显隐由分区开关驱动 ---------- */}
      {/* 设计作品（仅公开展柜）：只陈列已上架的公开作品，编辑工具一律不出现（指南 10） */}
      {works ? (
        <div style={{ display: data.section === "works" ? "block" : "none" }}>
          {works.length === 0 ? (
            <EmptyState icon={<IconGrid size={40} strokeWidth={1.5} />} text="TA 还没有公开的设计作品" />
          ) : (
            <WaterfallFeed>
              {works.map((part) => <ModPartCard key={part.id} part={part} />)}
            </WaterfallFeed>
          )}
        </div>
      ) : null}
      <div style={{ display: data.section === "physical" ? "block" : "none" }}>
        <PhysicalSection
          featured={ids}
          onAddPhoto={mode === "own" ? data.onEditModel : undefined}
          filteredModels={canManage ? data.filteredModels : [...data.models].sort((a,b)=>Date.parse(b.addedAt)-Date.parse(a.addedAt))}
          /* 计数用服务端 totalItems（R-10 后续）：传已加载条数会让「筛选后为空」
             与「展柜本来就空」判错，且数字随翻页增长 */
          modelsCount={data.modelsTotal}
          mode={mode}
          statusFilter={canManage ? data.statusFilter : "all"}
          onStatusFilter={data.setStatusFilter}
          query={canManage ? data.query : ""}
          onQuery={data.setQuery}
          sortKey={data.sortKey}
          sortDir={data.sortDir}
          onCycleSort={data.cycleSort}
          layout={data.layout}
          onChangeLayout={data.changeLayout}
          gridClass={data.gridClass}
          onOpenDetail={data.setDetailModel}
          onOpenAdd={data.openAddNew}
          manage={canManage}
        />
        <LoadMore kind="models" data={data} />
      </div>
      <div style={{ display: data.section === "virtual" ? "block" : "none" }}>
        <VirtualSection
          virtual={data.virtual}
          gridClass={data.gridClass}
          layout={data.layout}
          canEdit={canManage}
          onCoverChanged={data.onVirtualUpdated}
        />
        <LoadMore kind="virtual" data={data} />
      </div>
      <div style={{ display: data.section === "sets" ? "block" : "none" }}>
        <SetsSection
          mode={mode}
          sets={data.sets}
          manage={canManage}
          onOpenEditor={(set: CollectionSet | null) => {
            data.setEditingSet(set);
            data.setEditorOpen(true);
          }}
        />
        <LoadMore kind="sets" data={data} />
      </div>

      {/* FAB 只出现在 own × 实体收藏：末尾留出 52px，最后一行不会压在“+”下面 */}
      {canManage && data.section === "physical" ? (
        <div className="lm-fab-spacer" aria-hidden />
      ) : null}

      {/* ---------- 藏品详情抽屉（点击卡片进入；批次3：own 模式解禁编辑/删除） ---------- */}
      <ModelDetailSheet
        model={data.detailModel}
        onClose={() => data.setDetailModel(null)}
        canEdit={canManage}
        onEdit={data.onEditModel}
        onDelete={(m) => void data.onDeleted(m)}
      />

      {/* 补照片复用编辑抽屉，关闭时仍留在原陈列位置。 */}
      {mode === "own" && (canManage || data.editingModel) && (
          <AddItemSheet
            open={data.addOpen}
            onClose={data.closeAdd}
            ownerId={owner.id}
            author={owner.name}
            onAdded={(item) => { data.onAdded(item); if (item.cover.url) setManage(false); }}
            editModel={data.editingModel}
            onUpdated={data.onUpdated}
          />
      )}
      {canManage ? (
        <>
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
