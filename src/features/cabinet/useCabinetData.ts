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
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { useToast } from "@/components/ui/Toast";
import {
  deleteOwnedModel,
  getBuildModels,
  getCollectionSetsPage,
  getOwnedModelsPage,
  getVirtualCollectiblesPage,
} from "@/lib/api";
import { cabinetSections, cabinetSorts, cabinetStatusMeta, storageKeys } from "@/lib/config";
import { normalizeCabinetStatus } from "@/lib/schemas";
import type {
  BuildModelSummary,
  CabinetLayout,
  CabinetSortDir,
  CabinetSortKey,
  CabinetStatus,
  CollectionSet,
  OwnedModel,
  User,
  VirtualCollectible,
} from "@/lib/types";
import { cn, copyText, storageGet, storageSet } from "@/lib/utils";

interface UseCabinetDataOptions {
  mode: "own" | "public";
  owner: User;
  initialModels: OwnedModel[];
  initialVirtual: VirtualCollectible[];
  initialSets: CollectionSet[];
  initialPaging?: Partial<Record<"models" | "virtual" | "sets", { page: number; totalItems: number; totalPages: number; perPage: number }>>;
}

type PagingState = { page: number; totalItems: number; totalPages: number; perPage: number };

export interface CabinetDataApi {
  /* ---- 分区/筛选/搜索/排序/布局 ---- */
  section: string;
  setSection: (key: string) => void;
  statusFilter: CabinetStatus | "all";
  setStatusFilter: (key: CabinetStatus | "all") => void;
  /** 搜索词（名称/厂商/备注/制作日志/状态标签 关键词过滤） */
  query: string;
  setQuery: (q: string) => void;
  sortKey: CabinetSortKey;
  sortDir: CabinetSortDir;
  /** 单枚排序 chip 四态循环：同键先翻转升/降，到升序端点后切下一字段（默认降序），偏好持久化 */
  cycleSort: () => void;
  layout: CabinetLayout;
  changeLayout: (key: string) => void;
  gridClass: string;
  /* ---- 数据与派生 ---- */
  models: OwnedModel[];
  virtual: VirtualCollectible[];
  sets: CollectionSet[];
  filteredModels: OwnedModel[];
  totalBoxes: number;
  catalogModels: BuildModelSummary[];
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
  onShare: () => Promise<void>;
  /** R-10：公开展柜分页状态与加载更多 */
  paging: Partial<Record<"models" | "virtual" | "sets", PagingState>>;
  loadingMore: "models" | "virtual" | "sets" | null;
  loadMore: (kind: "models" | "virtual" | "sets") => Promise<void>;
}

