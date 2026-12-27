"use client";

import { navigateFromLayer } from "@/components/ui/useBackLayer";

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
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { saveSnapshot } from "./offline";
import { rememberPhotos } from "./offlineAssets";
import { CollectIntent } from "./SameKit";
import { Treasures, NextBuild } from "./Journal";
import { JournalContext } from "./JournalContext";
import { useJournal } from "./useJournal";
import type { Journal } from "./journalTypes";
import { LibrarySection } from "./Series";
import Button from "@/components/ui/Button";
import AddItemSheet from "@/features/cabinet/AddItemSheet";
import CollectionEditor from "@/features/cabinet/CollectionEditor";
import { CABINET_ADD_EVENT, featureFlags } from "@/lib/config";
import { consumeCabinetAddRequest } from "@/lib/cabinetAddIntent";
import type { CollectionSet, OwnedModel, User, VirtualCollectible } from "@/lib/types";
import { saveCabinetStage } from "@/lib/api";
import { storageSet, storageGet } from "@/lib/utils";
import { featuredIds, featuredKey } from "./featured";
import styles from "./gallery.module.css";
import { CabinetStage } from "./Showcase";
import CabinetHeader10 from "./CabinetHeader10";
import ModelDetailSheet from "./ModelDetailSheet";
import BrowseTools from "./BrowseTools";
import PhysicalSection from "./PhysicalSection";
import {Shelves} from "./Themes";
import useCabinetData from "./useCabinetData";


