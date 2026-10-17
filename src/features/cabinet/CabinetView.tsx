"use client";

/**
 * 数字展柜视图（双核心之二，规范 §05.3 / §07）
 * own 模式（/cabinet）：管理自己的展柜 —— 快速录入、状态筛选、布局切换、新建收藏集
 * public 模式（/u/[handle]）：只读公开浏览 —— 分享入口、封面与基础主题
 * 关键规则：
 * - 实体收藏与虚拟收藏严格分区展示，不合并计算（规划 §04.1）
 * - 布局切换不改变藏品数据（规范 §07.2）
 * - 添加藏品最短任务流：拍照 → 名称 → 状态 → 保存（§07.3）
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import ChipRow from "@/components/ui/Chips";
import Sheet from "@/components/ui/Sheet";
import Tabs from "@/components/ui/Tabs";
import Button from "@/components/ui/Button";
import Cover from "@/components/ui/Cover";
import { IconArchive, IconCabinet, IconGallery, IconGrid, IconPlus, IconRows, IconShare, IconSpark } from "@/components/ui/Icons";
import { EmptyState } from "@/components/ui/States";
import { useToast } from "@/components/ui/Toast";
import AddItemSheet from "@/features/cabinet/AddItemSheet";
import CollectionEditor from "@/features/cabinet/CollectionEditor";
import CollectionSetCard from "@/features/cabinet/CollectionSetCard";
import OwnedModelCard, { VirtualCard } from "@/features/cabinet/OwnedModelCard";
import { getBuildModels } from "@/lib/api";
import { cabinetLayouts, cabinetSections, cabinetStatusFilters, storageKeys } from "@/lib/config";
import type {
  BuildModelSummary,
  CabinetLayout,
  CabinetStatus,
  CollectionSet,
  OwnedModel,
  User,
  VirtualCollectible,
} from "@/lib/types";
import { cn, copyText, formatDate, storageGet, storageSet } from "@/lib/utils";

/** 布局切换按钮的图标映射（SVG 线性图标，替代文本符号） */
const LAYOUT_ICONS: Record<string, typeof IconGrid> = {
  grid: IconGrid,
  gallery: IconGallery,
  rows: IconRows,
};

interface CabinetViewProps {
  mode: "own" | "public";
  owner: User;
  initialModels: OwnedModel[];
  initialVirtual: VirtualCollectible[];
  initialSets: CollectionSet[];
}

