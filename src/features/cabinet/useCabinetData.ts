"use client";

/**
 * ============================================================
 * 展柜数据与交互状态 hook
 * ============================================================
 * 为什么存在：CabinetView 原把 11 个 state + 6 个 effect + 派生 + 操作
 *   全堆在主文件（354 行），拆分后主文件只剩布局组合。
 * 职责：双模式数据态（实体/虚拟/收藏集）、布局偏好持久化、挂载时
 *   本地存储合并（本地优先回落）、状态筛选与派生、分享入口、
 *   抽屉开关态（添加/编辑/详情）与型号库拉取。
 * 不管什么：JSX 渲染——Header/三 Section/详情 Sheet 各自收 props。
 *
 * 后端接入提示：挂载时 localStorage 合并逻辑（mergeLocal effect）是
 *   演示期回落——服务端无法读 localStorage，上次会话新增的藏品/虚拟
 *   收藏/收藏集需在客户端合并进列表。接入真后端后此 effect 可整体
 *   移除，删除面收在本 hook 一处。
 * 2026-10 模块化重构自 CabinetView.tsx 迁出，语句逐字迁移。
 *
 * R-10 后续（公开展柜分页语义）——本文件三条硬纪律：
 *   1. **搜索/筛选/排序下推服务端**：真分页（paged=true）时条件变化不本地过滤，
 *      而是把 page 重置为 1、清空列表、带同一组条件重新请求首屏；否则用户搜索
 *      「第 3 页的藏品」永远搜不到（filteredModels 只覆盖已加载页）。
 *   2. **「加载更多」沿用同一组条件**：续页请求必须带当前搜索/筛选/排序，
 *      否则第 2 页会把无关条目续到已过滤列表里。
 *   3. **计数用服务端 totalItems**：items.length 只是"已加载条数"，既会让
 *      「筛选后为空」与「展柜本来就空」判定错位，也会随翻页增长。
 *   离线/本地演示（paged=false，含 own 模式）保持原全量本地筛选语义，mock 体验不变。
 */
import { sharedAccount } from "@/lib/api/core/site-routing";
import { confirmAction } from "@/components/ui/ActionDialog";
import { cabinetKitImage } from "@/features/kits/KitCovers";
import { kitsByIds } from "@/lib/api/kits/search";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useToast } from "@/components/ui/Toast";
import {
  deleteOwnedModel,
  getBuildModels,
  getCollectionSetsPage,
  getOwnedModelsPage,
  getVirtualCollectiblesPage,
} from "@/lib/api";
import { emptyFilters, matches, type Filters } from "./browse";
import { pendingRows, syncEvent } from "./offline";
import { apiConfig, cabinetSections, cabinetSorts, storageKeys } from "@/lib/config";
import { normalizeCabinetStatus } from "@/lib/schemas";
import type {
  BuildModelSummary,
  CabinetLayout,
  CabinetSortDir,
  CabinetSortKey,
  CollectionSet,
  OwnedModel,
  User,
  VirtualCollectible,
} from "@/lib/types";
import useDebouncedValue from "@/lib/useDebouncedValue";
import { cn, storageGet, storageSet } from "@/lib/utils";

/** 展柜三类数据的分页状态。paged=false = 全量本地结果（own 模式/离线演示），
 *  不参与「加载更多」与服务端条件重跑（R-10 后续）。 */
type PagingState = { page: number; totalItems: number; totalPages: number; perPage: number; paged: boolean };

type CabinetKind = "models" | "virtual" | "sets";

interface UseCabinetDataOptions {
  pendingIds?: string[];
  tags?: Record<string,string[]>;
  archives?: Record<string, {status:OwnedModel["status"]}[]>;
  mode: "own" | "public";
  owner: User;
  initialModels: OwnedModel[];
  initialVirtual: VirtualCollectible[];
  initialSets: CollectionSet[];
  /**
   * R-10：公开展柜首屏分页元数据（own 模式不传 → 原行为）。
   * R-10 后续：`paged` 区分「真分页」与「离线全量回落」——只有真分页才把
   * 搜索/筛选/排序下推服务端并续页；离线/本地演示仍走全量本地筛选。
   */
  initialPaging?: Partial<Record<CabinetKind, PagingState>>;
}

