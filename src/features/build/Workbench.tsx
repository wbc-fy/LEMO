"use client";

/**
 * ============================================================
 * 3D 预拼装工作台（首版空壳布局，规范 §06）
 * ============================================================
 * 说明：
 * - 首版不含 Three.js 真实 3D 渲染：以「定位色块 + 装配状态机」模拟
 *   工作台完整交互（选件/水口/步骤跳转/快进/存档/成就/收入展柜）。
 *   正式接入三维资产时，只需将 viewport 区域替换为
 *   React Three Fiber <Canvas>，其余状态机与控制条可直接复用。
 * - 已实现的关键规范要求：
 *   §06.2 顶部栏/主视窗/控制条/抽屉四段布局；退出前自动保存
 *   §06.3 快速模式（自动播放）/ 自由模式（手动安装）随时切换
 *   §06.4 点击零件高亮显示真实编号与水口；爆炸视图；
 *         时间轴拖动恢复任意前置步骤的正确装配状态；
 *         数据置信度（测试版/已验证）；离开工作台释放资源并记录进度
 *   §06.5 完成徽章 + 虚拟展柜记录（不伪装实体库存）
 * - 鲁棒性：模型包缺失/为空时展示"模型包不可用"状态而非崩溃。
 */
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import Sheet from "@/components/ui/Sheet";
import Button from "@/components/ui/Button";
import { IntegrityBadge } from "@/components/ui/Badges";
import { IconBolt, IconBurst, IconChevronLeft, IconClose, IconTrash, IconWrench } from "@/components/ui/Icons";
import { ErrorBox } from "@/components/ui/States";
import { useToast } from "@/components/ui/Toast";
import { loadBuildSession, saveBuildSession, grantVirtualCollectible } from "@/lib/api";
import { buildConfig } from "@/lib/config";
import { CURRENT_USER_ID } from "@/lib/mock/users";
import type { BuildModelDetail, Part } from "@/lib/types";
import { clamp, cn, uid } from "@/lib/utils";
import styles from "./workbench.module.css";

/** 抽屉标签定义 */
const DRAWER_TABS = [
  { key: "runners", label: "板件清单" },
  { key: "steps", label: "当前步骤" },
  { key: "tools", label: "工具" },
  { key: "structure", label: "结构视图" },
] as const;
type DrawerTab = (typeof DRAWER_TABS)[number]["key"];

/** 爆炸视图时零件位置的外扩系数（可在样式层调参） */
const EXPLODE_FACTOR = 1.35;

interface WorkbenchProps {
  model: BuildModelDetail;
}