export default function CabinetView({ mode, owner, initialModels, initialVirtual, initialSets }: CabinetViewProps) {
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

  return (
    <div className="lm-col" style={{ gap: 16 }}>
      {/* ---------- 展柜顶部：头像 / 昵称 / 封面 / 统计 / 分享（规范 §05.3） ---------- */}
      <div className="lm-card lm-card--pad">
        <div className="lm-row" style={{ gap: 12 }}>
          <div style={{ width: 56, height: 56, borderRadius: "50%", overflow: "hidden", flex: "none" }}>
            <Cover cover={owner.avatar} height={56} emojiSize={26} />
          </div>
          <div className="lm-col" style={{ flex: 1, minWidth: 0, gap: 2 }}>
            <div className="lm-row" style={{ gap: 6 }}>
              <span style={{ fontSize: 18, fontWeight: 700 }} className="lm-ellipsis-1">{owner.name}</span>
              {owner.verified ? <span className="lm-badge lm-badge--verify">✓ 认证</span> : null}
            </div>
            {owner.bio ? <div className="lm-muted lm-ellipsis-1" style={{ fontSize: 13 }}>{owner.bio}</div> : null}
          </div>
          <Button variant="secondary" size="sm" onClick={onShare}><IconShare size={15} /> 分享</Button>
        </div>
        {/* 统计行：实体与虚拟分开计数，不合并 */}
        <div className="lm-row" style={{ gap: 20, marginTop: 12, justifyContent: "space-around" }}>
          <span className="lm-meta">实体藏品 <b style={{ color: "var(--lemo-text)", fontSize: 16 }}>{totalBoxes}</b></span>
          <span className="lm-meta">虚拟收藏 <b style={{ color: "var(--lemo-text)", fontSize: 16 }}>{virtual.length}</b></span>
          <span className="lm-meta">收藏集 <b style={{ color: "var(--lemo-text)", fontSize: 16 }}>{sets.length}</b></span>
          <span className="lm-meta">关注者 <b style={{ color: "var(--lemo-text)", fontSize: 16 }}>{owner.stats?.followers ?? 0}</b></span>
        </div>
      </div>

      {/* ---------- 分区标签：实体 / 虚拟 / 收藏集 ---------- */}
      <Tabs tabs={[...cabinetSections]} activeKey={section} onChange={setSection} />

      {/* ============ 实体收藏 ============ */}
      {section === "physical" ? (
        <div className="lm-col" style={{ gap: 12 }}>
          <div className="lm-row--between">
            <ChipRow
              items={cabinetStatusFilters.map((f) => ({ key: f.key, label: f.label }))}
              activeKey={statusFilter}
              onChange={(k) => setStatusFilter(k as CabinetStatus | "all")}
              ariaLabel="藏品状态筛选"
            />
          </div>
          {/* 布局切换：标准网格 / 精选画廊 / 紧凑陈列 */}
          <div className="lm-row" style={{ gap: 6 }}>
            {cabinetLayouts.map((l) => {
              const LayoutIcon = LAYOUT_ICONS[l.icon] ?? IconGrid;
              return (
                <button
                  key={l.key}
                  type="button"
                  className={cn("lm-chip", layout === l.key && "lm-chip--active")}
                  aria-pressed={layout === l.key}
                  onClick={() => changeLayout(l.key)}
                  style={{ display: "inline-flex", alignItems: "center", gap: 5 }}
                >
                  <LayoutIcon size={15} /> {l.label}
                </button>
              );
            })}
          </div>
          {filteredModels.length === 0 ? (
            <EmptyState
              icon={<IconCabinet size={40} strokeWidth={1.5} />}
              text={models.length === 0 ? "手机拍照即可入库，添加你的第一件藏品" : "该状态下暂无藏品"}
              action={
                models.length === 0 && mode === "own" ? (
                  <Button onClick={() => setAddOpen(true)}>添加第一件藏品</Button>
                ) : undefined
              }
            />
          ) : (
            <div className={gridClass}>
              {filteredModels.map((m) => (
                <OwnedModelCard
                  key={m.id}
                  model={m}
                  compact={layout === "compact"}
                  onClick={() => setDetailModel(m)}
                />
              ))}
            </div>
          )}
        </div>
      ) : null}

      {/* ============ 虚拟收藏（预拼装成果，独立分区） ============ */}
      {section === "virtual" ? (
        virtual.length === 0 ? (
          <EmptyState
            icon={<IconSpark size={40} strokeWidth={1.5} />}
            text="完成 3D 预拼装后，成果会自动收入这里（不冒充实体拥有）"
            action={<Button variant="soft" onClick={() => { if (typeof window !== "undefined") window.location.href = "/build"; }}>去预拼装</Button>}
          />
        ) : (
          <div className={gridClass}>
            {virtual.map((v) => (
              <VirtualCard key={v.id} item={v} compact={layout === "compact"} />
            ))}
          </div>
        )
      ) : null}

      {/* ============ 收藏集 ============ */}
      {section === "sets" ? (
        <div className="lm-col" style={{ gap: 12 }}>
          {mode === "own" ? (
            <Button
              variant="soft"
              onClick={() => {
                setEditingSet(null);
                setEditorOpen(true);
              }}
            >
              <IconPlus size={16} /> 新建收藏集（已拥有的藏品 + 期望拥有的心愿，编排成专题画册）
            </Button>
          ) : null}
          {sets.length === 0 ? (
            <EmptyState icon={<IconArchive size={40} strokeWidth={1.5} />} text="还没有收藏集。挑选自己的藏品、加上期望拥有的心愿模型，编排成专题画册并分享。" />
          ) : (
            <div className="lm-grid-2col">
              {sets.map((s) => (
                <div key={s.id} style={{ position: "relative" }}>
                  <CollectionSetCard set={s} />
                  {/* own 模式：非公开草稿提供编辑入口 */}
                  {mode === "own" ? (
                    <button
                      type="button"
                      className="lm-btn lm-btn--secondary lm-btn--sm"
                      style={{ position: "absolute", right: 8, bottom: 8 }}
                      onClick={() => {
                        setEditingSet(s);
                        setEditorOpen(true);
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
      ) : null}

      {/* ---------- 藏品详情抽屉（点击卡片进入） ---------- */}
      <Sheet open={Boolean(detailModel)} onClose={() => setDetailModel(null)} title="藏品详情">
        {detailModel ? (
          <div className="lm-col" style={{ gap: 12 }}>
            <Cover cover={detailModel.cover} ratio="16-9" emojiSize={52} rounded />
            <div>
              <h3 style={{ fontSize: 18, fontWeight: 700 }}>{detailModel.modelName}</h3>
              <div className="lm-row" style={{ gap: 8, marginTop: 6 }}>
                {detailModel.brand ? <span className="lm-badge lm-badge--neutral">{detailModel.brand}</span> : null}
                {detailModel.boxes > 1 ? <span className="lm-badge lm-badge--neutral">×{detailModel.boxes} 盒</span> : null}
              </div>
            </div>
            {detailModel.note ? <p className="lm-muted">{detailModel.note}</p> : null}
            {detailModel.buildLog?.length ? (
              <div className="lm-panel lm-col" style={{ padding: 12, gap: 6 }}>
                <span className="lm-field__label">制作日志</span>
                {detailModel.buildLog.map((line, i) => (
                  <span key={i} className="lm-meta">· {line}</span>
                ))}
              </div>
            ) : null}
            <p className="lm-meta">入库时间：{formatDate(detailModel.addedAt)}</p>
          </div>
        ) : null}
      </Sheet>

      {/* ---------- 添加藏品 / 收藏集编辑器（仅 own 模式挂载） ---------- */}
      {mode === "own" ? (
        <>
          <AddItemSheet open={addOpen} onClose={() => setAddOpen(false)} ownerId={owner.id} onAdded={onAdded} />
          <CollectionEditor
            open={editorOpen}
            onClose={() => setEditorOpen(false)}
            ownerId={owner.id}
            ownerHandle={owner.handle}
            ownModels={models}
            catalogModels={catalogModels}
            editingSet={editingSet}
            onSaved={onSetSaved}
          />
          {/* 快捷入库悬浮按钮（最短任务流入口） */}
          {section === "physical" ? (
            <button type="button" className="lm-fab" aria-label="添加藏品" onClick={() => setAddOpen(true)}>
              <IconPlus size={24} strokeWidth={2.2} />
            </button>
          ) : null}
        </>
      ) : null}
    </div>
  );
}