export default function useCabinetData({
  mode,
  owner,
  initialModels,
  initialVirtual,
  initialSets,
  initialPaging,
}: UseCabinetDataOptions): CabinetDataApi {
  const [section, setSection] = useState<string>(cabinetSections[0].key);
  const [statusFilter, setStatusFilter] = useState<CabinetStatus | "all">("all");
  const [query, setQuery] = useState("");
  const [sortKey, setSortKey] = useState<CabinetSortKey>("addedAt");
  const [sortDir, setSortDir] = useState<CabinetSortDir>("desc");
  const [layout, setLayout] = useState<CabinetLayout>("gallery");
  const [models, setModels] = useState<OwnedModel[]>(initialModels ?? []);
  const [virtual, setVirtual] = useState<VirtualCollectible[]>(initialVirtual ?? []);
  const [sets, setSets] = useState<CollectionSet[]>(initialSets ?? []);
  const [paging, setPaging] = useState<Partial<Record<"models" | "virtual" | "sets", PagingState>>>(initialPaging ?? {});
  const [loadingMore, setLoadingMore] = useState<"models" | "virtual" | "sets" | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingSet, setEditingSet] = useState<CollectionSet | null>(null);
  const [detailModel, setDetailModel] = useState<OwnedModel | null>(null);
  /** 批次3：正在编辑的藏品（非空 → AddItemSheet 编辑态，预填其字段） */
  const [editingModel, setEditingModel] = useState<OwnedModel | null>(null);
  /** 型号库（收藏集心愿单可从中挑选期望拥有的模型） */
  const [catalogModels, setCatalogModels] = useState<BuildModelSummary[]>([]);
  const toast = useToast();

  /* 挂载后拉取型号库（仅 own 模式需要：编辑收藏集的心愿单） */
  useEffect(() => {
    if (mode !== "own") return;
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
  }, [mode]);

  /* 布局偏好：读取/持久化（切换布局不改变数据）；历史值 "grid" 不在候选内，自动回落默认精选 */
  useEffect(() => {
    const saved = storageGet<string | null>(storageKeys.cabinetLayout, null);
    if (saved === "gallery" || saved === "compact") setLayout(saved);
  }, []);
  const changeLayout = (key: string) => {
    const next = key as CabinetLayout;
    setLayout(next);
    storageSet(storageKeys.cabinetLayout, next);
  };

  /* 排序偏好：读取/持久化（右上角 录入时间/入手价格，同布局偏好模式） */
  useEffect(() => {
    const saved = storageGet<{ key?: CabinetSortKey; dir?: CabinetSortDir } | null>(
      storageKeys.cabinetSort,
      null
    );
    if (saved?.key === "addedAt" || saved?.key === "price") setSortKey(saved.key);
    if (saved?.dir === "asc" || saved?.dir === "desc") setSortDir(saved.dir);
  }, []);
  const cycleSort = () => {
    /* 四态循环：时间↓ → 时间↑ → 价格↓ → 价格↑ → …（换字段要点两下，换方向一下，
       摊开两枚 chip 要占 178px，单枚 64px） */
    const keys = cabinetSorts.map((s) => s.key);
    const next: { key: CabinetSortKey; dir: CabinetSortDir } =
      sortDir === "desc"
        ? { key: sortKey, dir: "asc" }
        : { key: keys[(keys.indexOf(sortKey) + 1) % keys.length], dir: "desc" };
    setSortKey(next.key);
    setSortDir(next.dir);
    storageSet(storageKeys.cabinetSort, next);
  };

  /* 外部数据变化时同步（如路由返回后服务端重新取数） */
  useEffect(() => setModels(initialModels ?? []), [initialModels]);
  useEffect(() => setVirtual(initialVirtual ?? []), [initialVirtual]);
  useEffect(() => setSets(initialSets ?? []), [initialSets]);

  /* 挂载后合并本机持久化数据：
     服务端无法读取 localStorage，上次会话新增的藏品/虚拟收藏/收藏集
     在客户端挂载后合并进列表（按 id 去重，保持最新在前）。
     后端接入后此逻辑可整体移除，由接口统一返回。 */
  useEffect(() => {
    if (mode !== "own") return;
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
      (s) => s?.ownerHandle === owner.handle
    );
    if (localSets.length > 0) {
      setSets((prev) => [...localSets.filter((s) => !prev.some((p) => p.id === s.id)), ...prev]);
    }
    // 仅挂载时执行一次
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* 实体藏品：状态筛选 → 关键词搜索 → 排序（三级管线，只读派生不改数据） */
  const filteredModels = useMemo(() => {
    let list = statusFilter === "all" ? models : models.filter((m) => m.status === statusFilter);

    /* 搜索：名称 / 厂商 / 备注描述 / 制作日志 / 状态中文标签，任一命中即保留 */
    const kw = query.trim().toLowerCase();
    if (kw) {
      list = list.filter((m) => {
        const statusLabel = cabinetStatusMeta[m.status]?.label ?? "";
        return [m.modelName, m.brand, m.note, statusLabel, ...(m.buildLog ?? [])].some(
          (t) => typeof t === "string" && t.toLowerCase().includes(kw)
        );
      });
    }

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
  }, [models, statusFilter, query, sortKey, sortDir]);

  /* 藏品总数（同型号多盒按盒数累计，仅实体区展示） */
  const totalBoxes = useMemo(() => models.reduce((sum, m) => sum + (m.boxes || 1), 0), [models]);

  const onAdded = useCallback((item: OwnedModel) => {
    setModels((list) => [item, ...list]);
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

  /* 批次3：删除——调 api（本地落墓碑 + 删远程行），成功后移除列表项 + toast */
  const onDeleted = useCallback(
    async (model: OwnedModel) => {
      try {
        await deleteOwnedModel(model.id);
        setModels((list) => list.filter((m) => m.id !== model.id));
        setDetailModel(null);
        toast.show("藏品已删除", "success");
      } catch (err) {
        toast.show(err instanceof Error ? err.message : "删除失败，请重试", "error");
      }
    },
    [toast]
  );

  /* 批次3：详情 → 编辑（置顶 editModel、开添加抽屉、关详情） */
  const onEditModel = useCallback((model: OwnedModel) => {
    setEditingModel(model);
    setDetailModel(null);
    setAddOpen(true);
  }, []);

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

  const onShare = async () => {
    /* 分享落点 = 公开展柜本身（/u/<handle>/cabinet），不是公开主页 /u/<handle>——
       后者是笔记/喜欢，展柜分享出去落在笔记流上属于串语义 */
    const url = typeof window !== "undefined" ? `${window.location.origin}/u/${owner.handle}/cabinet` : "";
    const ok = await copyText(url);
    toast.show(ok ? "展柜链接已复制，快去分享吧" : "复制失败，请手动复制地址栏链接", ok ? "success" : "error");
  };

  const gridClass = cn(
    "lm-grid-cabinet",
    layout === "gallery" && "lm-grid-cabinet--gallery",
    layout === "compact" && "lm-grid-cabinet--compact"
  );

  const loadMore = useCallback(async (kind: "models" | "virtual" | "sets") => {
    const current = paging[kind];
    if (!current || current.page >= current.totalPages || loadingMore) return;
    setLoadingMore(kind);
    try {
      const next = current.page + 1;
      if (kind === "models") {
        const res = await getOwnedModelsPage(owner.id, next, current.perPage || 24);
        setModels((list) => {
          const seen = new Set(list.map((m) => m.id));
          return [...list, ...res.items.filter((m) => !seen.has(m.id))];
        });
        setPaging((p) => ({ ...p, models: { page: res.page, totalItems: res.totalItems, totalPages: res.totalPages, perPage: res.perPage } }));
      } else if (kind === "virtual") {
        const res = await getVirtualCollectiblesPage(owner.id, next, current.perPage || 12);
        setVirtual((list) => {
          const seen = new Set(list.map((v) => v.id));
          return [...list, ...res.items.filter((v) => !seen.has(v.id))];
        });
        setPaging((p) => ({ ...p, virtual: { page: res.page, totalItems: res.totalItems, totalPages: res.totalPages, perPage: res.perPage } }));
      } else {
        const res = await getCollectionSetsPage(owner.handle, next, current.perPage || 12);
        setSets((list) => {
          const seen = new Set(list.map((s) => s.id));
          return [...list, ...res.items.filter((s) => !seen.has(s.id))];
        });
        setPaging((p) => ({ ...p, sets: { page: res.page, totalItems: res.totalItems, totalPages: res.totalPages, perPage: res.perPage } }));
      }
    } catch {
      toast.show("加载更多失败，请重试", "error", () => void loadMore(kind));
    } finally {
      setLoadingMore(null);
    }
  }, [owner.id, owner.handle, paging, loadingMore, toast]);

  return {
    section,
    setSection,
    statusFilter,
    setStatusFilter,
    query,
    setQuery,
    sortKey,
    sortDir,
    cycleSort,
    layout,
    changeLayout,
    gridClass,
    models,
    virtual,
    sets,
    filteredModels,
    totalBoxes,
    catalogModels,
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
    onUpdated,
    onVirtualUpdated,
    onDeleted,
    onEditModel,
    openAddNew,
    closeAdd,
    onSetSaved,
    onShare,
    paging,
    loadingMore,
    loadMore,
  };
}