export default function Workbench({ model }: WorkbenchProps) {
  const router = useRouter();
  const toast = useToast();

  /* 防御：数据缺失时保底为空数组，避免解构崩溃 */
  const steps = useMemo(() => model?.steps ?? [], [model]);
  const parts = useMemo(() => model?.parts ?? [], [model]);
  const runners = useMemo(() => model?.runners ?? [], [model]);
  const total = steps.length;

  /* ---------- 核心状态机 ---------- */
  const [stepIndex, setStepIndex] = useState(0);      // 已完成步骤数（装配快照由此派生）
  const [playing, setPlaying] = useState(false);       // 快速模式自动播放
  const [speed, setSpeed] = useState(1);               // 1×/2×/4×
  const [mode, setMode] = useState<"quick" | "free">("quick");
  const [selectedPartId, setSelectedPartId] = useState<string | null>(null);
  const [showGates, setShowGates] = useState(true);    // 水口标记开关
  const [explode, setExplode] = useState(false);       // 爆炸视图
  const [drawerTab, setDrawerTab] = useState<DrawerTab>("steps");
  const [moreOpen, setMoreOpen] = useState(false);     // 数据来源/精度弹层
  const [savedFlash, setSavedFlash] = useState(false); // "已保存"提示
  const [granted, setGranted] = useState(false);       // 是否已写入虚拟收藏
  const restoredRef = useRef(false);                   // 存档恢复完成后才允许写档
  const saveSkipRef = useRef(true);                    // 跳过挂载后的首轮回写（此时恢复值尚未生效）

  const completed = total > 0 && stepIndex >= total;

  /* ---------- 断点恢复：进入时读取本地存档 ---------- */
  useEffect(() => {
    try {
      const saved = loadBuildSession(model.id);
      if (saved && typeof saved.stepIndex === "number" && saved.stepIndex > 0) {
        setStepIndex(clamp(saved.stepIndex, 0, steps.length));
        if (buildConfig.speeds.includes(saved.speed as 1)) setSpeed(saved.speed);
        setMode(saved.mode === "free" ? "free" : "quick");
        toast.show(
          saved.stepIndex >= steps.length && steps.length > 0
            ? "已恢复存档：上次已完成拼装"
            : `已恢复存档：第 ${Math.min(saved.stepIndex + 1, steps.length)} 步`,
          "info"
        );
      }
    } catch {
      /* 存档损坏则从新开始，不打断体验 */
    }
    restoredRef.current = true;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [model.id]);

  /* ---------- 自动保存（退出前自动保存 / 断点续拼） ---------- */
  useEffect(() => {
    if (!restoredRef.current || total === 0) return;
    // 首轮 effect 运行时断点恢复的状态尚未提交，先跳过一次，避免用初始值覆盖存档
    if (saveSkipRef.current) {
      saveSkipRef.current = false;
      return;
    }
    saveBuildSession({
      modelId: model.id,
      stepIndex,
      speed,
      mode,
      completedAt: completed ? new Date().toISOString() : undefined,
      updatedAt: new Date().toISOString(),
    });
    setSavedFlash(true);
    const timer = setTimeout(() => setSavedFlash(false), 1200);
    return () => clearTimeout(timer);
  }, [stepIndex, speed, mode, model.id, total, completed]);

  /* ---------- 快速模式自动播放：按速度档位步进 ---------- */
  useEffect(() => {
    if (!playing || mode !== "quick" || completed) return;
    const interval = Math.max(400, buildConfig.baseStepIntervalMs / speed);
    const timer = setTimeout(() => setStepIndex((i) => Math.min(i + 1, total)), interval);
    return () => clearTimeout(timer);
  }, [playing, mode, speed, stepIndex, completed, total]);

  /* ---------- 装配快照派生：已完成步骤的零件=已安装 ---------- */
  const installedIds = useMemo(() => {
    const set = new Set<string>();
    for (const step of steps.slice(0, stepIndex)) {
      for (const pid of step.partIds ?? []) set.add(pid);
    }
    return set;
  }, [steps, stepIndex]);

  /** 当前待执行步骤（下一步要安装的零件以"幽灵"态预览） */
  const currentStep = steps[clamp(stepIndex, 0, Math.max(total - 1, 0))];
  const ghostIds = useMemo(
    () => new Set(stepIndex < total ? (currentStep?.partIds ?? []) : []),
    [stepIndex, total, currentStep]
  );

  const partsById = useMemo(() => {
    const map: Record<string, Part> = {};
    for (const p of parts) map[p.id] = p;
    return map;
  }, [parts]);

  const selectedPart = selectedPartId ? partsById[selectedPartId] : undefined;

  /* ---------- 操作 ---------- */
  const goStep = (index: number) => {
    // 状态跳转：装配状态完全由 stepIndex 派生，天然可重现（§06.4）
    setStepIndex(clamp(index, 0, total));
    setPlaying(false);
  };
  const nextStep = () => {
    if (completed) return;
    setStepIndex((i) => Math.min(i + 1, total));
  };
  const prevStep = () => {
    setPlaying(false);
    setStepIndex((i) => Math.max(0, i - 1));
  };
  const skipToEnd = () => {
    // 跳过必须更新实际装配状态，不只是播放速度（§06.2）
    setPlaying(false);
    setStepIndex(total);
    toast.show("已跳至结尾：装配状态同步更新", "info");
  };
  const cycleSpeed = () => {
    const list = buildConfig.speeds;
    const next = list[(list.indexOf(speed as 1) + 1) % list.length] ?? 1;
    setSpeed(next);
  };
  const switchMode = (next: "quick" | "free") => {
    if (next === mode) return;
    setMode(next);
    setPlaying(false); // 切换模式先暂停，避免状态竞争
    toast.show(next === "quick" ? "已切回快速模式（自动流程）" : "已进入自由模式：手动安装零件", "info");
  };
  const resetProgress = () => {
    // 重要操作需确认（规范 §04.2 全局交互约束）
    if (!window.confirm("确定重置拼装进度吗？当前进度存档将被清空。")) return;
    setPlaying(false);
    setStepIndex(0);
    setSelectedPartId(null);
    setGranted(false);
    toast.show("进度已重置", "info");
  };

  /* ---------- 完成 → 生成虚拟收藏记录（不伪装实体库存） ---------- */
  const onGrant = () => {
    if (granted) {
      toast.show("已收入展柜虚拟分区，无需重复添加", "info");
      return;
    }
    const ok = grantVirtualCollectible({
      id: uid("vc"),
      ownerId: CURRENT_USER_ID, // 首版 mock 当前用户；后端接入后由会话决定
      modelName: model.name,
      modelId: model.id,
      mode,
      completedAt: new Date().toISOString(),
      cover: model.cover,
      achievementIds: earnedAchievements.map((a) => a.id),
    });
    if (ok) {
      setGranted(true);
      toast.show("已加入数字展柜 · 虚拟收藏分区 ✦");
    } else {
      toast.show("写入本地收藏失败，请检查浏览器存储设置", "error", onGrant);
    }
  };

  /* ---------- 完成徽章（Demo 基础成就） ---------- */
  const earnedAchievements = useMemo(() => {
    if (!completed) return [];
    const list = [{ id: "ach1", name: "初次预拼装", icon: "🥇" }];
    if (speed === 4) list.push({ id: "ach2", name: "速度组装手", icon: "⚡" });
    if (mode === "free") list.push({ id: "ach3", name: "自由模式大师", icon: "🛠️" });
    return list;
  }, [completed, speed, mode]);

  /* ---------- 模型包不可用（§09.2 状态矩阵） ---------- */
  if (total === 0 || parts.length === 0) {
    return (
      <div className={styles.wrap} style={{ justifyContent: "center" }}>
        <ErrorBox
          title="模型包不可用"
          desc={model?.sourceNote ?? "该型号的三维资料尚未完成核验，暂不开放工作台体验。"}
          onRetry={() => router.push("/build")}
        />
      </div>
    );
  }

  /* ---------- 渲染 ---------- */
  return (
    <div className={styles.wrap}>
      {/* ============ 顶部栏：返回 / 模型名 / 保存状态 / 更多 ============ */}
      <div className={styles.topbar}>
        <button
          type="button"
          className="lm-icon-btn"
          aria-label="退出工作台"
          onClick={() => router.push("/build")}
          style={{ display: "inline-flex", alignItems: "center" }}
        >
          <IconChevronLeft size={22} strokeWidth={2} />
        </button>
        <span className={styles.topbarTitle}>{model.name}</span>
        <IntegrityBadge integrity={model.integrity} />
        <div style={{ flex: 1 }} />
        <span className={styles.savedTip} style={{ opacity: savedFlash ? 1 : 0 }} aria-live="polite">
          ✓ 已保存
        </span>
        <button type="button" className="lm-icon-btn" aria-label="查看数据来源与精度" onClick={() => setMoreOpen(true)}>
          ⋯
        </button>
      </div>

      {/* 桌面端左右分栏时，左列包含视窗+控制条；移动端纵向排列 */}
      <div className={styles.mainCol}>
        {/* ============ 中间主视窗 ============ */}
        <div className={styles.viewport} role="application" aria-label="3D 装配视窗（空壳演示）">
          {/* 视窗角标：当前零件编号 + 水口开关（标注对齐零件） */}
          <div className={styles.viewportHud}>
            <span className="lm-badge lm-badge--neutral">
              {selectedPart
                ? `零件 ${selectedPart.code} · ${selectedPart.name}`
                : currentStep && stepIndex < total
                  ? `步骤 ${currentStep.index}/${total} · ${currentStep.title}`
                  : `已完成 ${total}/${total}`}
            </span>
            <button
              type="button"
              className={cn(styles.ctlChip, showGates && styles.ctlChipActive)}
              aria-pressed={showGates}
              onClick={() => setShowGates((v) => !v)}
            >
              ● 水口标记 {showGates ? "开" : "关"}
            </button>
          </div>

          {/* 零件层：已安装（实色）/ 当前步骤待装（幽灵）/ 未到达（隐藏） */}
          {parts.map((p) => {
            const installed = installedIds.has(p.id);
            const ghost = ghostIds.has(p.id) && !installed;
            if (!installed && !ghost) return null;
            // 爆炸视图：以视窗中心外扩（保持统一方向参考）
            const x = explode ? 50 + (p.position.x - 50) * EXPLODE_FACTOR : p.position.x;
            const y = explode ? 50 + (p.position.y - 50) * EXPLODE_FACTOR : p.position.y;
            const selected = selectedPartId === p.id;
            return (
              <button
                key={p.id}
                type="button"
                className={cn(styles.part, ghost && styles.partGhost, selected && styles.partSelected)}
                style={{
                  left: `${clamp(x, 4, 96)}%`,
                  top: `${clamp(y, 4, 96)}%`,
                  width: p.size?.w ?? 40,
                  height: p.size?.h ?? 30,
                  background: p.color ?? "#93c5fd",
                }}
                aria-label={`零件 ${p.code} ${p.name}${installed ? "（已安装）" : "（待安装）"}`}
                onClick={() => setSelectedPartId(selected ? null : p.id)}
              >
                {p.code}
                {/* 水口标记：叠加在零件上（对齐零件而非固定屏幕坐标） */}
                {showGates && installed && (p.gates?.length ?? 0) > 0 ? (
                  <span className={styles.gateDot} aria-label={`${p.gates.length} 个水口`}>
                    {p.gates.length}
                  </span>
                ) : null}
              </button>
            );
          })}

          {/* 选中零件信息浮层：编号 / 名称 / 水口列表 / 所属板件 */}
          {selectedPart ? (
            <div className={styles.infoPanel} role="status">
              <div className="lm-row--between">
                <b>
                  {selectedPart.code} · {selectedPart.name}
                </b>
                <button type="button" className="lm-icon-btn" style={{ width: 32, height: 32, display: "inline-flex", alignItems: "center", justifyContent: "center" }} aria-label="关闭零件信息" onClick={() => setSelectedPartId(null)}>
                  <IconClose size={15} strokeWidth={2} />
                </button>
              </div>
              <p className="lm-meta" style={{ marginTop: 4 }}>
                所属板件：{runners.find((r) => r.id === selectedPart.runnerId)?.name ?? "—"} ·{" "}
                {installedIds.has(selectedPart.id) ? "已安装" : "待安装"}
              </p>
              {selectedPart.gates?.length ? (
                <ul className="lm-col" style={{ gap: 2, marginTop: 6 }}>
                  {selectedPart.gates.map((g) => (
                    <li key={g.id} className="lm-meta">
                      <span style={{ color: "var(--lemo-warning)" }}>●</span> 水口：{g.position}
                      {model.integrity === "beta" ? "（估算，未经实物验证）" : ""}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="lm-meta" style={{ marginTop: 6 }}>该零件无外露水口</p>
              )}
            </div>
          ) : null}

          {/* ============ 完成庆祝浮层 ============ */}
          {completed ? (
            <div className={styles.completeOverlay}>
              <div className={styles.completeCard} role="dialog" aria-label="拼装完成">
                <div style={{ fontSize: 44 }} aria-hidden>🎉</div>
                <h2 style={{ fontSize: 19, fontWeight: 800 }}>预拼装完成！</h2>
                <p className="lm-muted" style={{ fontSize: 13 }}>
                  {model.name} · {mode === "quick" ? "快速体验" : "自由模式"} · {speed}× 速度
                </p>
                {/* 基础成就徽章 */}
                <div className="lm-row" style={{ justifyContent: "center", flexWrap: "wrap", gap: 6 }}>
                  {earnedAchievements.map((a) => (
                    <span key={a.id} className="lm-badge lm-badge--success">
                      {a.icon} {a.name}
                    </span>
                  ))}
                </div>
                <Button block onClick={onGrant} variant={granted ? "secondary" : "primary"}>
                  {granted ? "✓ 已收入展柜虚拟分区" : "✦ 加入数字展柜 · 虚拟分区"}
                </Button>
                <div className="lm-row" style={{ gap: 8 }}>
                  <Button size="sm" variant="soft" style={{ flex: 1 }} onClick={() => router.push("/cabinet")}>
                    查看我的展柜
                  </Button>
                  <Button size="sm" variant="secondary" style={{ flex: 1 }} onClick={resetProgress}>
                    再体验一次
                  </Button>
                </div>
                <p className="lm-meta">虚拟成果独立统计，不冒充实体拥有</p>
              </div>
            </div>
          ) : null}
        </div>

        {/* ============ 底部控制条：时间轴 + 播放控制 ============ */}
        <div className={styles.controlBar}>
          {/* 步骤时间轴：拖动跳转任意已定义步骤，装配状态正确恢复 */}
          <div className={styles.progressRow}>
            <span style={{ flex: "none" }}>
              {Math.min(stepIndex + (completed ? 0 : 1), total)}/{total}
            </span>
            <input
              className={styles.timeline}
              type="range"
              min={0}
              max={total}
              step={1}
              value={stepIndex}
              aria-label="拼装步骤时间轴"
              onChange={(e) => goStep(Number(e.target.value))}
            />
            <span className="lm-ellipsis-1" style={{ flex: "none", maxWidth: "38vw" }}>
              {completed ? "已完成" : currentStep?.title ?? ""}
            </span>
          </div>
          <div className={styles.controlsRow}>
            <span className="lm-row" style={{ gap: 6 }}>
              {/* 模式切换：随时可切回自动流程（§06.3） */}
              <button type="button" className={cn(styles.ctlChip, mode === "quick" && styles.ctlChipActive)} onClick={() => switchMode("quick")} aria-pressed={mode === "quick"}>
                <IconBolt size={13} strokeWidth={2} />
                快速
              </button>
              <button type="button" className={cn(styles.ctlChip, mode === "free" && styles.ctlChipActive)} onClick={() => switchMode("free")} aria-pressed={mode === "free"}>
                <IconWrench size={13} strokeWidth={2} />
                自由
              </button>
            </span>
            <span className="lm-row" style={{ gap: 6 }}>
              <button type="button" className={styles.ctlBtn} aria-label="上一步" onClick={prevStep} disabled={stepIndex === 0}>
                ⏮
              </button>
              {mode === "quick" ? (
                <button
                  type="button"
                  className={cn(styles.ctlBtn, styles.ctlBtnPrimary)}
                  aria-label={playing ? "暂停" : "播放"}
                  onClick={() => setPlaying((p) => !p)}
                  disabled={completed}
                >
                  {playing ? "⏸" : "▶"}
                </button>
              ) : (
                /* 自由模式：主按钮变为"安装"（简化取件/修件交互） */
                <button
                  type="button"
                  className={cn(styles.ctlBtn, styles.ctlBtnPrimary)}
                  aria-label="安装当前零件"
                  onClick={nextStep}
                  disabled={completed}
                >
                  <IconWrench size={16} strokeWidth={2} style={{ verticalAlign: "-3px" }} />
                </button>
              )}
              <button type="button" className={styles.ctlBtn} aria-label="下一步" onClick={nextStep} disabled={completed}>
                ⏭
              </button>
              <button type="button" className={styles.ctlBtn} aria-label="跳过至结尾" onClick={skipToEnd} disabled={completed}>
                ⏩
              </button>
              <button type="button" className={styles.ctlChip} onClick={cycleSpeed} aria-label={`播放速度 ${speed} 倍，点击切换`}>
                {speed}×
              </button>
            </span>
          </div>
        </div>
      </div>

      {/* ============ 底部抽屉：板件清单 / 步骤 / 工具 / 结构 ============ */}
      <div className={styles.drawer}>
        <div className={styles.drawerTabs} role="tablist">
          {DRAWER_TABS.map((t) => (
            <button
              key={t.key}
              type="button"
              role="tab"
              aria-selected={drawerTab === t.key}
              className={cn(styles.drawerTab, drawerTab === t.key && styles.drawerTabActive)}
              onClick={() => setDrawerTab(t.key)}
            >
              {t.label}
            </button>
          ))}
        </div>
        <div className={styles.drawerBody}>
          {/* ---- 板件清单：板件 → 零件（点击定位选中，视窗同步高亮） ---- */}
          {drawerTab === "runners" ? (
            <div className="lm-col" style={{ gap: 10 }}>
              {runners.map((r) => (
                <section key={r.id}>
                  <div className="lm-field__label" style={{ marginBottom: 4 }}>
                    {r.name}
                  </div>
                  {(r.partIds ?? []).map((pid) => {
                    const p = partsById[pid];
                    if (!p) return null; // 坏数据防御
                    return (
                      <button
                        key={pid}
                        type="button"
                        className={cn(styles.rowItem, selectedPartId === pid && styles.rowItemActive)}
                        onClick={() => setSelectedPartId(selectedPartId === pid ? null : pid)}
                      >
                        <span className="lm-badge lm-badge--neutral">{p.code}</span>
                        <span className="lm-ellipsis-1" style={{ flex: 1 }}>{p.name}</span>
                        {installedIds.has(pid) ? (
                          <span className="lm-meta">已装</span>
                        ) : ghostIds.has(pid) ? (
                          <span className="lm-meta" style={{ color: "var(--lemo-warning)" }}>待装</span>
                        ) : (
                          <span className="lm-meta">—</span>
                        )}
                        <span className="lm-meta">水口×{p.gates?.length ?? 0}</span>
                      </button>
                    );
                  })}
                </section>
              ))}
            </div>
          ) : null}

          {/* ---- 步骤列表：点击跳转（可重现装配快照） ---- */}
          {drawerTab === "steps" ? (
            <div className="lm-col" style={{ gap: 2 }}>
              {steps.map((s, i) => {
                const done = i < stepIndex;
                const current = i === stepIndex && !completed;
                return (
                  <button
                    key={s.id}
                    type="button"
                    className={cn(styles.rowItem, current && styles.rowItemActive)}
                    onClick={() => goStep(i)}
                    aria-current={current ? "step" : undefined}
                  >
                    <span className="lm-badge" style={{ background: done ? "#e6f2ec" : "var(--lemo-surface-soft)", color: done ? "var(--lemo-success)" : "var(--lemo-text-secondary)" }}>
                      {done ? "✓" : s.index}
                    </span>
                    <span className="lm-col" style={{ flex: 1, gap: 0 }}>
                      <span className="lm-ellipsis-1">
                        {s.title}
                        {s.isKey ? <span className="lm-meta"> · 关键步骤</span> : null}
                      </span>
                      {s.hint ? <span className="lm-meta lm-ellipsis-1">{s.hint}</span> : null}
                    </span>
                  </button>
                );
              })}
            </div>
          ) : null}

          {/* ---- 工具：视图开关与进度管理 ---- */}
          {drawerTab === "tools" ? (
            <div className="lm-col" style={{ gap: 8 }}>
              <button type="button" className={styles.rowItem} onClick={() => setShowGates((v) => !v)} aria-pressed={showGates}>
                <span>●</span> 水口标记 <span className="lm-meta">{showGates ? "开" : "关"}</span>
              </button>
              <button type="button" className={styles.rowItem} onClick={() => setExplode((v) => !v)} aria-pressed={explode}>
                <span style={{ display: "inline-flex", verticalAlign: "-3px" }}>
                  <IconBurst size={15} strokeWidth={1.8} />
                </span>{" "}
                爆炸视图 <span className="lm-meta">{explode ? "开" : "关"}</span>
              </button>
              <button type="button" className={styles.rowItem} onClick={() => goStep(0)}>
                <span>↩️</span> 回到起点
              </button>
              <button type="button" className={styles.rowItem} style={{ color: "var(--lemo-danger)" }} onClick={resetProgress}>
                <IconTrash size={16} /> 重置进度（需确认）
              </button>
              <p className="lm-meta" style={{ padding: "4px 8px" }}>
                演示说明：正式版本区域为可旋转缩放的真实 3D 场景；当前空壳以状态机模拟装配，交互与数据流与正式版一致。
              </p>
            </div>
          ) : null}

          {/* ---- 结构视图：装配先后关系（层级列表简化版） ---- */}
          {drawerTab === "structure" ? (
            <div className="lm-col" style={{ gap: 6 }}>
              <div className="lm-field__label">{model.name} · 装配结构</div>
              {steps.map((s, i) => (
                <div key={s.id} className="lm-row" style={{ gap: 8, fontSize: 13, opacity: i < stepIndex ? 1 : 0.55 }}>
                  <span className="lm-meta" style={{ width: 22, flex: "none" }}>{s.index}.</span>
                  <span className="lm-ellipsis-1">{s.title}</span>
                  <span className="lm-meta" style={{ flex: "none" }}>
                    {(s.partIds ?? []).map((pid) => partsById[pid]?.code ?? "?").join(" + ")}
                  </span>
                </div>
              ))}
            </div>
          ) : null}
        </div>
      </div>

      {/* ============ 更多：数据来源与精度级别（§06.2 顶部栏要求） ============ */}
      <Sheet open={moreOpen} onClose={() => setMoreOpen(false)} title="数据来源与精度">
        <div className="lm-col" style={{ gap: 12 }}>
          <div className="lm-row" style={{ gap: 8 }}>
            <IntegrityBadge integrity={model.integrity} />
            <span className="lm-meta">
              {model.partsCount} 零件 · {model.stepsCount} 步骤
              {model.estQuickMinutes ? ` · 快速体验约 ${model.estQuickMinutes} 分钟` : " · 预计时长待验证"}
            </span>
          </div>
          <p className="lm-muted" style={{ fontSize: 13, lineHeight: 1.7 }}>{model.sourceNote}</p>
          <p className="lm-meta">
            客观参数（编号/数量/水口位置）为验证数据；卡扣紧度、稳定性与难度评价需实物测试，不以数字资产推断。
          </p>
        </div>
      </Sheet>
    </div>
  );
}