export interface CabinetDataApi {
  /* ---- 分区/筛选/搜索/排序/布局 ---- */
  section: string;
  setSection: (key: string) => void;
  filters: Filters;
  setFilters: (filters: Filters) => void;
  /** 搜索词（名称/厂商/备注/制作日志/状态标签 关键词过滤） */
  query: string;
  setQuery: (q: string) => void;
  sortKey: CabinetSortKey;
  sortDir: CabinetSortDir;
  changeSort: (key: CabinetSortKey, dir: CabinetSortDir) => void;
  layout: CabinetLayout;
  changeLayout: (key: string) => void;
  gridClass: string;
  /* ---- 数据与派生 ---- */
  models: OwnedModel[];
  virtual: VirtualCollectible[];
  sets: CollectionSet[];
  filteredModels: OwnedModel[];
  pinned: ReadonlySet<string>;
  togglePin: (model: OwnedModel) => void;
  /** 实体藏品计数：真分页 = 服务端 totalItems（不是已加载条数） */
  modelsTotal: number;
  /** 虚拟收藏计数：真分页 = 服务端 totalItems */
  virtualTotal: number;
  /** 收藏集计数：真分页 = 服务端 totalItems */
  setsTotal: number;
  /** 实体藏品总数（own 模式按盒数累计；真分页拿不到盒数总和 → 用行数 totalItems） */
  totalBoxes: number;
  catalogModels: BuildModelSummary[];
  /** 条件变化后的首屏重跑中（列表已清空，等待第 1 页返回） */
  refreshing: boolean;
  queryFailed: boolean;
  retryQuery: () => void;
  queryPending: boolean;
  /* ---- 抽屉开关态（添加/编辑/详情） ---- */
  addOpen: boolean;
  setAddOpen: (open: boolean) => void;
  editorOpen: boolean;
  setEditorOpen: (open: boolean) => void;
  editingSet: CollectionSet | null;
  setEditingSet: (set: CollectionSet | null) => void;
  detailModel: OwnedModel | null;
  setDetailModel: (model: OwnedModel | null) => void;
  /** 批次3：正在编辑的藏品（非空 = AddItemSheet 处于编辑态） */
  editingModel: OwnedModel | null;
  /* ---- 操作 ---- */
  onAdded: (item: OwnedModel) => void;
  /** 批次3：编辑保存后按 id 替换列表项，并关闭编辑/详情抽屉 */
  onKitUpdated: (item: OwnedModel) => void;
  onUpdated: (item: OwnedModel) => void;
  /** 批次5⑤（批次13④ 多图升级）：虚拟收藏「管理图片」保存后按 id 原地替换
   *  （saveVirtualPhotos 返回带 photos/cover.url 的副本） */
  onVirtualUpdated: (item: VirtualCollectible) => void;
  /** 批次3：删除藏品（调 api 落墓碑/删远程行 + 移除列表项 + toast）；确认弹窗由 UI 侧承接 */
  onDeleted: (model: OwnedModel) => Promise<void>;
  /** 批次3：从详情进入编辑（置顶 editModel + 开添加抽屉 + 关详情） */
  onEditModel: (model: OwnedModel) => void;
  /** 批次3：新建入口（清编辑态再开抽屉，避免复用上次编辑预填） */
  openAddNew: () => void;
  /** 批次3：关闭添加/编辑抽屉（同时清编辑态） */
  closeAdd: () => void;
  onSetSaved: (set: CollectionSet) => void;
  /** R-10：公开展柜分页状态与加载更多 */
  paging: Partial<Record<CabinetKind, PagingState>>;
  loadingMore: CabinetKind | null;
  loadMore: (kind: CabinetKind) => Promise<void>;
}

