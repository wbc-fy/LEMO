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
 * 本文件保留：双模式布局组合 + AddItemSheet/CollectionEditor 挂载。
 */
import { useEffect, useState } from "react";
import { useJournal, JournalContext, Treasures, NextBuild } from "./Journal";
import { LibrarySection } from "./Series";
import Button from "@/components/ui/Button";
import AddItemSheet from "@/features/cabinet/AddItemSheet";
import CollectionEditor from "@/features/cabinet/CollectionEditor";
import { CABINET_ADD_EVENT } from "@/lib/config";
import { consumeCabinetAddRequest } from "@/lib/cabinetAddIntent";
import type { CollectionSet, OwnedModel, User, VirtualCollectible } from "@/lib/types";
import { storageGet } from "@/lib/utils";
import { featuredIds, featuredKey } from "./featured";
import styles from "./gallery.module.css";
import { CabinetStage } from "./Showcase";
import CabinetHeader10 from "./CabinetHeader10";
import ModelDetailSheet from "./ModelDetailSheet";
import BrowseTools from "./BrowseTools";
import PhysicalSection from "./PhysicalSection";
import SetsSection from "./SetsSection";
import useCabinetData from "./useCabinetData";
import VirtualSection from "./VirtualSection";

interface CabinetViewProps {
  initialStage?: OwnedModel[];
  mode: "own" | "public";
  owner: User;
  initialModels: OwnedModel[];
  initialVirtual: VirtualCollectible[];
  initialSets: CollectionSet[];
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

export default function CabinetView({ mode, owner, initialStage = [], initialModels, initialVirtual, initialSets, likes, initialPaging }: CabinetViewProps) {
  const journal=useJournal(owner.id,mode==="own");
  const data = useCabinetData({ archives:journal.state.boxes, mode, owner, initialModels, initialVirtual, initialSets, initialPaging });
  const { openAddNew } = data;
  // 柜主在对应内容内直接操作，不改变展柜的陈列状态。
  const [studio, setStudio] = useState("");
  // 访客筛选只修改分页列表，首屏作品及海报始终使用原来的展台。
  const own = mode === "own";
  const extra = initialStage.filter(m => !initialModels.some(item => item.id === m.id));
  const exhibits = own ? data.models : [...initialModels, ...extra];
  const preferenceKey = own ? featuredKey(owner.id) : "";
  const [pins, setPins] = useState(() => initialStage.map(m => m.id));
  useEffect(() => {
    // 仅文件副本模拟保存。线上不自动公开此前只存在浏览器里的选择。
    if (own && (location.protocol === "file:" || process.env.NEXT_PUBLIC_LEMO_BACKEND==="mock")) setPins(storageGet<string[]>(preferenceKey, []));
  }, [own, preferenceKey]);
  const ids = featuredIds(own ? pins : initialStage.map(m => m.id), exhibits);

  // 个人中心的藏品链接只在本人展柜中解析，直接使用该账号加载完成的数据。
  const {setDetailModel} = data;
  useEffect(()=>{
    if (!own || !window.location.hash.startsWith("#item=")) return;
    const id = window.location.hash.slice(6);
    const selected = initialModels.find(m=>encodeURIComponent(m.id)===id && m.ownerId===owner.id);
    window.history.replaceState(null,"",window.location.pathname+window.location.search);
    if (selected) setDetailModel(selected);
  },[own,owner.id,initialModels,setDetailModel]);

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
  }, [mode, openAddNew]);

  return (
    <JournalContext.Provider value={{...journal,data,owner,own}}><div className={styles.gallery}>
      <CabinetHeader10
        key={JSON.stringify([owner.id, exhibits[0]?.id, ids])}
        treasures={<Treasures models={exhibits}/>}
        toolbar={data.section === "physical" && data.totalBoxes > 0 ? (
          <BrowseTools data={data} own={mode === "own"} ownerId={owner.id} source={exhibits} />
        ) : null}
        ids={ids}
        preferenceKey={preferenceKey}
        owner={owner} models={exhibits}
        totalBoxes={data.totalBoxes} virtualCount={data.virtualTotal} setsCount={data.setsTotal}
        likes={likes} section={data.section}
        onDetail={data.setDetailModel}
        add={mode === "own" ? openAddNew : undefined}
        onStudio={model=>setStudio(model.id)}
        onShare={data.onShare}
        onSection={(next) => {
          if (next === data.section) return;
          data.setSection(next);
          /* 各分区共用 document 滚动：切走时不回位，短分区会停在半空 */
          requestAnimationFrame(() => window.scrollTo({ top: 0 }));
        }}
      />

      {studio && (
        <dialog className={styles.studio} aria-label="海报工坊"
          ref={d=>{if(d && !d.open)d.showModal()}} onClose={()=>setStudio("")}>
          <CabinetStage onClose={()=>setStudio("")} models={[...exhibits].sort((a,b)=>Number(b.id===studio)-Number(a.id===studio))}
            author={owner.name} own={mode==="own"}/>
        </dialog>
      )}

      {/* ---------- 分区面板全部常驻挂载（切走不丢各自滚动位置），显隐由分区开关驱动 ---------- */}
      <div style={{ display: data.section === "physical" ? "block" : "none" }}>
        {own && data.filters.statuses.includes("stash") && <NextBuild/>}
        <PhysicalSection
          featured={own ? ids : []}
          onAddPhoto={mode === "own" ? data.onEditModel : undefined}
          data={data}
          mode={mode}
          onOpenDetail={data.setDetailModel}
          onOpenAdd={data.openAddNew}
        />
        <LoadMore kind="models" data={data} />
      </div>
      <div style={{ display: data.section === "virtual" ? "block" : "none" }}>
        {own && data.section==="virtual" && <LibrarySection virtual/>}
        <VirtualSection
          virtual={data.virtual}
          gridClass={data.gridClass}
          layout={data.layout}
          canEdit={own}
          onCoverChanged={data.onVirtualUpdated}
        />
        <LoadMore kind="virtual" data={data} />
      </div>
      <div style={{ display: data.section === "sets" ? "block" : "none" }}>
        {own && data.section==="sets" && <LibrarySection/>}
        <SetsSection
          mode={mode}
          sets={data.sets}
          onOpenEditor={(set: CollectionSet | null) => {
            data.setEditingSet(set);
            data.setEditorOpen(true);
          }}
        />
        <LoadMore kind="sets" data={data} />
      </div>

      {/* ---------- 藏品详情抽屉（点击卡片进入；批次3：own 模式解禁编辑/删除） ---------- */}
      <ModelDetailSheet
        key={data.detailModel ? "open" : "closed"}
        items={data.section === "physical" && data.filteredModels.some(item => item.id === data.detailModel?.id)
          ? data.filteredModels : exhibits}
        onSelect={data.setDetailModel}
        model={data.detailModel && mode === "public" ? { ...data.detailModel, price: undefined, note: undefined, buildLog: undefined } : data.detailModel}
        onClose={() => data.setDetailModel(null)}
        canEdit={own}
        featured={ids}
        onFeatured={next => {
          setPins(next);
          data.setDetailModel(null);
          requestAnimationFrame(() => window.scrollTo({ top: 0 }));
        }}
        onKitUpdated={data.onKitUpdated}
        onEdit={mode === "own" ? data.onEditModel : undefined}
        onDelete={(m) => void data.onDeleted(m)}
      />

      {/* 入柜和补照片共用抽屉，保留当前分区。 */}
      {mode === "own" && (
          <AddItemSheet
            open={data.addOpen}
            onClose={data.closeAdd}
            ownerId={owner.id}
            author={owner.name}
            onAdded={data.onAdded}
            protectedBoxes={data.editingModel?journal.state.boxes[data.editingModel.id]?.length:0}
            editModel={data.editingModel}
            onUpdated={data.onUpdated}
          />
      )}
      {own ? (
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
      ) : null}
    </div></JournalContext.Provider>
  );
}
