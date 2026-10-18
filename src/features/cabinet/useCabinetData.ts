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
import { getBuildModels } from "@/lib/api";
import { cabinetSections, storageKeys } from "@/lib/config";
import type {
  BuildModelSummary,
  CabinetLayout,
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
}

export interface CabinetDataApi {
  /* ---- 分区/筛选/布局 ---- */
  section: string;
  setSection: (key: string) => void;
  statusFilter: CabinetStatus | "all";
  setStatusFilter: (key: CabinetStatus | "all") => void;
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
  /* ---- 操作 ---- */
  onAdded: (item: OwnedModel) => void;
  onSetSaved: (set: CollectionSet) => void;
  onShare: () => Promise<void>;
}

export default function useCabinetData({
  mode,
  owner,
  initialModels,
  initialVirtual,
  initialSets,
}: UseCabinetDataOptions): CabinetDataApi {
  const [section, setSection] = useState<string>(cabinetSections[0].key);
  const [statusFilter, setStatusFilter] = useState<CabinetStatus | "all">("all");
  const [layout, setLayout] = useState<CabinetLayout>("grid");
  const [models, setModels] = useState<OwnedModel[]>(initialModels ?? []);
  const [virtual, setVirtual] = useState<VirtualCollectible[]>(initialVirtual ?? []);
  const [sets, setSets] = useState<CollectionSet[]>(initialSets ?? []);
  const [addOpen, setAddOpen] = useState(false);
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingSet, setEditingSet] = useState<CollectionSet | null>(null);
  const [detailModel, setDetailModel] = useState<OwnedModel | null>(null);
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

  /* 布局偏好：读取/持久化（切换布局不改变数据） */
  useEffect(() => {
    const saved = storageGet<CabinetLayout | null>(storageKeys.cabinetLayout, null);
    if (saved === "grid" || saved === "gallery" || saved === "compact") setLayout(saved);
  }, []);
  const changeLayout = (key: string) => {
    const next = key as CabinetLayout;
    setLayout(next);
    storageSet(storageKeys.cabinetLayout, next);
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
    const localModels = storageGet<OwnedModel[]>(storageKeys.addedModels, []).filter(
      (m) => m?.ownerId === owner.id
    );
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

  /* 实体藏品：状态筛选 */
  const filteredModels = useMemo(
    () => (statusFilter === "all" ? models : models.filter((m) => m.status === statusFilter)),
    [models, statusFilter]
  );

  /* 藏品总数（同型号多盒按盒数累计，仅实体区展示） */
  const totalBoxes = useMemo(() => models.reduce((sum, m) => sum + (m.boxes || 1), 0), [models]);

  const onAdded = useCallback((item: OwnedModel) => {
    setModels((list) => [item, ...list]);
    setDetailModel(null);
  }, []);

  const onSetSaved = useCallback((set: CollectionSet) => {
    setSets((list) => [set, ...list.filter((s) => s.id !== set.id)]);
  }, []);

  const onShare = async () => {
    const url = typeof window !== "undefined" ? `${window.location.origin}/u/${owner.handle}` : "";
    const ok = await copyText(url);
    toast.show(ok ? "展柜链接已复制，快去分享吧" : "复制失败，请手动复制地址栏链接", ok ? "success" : "error");
  };

  const gridClass = cn(
    "lm-grid-cabinet",
    layout === "gallery" && "lm-grid-cabinet--gallery",
    layout === "compact" && "lm-grid-cabinet--compact"
  );

  return {
    section,
    setSection,
    statusFilter,
    setStatusFilter,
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
    onAdded,
    onSetSaved,
    onShare,
  };
}