export default function useCabinetData({
  tags, archives, pendingIds,
  mode,
  owner,
  initialModels,
  initialVirtual,
  initialSets,
  initialPaging,
}: UseCabinetDataOptions): CabinetDataApi {
  const [section, setSection] = useState<string>(cabinetSections[0].key);
  const [filters, setFilters] = useState(emptyFilters);
  const [query, setQuery] = useState("");
  const [sortKey, setSortKey] = useState<CabinetSortKey>("addedAt");
  const [sortDir, setSortDir] = useState<CabinetSortDir>("desc");
  const [layout, setLayout] = useState<CabinetLayout>("gallery");
  const [records, setModels] = useState<OwnedModel[]>(initialModels ?? []);
  // 服务端仅保存模型关联。刷新后按当前页批量补图，用户上传的照片始终优先。
  const [kitImages, setKitImages] = useState(new Map<string, string>());
  const missing = JSON.stringify([...new Set(records.flatMap(m =>
    m.kitId && !m.cover.url && !m.photos?.length && !kitImages.has(m.kitId) ? [m.kitId] : []))]);
  useEffect(() => {
    if (missing === "[]") return;
    let active = true;
    void kitsByIds(JSON.parse(missing)).then(async kits => {
      const rows = await Promise.all(kits.map(async kit => [kit.id, await cabinetKitImage(kit)] as const));
      if (!active) return;
      setKitImages(previous => {
        const next = new Map(previous);
        for (const [id, url] of rows) if (url) next.set(id, url);
        return next;
      });
    }).catch(() => { /* 模型库暂不可用时仍显示藏品信息 */ });
    return () => { active = false; };
  }, [missing]);
  const models = useMemo(() => records.map(m => {
    const url = m.kitId && !m.cover.url && !m.photos?.length && kitImages.get(m.kitId);
    return url ? { ...m, cover: { ...m.cover, url } } : m;
  }), [records, kitImages]);
  const [virtual, setVirtual] = useState<VirtualCollectible[]>(initialVirtual ?? []);
  const [setRows, setSets] = useState<CollectionSet[]>(initialSets ?? []);
  // 旧离线快照可能保留国内 handle。只接受已转换成本人站点 ID 的记录，不能凭 handle 认领。
  const sets = useMemo(() => {
    if (!sharedAccount || mode !== "own") return setRows;
    return setRows.filter(set => set.ownerId === owner.id).map(set =>
      set.ownerHandle === owner.handle ? set : { ...set, ownerHandle: owner.handle }
    );
  }, [setRows, mode, owner.id, owner.handle]);
  const [paging, setPaging] = useState<Partial<Record<CabinetKind, PagingState>>>(initialPaging ?? {});
  const [loadingMore, setLoadingMore] = useState<CabinetKind | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingSet, setEditingSet] = useState<CollectionSet | null>(null);
  const [detailModel, setDetailModel] = useState<OwnedModel | null>(null);
  /** 批次3：正在编辑的藏品（非空 → AddItemSheet 编辑态，预填其字段） */
  const [editingModel, setEditingModel] = useState<OwnedModel | null>(null);
  /** 型号库（收藏集心愿单可从中挑选期望拥有的模型） */
  const [catalogModels, setCatalogModels] = useState<BuildModelSummary[]>([]);
  const toast = useToast();

  /** 首屏是否来自服务端真分页（own 模式不传 initialPaging → false，保持全量本地语义） */
  const pagedMode = Boolean(initialPaging?.models?.paged);
  /** 实体区每页条数：续页/重跑沿用首屏口径（RSC 传下来的 perPage） */
  const modelsPerPage = initialPaging?.models?.perPage || 24;

  /* 首次编辑收藏集时再取心愿单型号库，避免与展柜首屏图片争抢带宽。 */
  useEffect(() => {
    if (mode !== "own" || !editorOpen || catalogModels.length) return;
    let cancelled = false;
    getBuildModels()
      .then((list) => {
        if (!cancelled) setCatalogModels(list ?? []);
      })
      .catch(() => {
        /* 型号库加载失败不阻塞展柜：心愿单仍支持手动录入 */
      });
    return () => {
      cancelled = true;
    };
  }, [mode, editorOpen, catalogModels.length]);

  /* 布局偏好：读取/持久化（切换布局不改变数据）；历史值 "grid" 不在候选内，自动回落默认精选 */
  useEffect(() => {
    const saved = storageGet<string | null>(storageKeys.cabinetLayout, null);
    if (saved === "gallery" || saved === "compact" || saved === "single") setLayout(saved);
  }, []);
  const changeLayout = (key: string) => {
    const next = key as CabinetLayout;
    setLayout(next);
    storageSet(storageKeys.cabinetLayout, next);
  };

  const sortStorage = mode === "own" ? storageKeys.cabinetSort : storageKeys.cabinetSort + ".public";
  useEffect(() => {
    const saved = storageGet<{key: string; dir: string} | null>(sortStorage, null);
    const option = cabinetSorts.find(item => item.key === saved?.key && item.dir === saved.dir &&
      (mode === "own" || item.key !== "price")) ?? cabinetSorts[0];
    setSortKey(option.key);
    setSortDir(option.dir);
  }, [mode, sortStorage]);
  const changeSort = (key: CabinetSortKey, dir: CabinetSortDir) => {
    if (mode !== "own" && key === "price") return;
    setSortKey(key);
    setSortDir(dir);
    storageSet(sortStorage, { key, dir });
  };

  /* 外部数据变化时同步（如路由返回后服务端重新取数） */
  useEffect(() => setModels(initialModels ?? []), [initialModels]);
  useEffect(() => setVirtual(initialVirtual ?? []), [initialVirtual]);
  useEffect(() => setSets(initialSets ?? []), [initialSets]);

  // 补传回执只替换对应条目，避免整份旧快照冲掉同批已经在线保存的其他藏品。
  useEffect(() => {
    if (mode !== "own") return;
    const sync = (event: Event) => {
      const { saved } = (event as CustomEvent<{ saved?: OwnedModel }>).detail;
      if (saved?.ownerId === owner.id) setModels(list => [saved, ...list.filter(m => m.id !== saved.id)]);
    };
    window.addEventListener(syncEvent, sync);
    return () => window.removeEventListener(syncEvent, sync);
  }, [mode, owner.id]);

  // 真实账号由 Loader 合并服务器数据、快照与待上传队列，不能再混入已从云端删除的旧副本。
  useEffect(() => {
    if (mode !== "own" || apiConfig.backend !== "mock") return;
    /* localStorage 直读不经 zod 边界：旧状态值（building/sealed）在此归一为新四值 */
    const localModels = storageGet<OwnedModel[]>(storageKeys.addedModels, [])
      .filter((m) => m?.ownerId === owner.id)
      .map((m) => ({ ...m, status: normalizeCabinetStatus(m.status) }));
    if (localModels.length > 0) {
      setModels((prev) => [...localModels.filter((m) => !prev.some((p) => p.id === m.id)), ...prev]);
    }
    const localVirtual = storageGet<VirtualCollectible[]>(storageKeys.virtualCollectibles, []).filter(
      (v) => v?.ownerId === owner.id
    );
    if (localVirtual.length > 0) {
      setVirtual((prev) => [...localVirtual.filter((v) => !prev.some((p) => p.id === v.id)), ...prev]);
    }
    const localSets = storageGet<CollectionSet[]>(storageKeys.userSets, []).filter(
      (s) => s?.ownerId === owner.id && s.ownerHandle === owner.handle
    );
    if (localSets.length > 0) {
      setSets((prev) => [...localSets.filter((s) => !prev.some((p) => p.id === s.id)), ...prev]);
    }
    // 仅挂载时执行一次
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* ---------- R-10 后续：公开展柜的搜索/筛选/排序下推服务端 ---------- */

  /* 搜索词防抖 250ms：击键收敛后才把条件下发给服务端（沿用项目内联防抖同构写法） */
  const debouncedQuery = useDebouncedValue(query, 250);

  /** 当前查询条件指纹：与「已应用条件」比对，只有真正变化才回服务端重跑首页 */
  const conditionsKey = pagedMode
    ? JSON.stringify([owner.id, filters, debouncedQuery.trim(), sortKey, sortDir])
    : "";
  const appliedKey = useRef(conditionsKey);
  const [queryFailed, setQueryFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const retryQuery = () => {
    appliedKey.current = "";
    setAttempt(n => n + 1);
  };
  /** 请求代次：迟到的旧条件响应不得覆盖新条件的结果（同 SearchView 异步生命周期纪律） */
  const requestSeq = useRef(0);

  useEffect(() => {
    if (!pagedMode) return; // 全量本地路径：客户端管线直接过滤，无需回服务端
    if (appliedKey.current === conditionsKey) return; // 条件未变（含首屏）：吃 RSC 数据，不白打一轮
    appliedKey.current = conditionsKey;
    const seq = ++requestSeq.current;
    setQueryFailed(false);
    setRefreshing(true);
    /* 条件一变，旧的已加载页就不属于当前查询：清空列表 + 分页重置到第 1 页。
       不清会留下「新条件 + 旧页条目」混排，且分页页码会从旧位置续错。 */
    setModels([]);
    setPaging((p) => ({
      ...p,
      models: { page: 1, totalItems: 0, totalPages: 1, perPage: p.models?.perPage || modelsPerPage, paged: true },
    }));
    void getOwnedModelsPage(owner.id, 1, modelsPerPage, {
      ...filters,
      q: debouncedQuery,
      sortKey,
      sortDir,
    }, mode === "public")
      .then((res) => {
        if (seq !== requestSeq.current) return; // 旧条件的迟到响应：丢弃
        setModels(res.items);
        setPaging((p) => ({
          ...p,
          models: { page: res.page, totalItems: res.totalItems, totalPages: res.totalPages, perPage: res.perPage, paged: res.paged },
        }));
      })
      .catch(() => {
        if (seq !== requestSeq.current) return;
        setQueryFailed(true);
      })
      .finally(() => {
        if (seq === requestSeq.current) setRefreshing(false);
      });
    // 条件任一项变化都重跑（conditionsKey 已编码四项）；owner 切换同样重跑
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pagedMode, conditionsKey, owner.id, attempt, mode]);

  /* 实体藏品派生：真分页时服务端已按同一组条件过滤/排序 → 直接用 models 渲染；
     全量本地（own 模式 / 离线演示回落）走原三级管线：状态筛选 → 关键词 → 排序 */
  const sortedModels = useMemo(() => {
    if (pagedMode) return models;

    let list = models.filter(model => {
      const tagged={...model,cabinetTags:tags?.[model.id]};
      if(matches(tagged, filters, query, mode === "own"))return true;
      return mode==="own" && filters.statuses.length>0 && archives?.[model.id]?.some(box=>matches({...tagged,status:box.status},filters,query,true));
    });
    if (sortKey === "name") return list.sort((a, b) => a.modelName.localeCompare(b.modelName, "zh-CN", { numeric: true }));

    /* 排序：始终产出新数组，不改 models 原序（布局/排序切换不改变数据） */
    const dir = sortDir === "asc" ? 1 : -1;
    if (sortKey === "price") {
      // 未填价格的藏品恒排末尾（升/降序一致，避免 0 值假象）
      list = [...list].sort((a, b) => {
        if (a.price == null && b.price == null) return 0;
        if (a.price == null) return 1;
        if (b.price == null) return -1;
        return ((a.price as number) - (b.price as number)) * dir;
      });
    } else {
      // 录入时间：时间戳比较（mock 带 +08:00、新增为 Z 后缀，字符串直比会错）
      const ts = (v: string) => {
        const t = new Date(v).getTime();
        return Number.isNaN(t) ? 0 : t;
      };
      list = [...list].sort((a, b) => (ts(a.addedAt) - ts(b.addedAt)) * dir);
    }
    return list;
  }, [pagedMode, models, mode, filters, query, sortKey, sortDir,archives,tags]);

  // 列表置顶与镇柜轮播各自独立。先筛选排序，再把命中的置顶项按最近操作顺序放到前面。
  const pinKey = mode === "own" ? "lemo.cabinet.listPins.v1." + owner.id : "";
  const [pinIds, setPinIds] = useState<string[]>([]);
  useEffect(() => {
    const saved = pinKey ? storageGet<unknown>(pinKey, []) : [];
    setPinIds(Array.isArray(saved) ? saved.filter(id => typeof id === "string") : []);
  }, [pinKey]);
  const pinned = useMemo(() => new Set(pinKey ? pinIds : []), [pinKey, pinIds]);
  const filteredModels = useMemo(() => {
    if (!pinned.size) return sortedModels;
    const byId = new Map(sortedModels.map(model => [model.id, model]));
    const first = Array.from(pinned, id => byId.get(id)).filter(model => model !== undefined);
    return [...first, ...sortedModels.filter(model => !pinned.has(model.id))];
  }, [pinned, sortedModels]);

  const togglePin = (model: OwnedModel) => {
    if (!pinKey || model.ownerId !== owner.id) return;
    const unpin = pinned.has(model.id);
    const next = unpin ? pinIds.filter(id => id !== model.id) : [model.id, ...pinIds];
    setPinIds(next);
    toast.show(storageSet(pinKey, next)
      ? unpin ? "已取消置顶" : "已置顶到本机展柜"
      : "本机存储不可用，仅本次生效");
  };

  /* 计数语义（R-10 后续）：真分页用服务端 totalItems——items.length 只是"已加载条数"，
     既会把「筛选后为空」误判成「展柜本来就空」，也会随翻页一路增长。 */
  const modelsTotal = paging.models?.totalItems ?? models.length;
  const virtualTotal = paging.virtual?.totalItems ?? virtual.length;
  const setsTotal = paging.sets?.totalItems ?? sets.length;

  /* 藏品总数（同型号多盒按盒数累计，仅实体区展示）：
     own 模式按盒数累计；真分页拿不到盒数总和（服务端只给行数）→ 用 totalItems 诚实呈现 */
  const totalBoxes = useMemo(
    () => (pagedMode ? (initialPaging?.models?.totalItems ?? modelsTotal) : models.reduce((sum, m) => sum + (m.boxes || 1), 0)),
    [pagedMode, initialPaging, modelsTotal, models]
  );

  const onAdded = useCallback((item: OwnedModel) => {
    setModels((list) => [item, ...list.filter(m => m.id !== item.id)]);
    setDetailModel(null);
  }, []);

  /* 批次5⑤：虚拟收藏换封面——按 id 原地替换（保留列表位置，cover.url 即时生效） */
  const onVirtualUpdated = useCallback((item: VirtualCollectible) => {
    setVirtual((list) => list.map((v) => (v.id === item.id ? item : v)));
  }, []);

  /* 批次3：编辑保存——按 id 原地替换（保留列表位置），关编辑/详情抽屉 */
  const onUpdated = useCallback((item: OwnedModel) => {
    setModels((list) => list.map((m) => (m.id === item.id ? item : m)));
    setEditingModel(null);
    setAddOpen(false);
    setDetailModel(null);
  }, []);

  // 详情和快捷菜单共用写入保护。待上传项尚无可靠的云端版本，删除空行也不会取消原队列。
  const canChange = useCallback(async (model: OwnedModel, action: "编辑" | "删除") => {
    if (mode !== "own" || model.ownerId !== owner.id) return false;
    if (!pendingIds?.includes(model.id)) {
      if (model.baseUpdated || apiConfig.backend === "mock") return true;
      // 刚入队时列表可能先于队列角标刷新。仅对没有云端版本的条目再核对一次。
      try {
        if (!(await pendingRows(owner.id)).some(job => job.item.id === model.id)) return true;
      } catch {
        toast.show("暂时无法核对待上传队列，请刷新后重试", "error");
        return false;
      }
    }
    toast.show("藏品还在待上传队列中，请同步后再" + action, "info");
    return false;
  }, [mode, owner.id, pendingIds, toast]);

  /* 批次3：删除——调 api（本地落墓碑 + 删远程行），成功后移除列表项 + toast */
  const onDeleted = useCallback(
    async (model: OwnedModel) => {
      if (!pinKey || !await canChange(model, "删除")) return;
      if (!await confirmAction("删除藏品", `删除「${model.modelName}」？此操作不可撤销。`)) return;
      try {
        await deleteOwnedModel(model.id, owner.id);
        setModels((list) => list.filter((m) => m.id !== model.id));
        setDetailModel(current => current?.id === model.id ? null : current);
        setPinIds(ids => ids.filter(id => id !== model.id));
        const saved = storageGet<unknown>(pinKey, []);
        if (Array.isArray(saved) && saved.includes(model.id)) {
          storageSet(pinKey, saved.filter(id => id !== model.id));
        }
        toast.show("藏品已删除", "success");
      } catch (err) {
        toast.show(err instanceof Error ? err.message : "删除失败，请重试", "error");
      }
    },
    [toast, pinKey, owner.id, canChange]
  );

  /* 批次3：详情 → 编辑（置顶 editModel、开添加抽屉、关详情） */
  const onEditModel = useCallback(async (model: OwnedModel) => {
    if (!await canChange(model, "编辑")) return;
    setEditingModel(model);
    setDetailModel(null);
    setAddOpen(true);
  }, [canChange]);

  /* 批次3：新建入口——先清编辑态，避免抽屉复用上次编辑的预填值 */
  const openAddNew = useCallback(() => {
    setEditingModel(null);
    setAddOpen(true);
  }, []);

  /* 批次3：关闭添加/编辑抽屉（同时清编辑态） */
  const closeAdd = useCallback(() => {
    setAddOpen(false);
    setEditingModel(null);
  }, []);

  const onSetSaved = useCallback((set: CollectionSet) => {
    setSets((list) => [set, ...list.filter((s) => s.id !== set.id)]);
  }, []);

  const gridClass = cn(
    "lm-grid-cabinet",
    layout === "single" && "lm-grid-cabinet--single",
    layout === "gallery" && "lm-grid-cabinet--gallery",
    layout === "compact" && "lm-grid-cabinet--compact"
  );

  const loadMore = useCallback(async (kind: CabinetKind) => {
    const current = paging[kind];
    /* paged=false（全量本地/离线演示）没有续页；首屏重跑中也不许续页（条件正在换） */
    if (!current?.paged || current.page >= current.totalPages || loadingMore || refreshing) return;
    const seq = requestSeq.current;
    setLoadingMore(kind);
    try {
      const next = current.page + 1;
      if (kind === "models") {
        /* 续页必须沿用当前搜索/筛选/排序，否则第 2 页会续进无关条目 */
        const res = await getOwnedModelsPage(owner.id, next, current.perPage || modelsPerPage, {
          ...filters,
          q: debouncedQuery,
          sortKey,
          sortDir,
        }, mode === "public");
        if (seq !== requestSeq.current) return;
        setModels((list) => {
          const seen = new Set(list.map((m) => m.id));
          return [...list, ...res.items.filter((m) => !seen.has(m.id))];
        });
        setPaging((p) => ({ ...p, models: { page: res.page, totalItems: res.totalItems, totalPages: res.totalPages, perPage: res.perPage, paged: res.paged } }));
      } else if (kind === "virtual") {
        const res = await getVirtualCollectiblesPage(owner.id, next, current.perPage || 12, {}, mode === "public");
        setVirtual((list) => {
          const seen = new Set(list.map((v) => v.id));
          return [...list, ...res.items.filter((v) => !seen.has(v.id))];
        });
        setPaging((p) => ({ ...p, virtual: { page: res.page, totalItems: res.totalItems, totalPages: res.totalPages, perPage: res.perPage, paged: res.paged } }));
      } else {
        const res = await getCollectionSetsPage(owner.handle, next, current.perPage || 12);
        setSets((list) => {
          const seen = new Set(list.map((s) => s.id));
          return [...list, ...res.items.filter((s) => !seen.has(s.id))];
        });
        setPaging((p) => ({ ...p, sets: { page: res.page, totalItems: res.totalItems, totalPages: res.totalPages, perPage: res.perPage, paged: res.paged } }));
      }
    } catch {
      // 页码不前进，使用界面上的“加载更多”重试，避免旧提示重放过期查询。
      if (kind !== "models" || seq === requestSeq.current) toast.show("加载失败，请再次点击加载更多", "error");
    } finally {
      setLoadingMore(null);
    }
  }, [owner.id, owner.handle, mode, paging, loadingMore, refreshing, toast, filters, debouncedQuery, sortKey, sortDir, modelsPerPage]);

  return {
    section,
    setSection,
    filters,
    setFilters,
    query,
    setQuery,
    sortKey,
    sortDir,
    changeSort,
    layout,
    changeLayout,
    gridClass,
    models,
    virtual,
    sets,
    filteredModels,
    pinned,
    togglePin,
    modelsTotal,
    virtualTotal,
    setsTotal,
    totalBoxes,
    catalogModels,
    refreshing,
    queryFailed,
    retryQuery,
    queryPending: pagedMode && (debouncedQuery !== query || appliedKey.current !== conditionsKey),
    addOpen,
    setAddOpen,
    editorOpen,
    setEditorOpen,
    editingSet,
    setEditingSet,
    detailModel,
    setDetailModel,
    editingModel,
    onAdded,
    onKitUpdated: (item: OwnedModel) => {
      setModels(list => list.map(m => m.id === item.id ? item : m));
      setDetailModel(current => current?.id === item.id ? item : current);
    },
    onUpdated,
    onVirtualUpdated,
    onDeleted,
    onEditModel,
    openAddNew,
    closeAdd,
    onSetSaved,
    paging,
    loadingMore,
    loadMore,
  };
}