interface CabinetViewProps {
  pendingIds?: string[];
  references?: (OwnedModel|VirtualCollectible)[];
  publicJournal?: Partial<Journal>;
  leavePreview?: () => void;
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

// 第一次使用才挂载，之后保留表单关闭动画和各分区的搜索、列数。
function useVisited(active: boolean) {
  const visited = useRef(false);
  useEffect(() => { if (active) visited.current = true; }, [active]);
  return active || visited.current;
}

export default function CabinetView({ pendingIds, references, publicJournal, leavePreview, mode, owner, initialStage = [], initialModels, initialVirtual, initialSets, likes, initialPaging }: CabinetViewProps) {
  const journal=useJournal(owner.id,mode==="own",!!leavePreview,publicJournal);
  const [preview,setPreview]=useState(false);
  const backY=useRef(0);
  useLayoutEffect(()=>{
    if(!preview && backY.current){
      window.scrollTo({top:backY.current,behavior:"instant"});
      backY.current=0;
    }
  },[preview]);
  const data = useCabinetData({ tags:journal.state.tags, archives:journal.state.boxes, mode, owner, pendingIds, initialModels, initialVirtual, initialSets, initialPaging });
  const { openAddNew } = data;
  const captureLayout = useRef<(() => void) | null>(null);
  const virtualVisited = useVisited(data.section === "virtual");
  const setsVisited = useVisited(data.section === "sets");
  const addVisited = useVisited(data.addOpen);
  const editorVisited = useVisited(data.editorOpen);
  // 柜主在对应内容内直接操作，不改变展柜的陈列状态。
  const [studio, setStudio] = useState("");
  // 访客筛选只修改分页列表，首屏作品及海报始终使用原来的展台。
  const own = mode === "own";
  const gallery = useRef<HTMLDivElement>(null);
  const depths = useRef(new Map<string, number>());
  const pendingDepth = useRef<number | undefined>(undefined);

  // 未吸顶时共享当前视角，吸顶后分别记住各列表在分区栏下滚过的距离。
  function stickyDepth() {
    const dock = gallery.current?.querySelector<HTMLElement>("[data-cabinet-dock]");
    const panel = gallery.current?.querySelector<HTMLElement>("[data-active-panel]");
    if (!dock || !panel) return -1;
    const style = getComputedStyle(dock);
    const rect = dock.getBoundingClientRect();
    if (rect.top > parseFloat(style.top) + 1) return -1;
    return Math.max(0, rect.bottom + parseFloat(style.marginBottom) - panel.getBoundingClientRect().top);
  }

  function changeSection(next: string) {
    if (next === data.section) return;
    const depth = stickyDepth();
    if (depth >= 0) depths.current.set(data.section, depth);
    else depths.current.delete(data.section);
    pendingDepth.current = depth >= 0 ? depths.current.get(next) : undefined;
    data.setSection(next);
  }

  useLayoutEffect(() => {
    const target = pendingDepth.current;
    pendingDepth.current = undefined;
    if (target === undefined) return;
    const current = stickyDepth();
    if (current >= 0 && Math.abs(target - current) > 1)
      window.scrollBy({ top: target - current, behavior: "instant" });
  }, [data.section]);
  const extra = initialStage.filter(m => !initialModels.some(item => item.id === m.id));
  const exhibits = own ? data.models : [...initialModels, ...extra];
  const preferenceKey = own ? featuredKey(owner.id) : "";
  const [pins, setPins] = useState(() => initialStage.map(m => m.id));
  useEffect(() => {
    // 仅文件副本模拟保存。线上不自动公开此前只存在浏览器里的选择。
    if (own && (location.protocol === "file:" || process.env.NEXT_PUBLIC_LEMO_BACKEND==="mock")) setPins(storageGet<string[]>(preferenceKey, []));
  }, [own, preferenceKey]);
  const ids = featuredIds(own ? pins : initialStage.map(m => m.id), exhibits.filter(m => m.isPublic));

  // 入柜、编辑或移除后同步更新断网首屏，不能持久化临时 blob 地址或待传行。
  useEffect(() => {
    if (!own || !navigator.onLine || pendingIds?.length || !initialModels) return;
    if ([...data.models, ...data.virtual].some(m => m.cover.url?.startsWith("blob:"))) return;
    const timer = window.setTimeout(() => {
      const snapshot = {
        models: data.models, virtual: data.virtual, sets: data.sets,
        stage: pins.flatMap(id => data.models.find(m => m.id === id) ?? []),
      };
      void saveSnapshot(owner.id, snapshot)?.catch(() => {});
      void rememberPhotos(owner.id, snapshot).catch(() => {});
    }, 500);
    return () => clearTimeout(timer);
  }, [own, owner.id, data.models, data.virtual, data.sets, pins, initialModels, pendingIds]);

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
    if (mode !== "own" || preview) return;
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
  }, [mode, openAddNew, preview]);

  async function updateStage(next:string[]) {
    if(!own)throw Error("只读展柜");
    if(process.env.NEXT_PUBLIC_LEMO_BACKEND==="mock"||location.protocol==="file:"){
      if(!storageSet(preferenceKey,next)) throw Error("无法保存");
    } else await saveCabinetStage(owner.id,ids,next);
    setPins(next);
  }
  if(own && preview) return <CabinetView mode="public" owner={owner} likes={likes}
    leavePreview={()=>setPreview(false)} initialStage={ids.flatMap(id=>data.models.find(m=>m.id===id && m.isPublic && !m.reviewKey)??[])}
    initialModels={data.models.filter(m=>m.isPublic && !m.reviewKey).map(({price,note,buildLog,...m})=>m)}
    initialSets={data.sets.filter(s=>s.isPublic && !s.reviewKey)} initialVirtual={data.virtual.filter(m=>m.isPublic && !m.reviewKey)}/>;
  return (
    <JournalContext.Provider value={{...journal,references,data,owner,own,updateStage,stage:ids,pendingIds}}><div ref={gallery} className={styles.gallery}>
      <CabinetHeader10
        key={JSON.stringify([owner.id, exhibits[0]?.id, ids])}
        preview={own?()=>{if(journal.status!=="local"){navigateFromLayer("/u/"+encodeURIComponent(owner.handle)+"/cabinet");return}backY.current=window.scrollY;setPreview(true)}:undefined}
        leavePreview={leavePreview}
        treasures={featureFlags.cabinetTreasures && <Treasures models={[...exhibits,...(references??[]).filter((m):m is OwnedModel=>"status" in m)]}/>}
        toolbar={data.totalBoxes > 0 ? (
          <BrowseTools beforeLayout={() => captureLayout.current?.()} data={data} own={mode === "own"} ownerId={owner.id} source={exhibits.map(m=>({...m,cabinetTags:journal.state.tags[m.id]}))} />
        ) : null}
        ids={ids}
        preferenceKey={preferenceKey}
        owner={owner} models={exhibits}
        totalBoxes={data.totalBoxes} virtualCount={data.virtualTotal} setsCount={data.setsTotal}
        likes={likes} section={data.section}
        onDetail={data.setDetailModel}
        add={mode === "own" ? openAddNew : undefined}
        onStudio={model=>setStudio(model.id)}
        onSection={changeSection}
      />

      {studio && (
        <dialog className={styles.studio} aria-label="海报工坊"
          ref={d=>{if(d && !d.open)d.showModal()}} onClose={()=>setStudio("")}>
          <CabinetStage onClose={()=>setStudio("")} models={[...exhibits].sort((a,b)=>Number(b.id===studio)-Number(a.id===studio))}
            author={owner.name} own={mode==="own"}/>
        </dialog>
      )}

      {/* ---------- 分区面板首次访问后常驻挂载（切走不丢各自滚动位置），显隐由分区开关驱动 ---------- */}
      <div className={styles.panel} data-active-panel={data.section === "physical" ? "" : undefined} style={{ display: data.section === "physical" ? "flow-root" : "none" }}>
        {own && data.filters.statuses.includes("stash") && <NextBuild/>}
        <PhysicalSection
          captureLayout={captureLayout}
          featured={own ? ids : []}
          onAddPhoto={mode === "own" ? model => pendingIds?.includes(model.id) ? data.setDetailModel(model) : data.onEditModel(model) : undefined}
          data={data}
          mode={mode}
          onOpenDetail={data.setDetailModel}
          onOpenAdd={data.openAddNew}
        />
        <LoadMore kind="models" data={data} />
      </div>
      <div className={styles.panel} data-active-panel={data.section === "virtual" ? "" : undefined} style={{ display: data.section === "virtual" ? "flow-root" : "none" }}>
        {virtualVisited && <Shelves virtual library={data.section==="virtual" && (own || leavePreview || publicJournal || process.env.NEXT_PUBLIC_LEMO_BACKEND==="mock") ? <LibrarySection virtual/> : null}/>}
        <LoadMore kind="virtual" data={data} />
      </div>
      <div className={styles.panel} data-active-panel={data.section === "sets" ? "" : undefined} style={{ display: data.section === "sets" ? "flow-root" : "none" }}>
        {setsVisited && <Shelves library={data.section==="sets" && (own || leavePreview || publicJournal || process.env.NEXT_PUBLIC_LEMO_BACKEND==="mock") ? <LibrarySection/> : null}/>}
        <LoadMore kind="sets" data={data} />
      </div>

      {/* ---------- 藏品详情抽屉（点击卡片进入；批次3：own 模式解禁编辑/删除） ---------- */}
      {data.detailModel && <ModelDetailSheet
        model={data.detailModel && mode === "public" ? { ...data.detailModel, price: undefined, note: undefined, buildLog: undefined } : data.detailModel}
        onClose={() => data.setDetailModel(null)}
        canEdit={own && !pendingIds?.includes(data.detailModel.id)}
        featured={ids}
        onFeatured={next => {
          setPins(next);
          data.setDetailModel(null);
          requestAnimationFrame(() => window.scrollTo({ top: 0 }));
        }}
        onKitUpdated={data.onKitUpdated}
        onEdit={mode === "own" ? data.onEditModel : undefined}
        onDelete={(m) => void data.onDeleted(m)}
      />}

      {own && <CollectIntent/>}
      {/* 入柜和补照片共用抽屉，保留当前分区。 */}
      {own && addVisited && (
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
      {own && editorVisited ? (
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
