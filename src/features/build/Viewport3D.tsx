"use client";

/**
 * ============================================================
 * 3D 装配视口（React Three Fiber 真实渲染层）—— M2 接入
 * ============================================================
 * 替换原「定位色块」空壳：状态机 / 控制条 / 抽屉完全复用，
 * 本组件只负责 viewport 区域的三维呈现（对应 Workbench 注释预留位）。
 *
 * 坐标映射约定：
 *   Part.position.x/y 为视口百分比（0–100），映射到世界坐标：
 *     worldX = (x - 50) / 50 * SCALE_X
 *     worldY = (50 - y) / 50 * SCALE_Y   （屏幕 y 向下，世界 y 向上）
 *     worldZ = position.z ?? 0           （三维资产深度，正值朝前）
 *   Part.size.w/h（px）÷ SIZE_DIV 得到零件截面尺寸，厚度按比例派生。
 *   M5-B 真资产接入后：命中 realAssets.REAL_ASSET_URL 的型号渲染 GLB 真网格，
 *   未命中的型号（lm02/lm03）仍走 PartMesh 内的 RoundedBox 色块；
 *   编号/水口/装配状态逻辑两路共用，未改。
 *   （SCALE_X/SCALE_Y/SIZE_DIV/EXPLODE_Z 常量随消费方位于 PartMesh.tsx）
 *
 * 已实现的规范点（§06.4）：
 *   - 零件飞入装配动画（幽灵 → 实装），时间轴回退时反向飞出
 *   - 幽灵态呼吸脉冲预览当前步骤待装零件
 *   - 点击零件高亮 + 标注真实编号；水口标记（橙色徽标 + 3D 定位点）
 *     —— 标注 DOM 为自研投影层（LabelLayer），不用 drei Html，
 *        原因与实现见下方「自研 3D 标注层」注释
 *   - 爆炸视图：以场景中心外扩（z 轴额外分离，体现三维层次）
 *   - OrbitControls 旋转/缩放/平移（双指拖动=平移视角，捏合=缩放；
 *     鼠标单键拖=旋转、中键拖=平移）；点击空白取消选中
 *   - prefers-reduced-motion：关闭飞入动画与脉冲，状态直接切换
 *   - 离屏不加载外部 HDR/字体等资源，弱网可用（灯光全程序化）
 *
 * ---------- 自研 3D 标注层（替代 drei Html）----------
 * 为什么不用 drei 的 Html：它内部用 ReactDOM.createRoot 为每条标注建一棵
 * 独立 React 树，其卸载/重建走同步 root.unmount()。在 React 19 + StrictMode
 * （App Router 默认开启）下，初次挂载的双调用与画布高频状态切换都会让这次
 * 同步卸载撞上正在进行的渲染，控制台抛出：
 *   "Attempted to synchronously unmount a root while React was already rendering"
 * 自研方案彻底绕开该问题：
 *   - 标注 DOM 由 Canvas 外的 <LabelLayer/> 一次渲染（普通 div，无独立 root）；
 *   - Canvas 内的 PartMesh 通过 bridge（partId → DOM 句柄）在 useFrame 里
 *     把零件锚点的世界坐标投影成屏幕坐标，直写 transform / visibility；
 *   - 零 React 渲染参与高频交互，同时省去 drei Html 每帧的 zIndex 深度计算。
 *
 * 2026-10 模块化重构拆分导览（本文件只保留场景组装）：
 * - labelBridge.ts            —— 标注桥类型 + syncAnchor 投影（跨 Canvas 边界共享件）
 * - usePrefersReducedMotion.ts —— 系统「减少动态效果」偏好 hook
 * - PartMesh.tsx              —— 单个零件网格 + useFrame 动画核心（含坐标映射常量）
 * - SceneFit.tsx              —— 窄屏自适应整体缩放
 * - LabelLayer.tsx            —— Canvas 外标注 DOM 层
 * 所有文件仍在同一 dynamic chunk 内相互静态 import，懒加载语义不变。
 *
 * M5-A 全板件总览（2026-10 新增模块）：
 * - partGeometry.ts           —— 零件世界尺寸共享公式（PartMesh 与布局同源）
 * - overviewLayout.ts         —— 平铺布局纯函数（按 runner 分组货架式排布）
 * - ViewportModeRig.tsx       —— 按 viewMode 每帧适配 OrbitControls/相机取景/阴影
 * 总览为纯视口态（zustand viewMode），本组件不订阅——零件平铺动画在
 * PartMesh 的 useFrame 内读快照完成，相机适配在 ViewportModeRig，零重渲染。
 */
import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { Canvas, useThree } from "@react-three/fiber";
import { ContactShadows, OrbitControls } from "@react-three/drei";
import type { Part } from "@/lib/types";
import LabelLayer from "./LabelLayer";
import PartMesh from "./PartMesh";
import SceneFit from "./SceneFit";
import ViewportModeRig from "./ViewportModeRig";
import usePrefersReducedMotion from "./usePrefersReducedMotion";
import { computeOverviewLayout } from "./overviewLayout";
import { useWorkbenchView } from "./workbenchStore";
import { type LabelEntry } from "./labelBridge";
import { REAL_ASSET_URL, glbNodeName, usePartAssets, type PartAssetMap } from "./realAssets";
import styles from "./workbench.module.css";

/* ---------- 场景 ---------- */
interface Viewport3DProps {
  /** 型号 id：命中 REAL_ASSET_URL 则渲染真 GLB 分件，否则回退色块 */
  modelId: string;
  parts: Part[];
  installedIds: Set<string>;
  ghostIds: Set<string>;
}

/** 色块型号的共享空索引（模块级常量，避免每次渲染新建对象） */
const NO_ASSETS: PartAssetMap = {};

/**
 * 抽屉拖动期停渲染（2026-12-07 性能专项根因修复）：
 * 拖动期间 3D 画面本身不变，但 R3F 是常驻渲染循环——234 个零件网格的
 * useFrame + ContactShadows 每帧 5 个额外 pass 会把主线程占满，导致抽屉
 * 跟手就掉帧。这里直接订阅 workbenchStore（**不经过 React 渲染**）：
 *   拖动开始 → frameloop 切 "never"（R3F 下一帧发现 repeat=0 即停掉 rAF）；
 *   松手     → 切回 "always" 并主动 invalidate 一帧把画面接上
 *              （setFrameloop 自己不会重启循环，必须补一次 invalidate）。
 * 副作用说明：R3F 的 setFrameloop 会把 clock.elapsedTime 归零，幽灵件的
 * 呼吸脉冲相位会重置——只影响脉冲起始相位，不改任何装配/选中状态。
 */
function DrawerDragRenderGate() {
  const setFrameloop = useThree((s) => s.setFrameloop);
  const invalidate = useThree((s) => s.invalidate);
  useEffect(() => {
    const apply = (dragging: boolean) => {
      setFrameloop(dragging ? "never" : "always");
      if (!dragging) invalidate();
    };
    apply(useWorkbenchView.getState().drawerDragging);
    const unsubscribe = useWorkbenchView.subscribe((state, prev) => {
      if (state.drawerDragging !== prev.drawerDragging) apply(state.drawerDragging);
    });
    return () => {
      unsubscribe();
      setFrameloop("always");
      invalidate();
    };
  }, [setFrameloop, invalidate]);
  return null;
}

/**
 * 入口只做一件事：按型号决定走真资产还是色块。
 * 真资产用 Suspense 包一层，**fallback 就是色块版场景**——GLB（4.3 MB）
 * 下载期间用户先看到熟悉的色块摆好位置，加载完原地换成真网格，
 * 不需要额外的骨架屏，也不会出现空白视口。
 */
export default function Viewport3D(props: Viewport3DProps) {
  const url = REAL_ASSET_URL[props.modelId];
  if (!url) return <Scene {...props} assets={NO_ASSETS} />;
  return (
    <Suspense fallback={<Scene {...props} loading assets={NO_ASSETS} />}>
      <AssetScene {...props} url={url} />
    </Suspense>
  );
}

/** 挂起在此处取 GLB（useGLTF 在 Canvas 外调用，几何建好后作为 props 传入场景） */
function AssetScene({ url, ...rest }: Viewport3DProps & { url: string }) {
  const assets = usePartAssets(url);
  return <Scene {...rest} assets={assets} />;
}

function Scene({ parts, installedIds, ghostIds, assets, loading }: Viewport3DProps & { assets: PartAssetMap; loading?: boolean }) {
  const [ready, setReady] = useState(false);
  const reducedMotion = usePrefersReducedMotion();
  /** 标注桥：Canvas 内（useFrame 写入方）与 Canvas 外（LabelLayer 注册方）共享 */
  const bridge = useRef<Map<string, LabelEntry>>(new Map());
  /** 总览平铺布局：纯计算，仅随 parts 变化重算（lm01 = 11 件 3 组） */
  const layout = useMemo(() => computeOverviewLayout(parts), [parts]);
  /** 接地阴影包装层：ViewportModeRig 在总览模式下命令式隐藏 */
  const shadowGroup = useRef<THREE.Group>(null);

  return (
    <div className={styles.canvasBox}>
      <Canvas
        onCreated={() => setReady(true)}
        dpr={[1, 2]}
        camera={{ position: [0, 0.2, 8.8], fov: 40 }}
        onPointerMissed={() => useWorkbenchView.getState().select(null)}
      >
        {/* 程序化灯光：不加载外部 HDR，弱网/离线可用 */}
        <hemisphereLight args={["#ffffff", "#c6d0de", 1.0]} />
        <directionalLight position={[4.5, 6, 6]} intensity={1.15} />
        <directionalLight position={[-5, 2.5, -4]} intensity={0.35} />

        <SceneFit>
          {parts.map((p) => {
            const installed = installedIds.has(p.id);
            return (
              <PartMesh
                key={p.id}
                part={p}
                installed={installed}
                ghost={!installed && ghostIds.has(p.id)}
                reducedMotion={reducedMotion}
                bridge={bridge}
                tile={layout.posById[p.id]}
                asset={assets[glbNodeName(p)]}
              />
            );
          })}

          {/* 接地软阴影：增强「摆在台面上」的空间感（随场景同步缩放；
              包装 group 供 Rig 在总览下整体隐藏——平铺面远大于阴影平面）。
              y=-2.12 来自真资产 manifest 的整机包围盒：脚底 y=-2.05，
              留 0.07 间隙防鞋底与阴影面相交被切；旧值 -3.05 比脚低整整
              1 个单位，整机看着像悬在阴影上方。 */}
          <group ref={shadowGroup}>
            <ContactShadows position={[0, -2.12, 0]} opacity={0.32} scale={13} blur={2.4} far={3.4} resolution={512} color="#3a465c" frames={reducedMotion ? 1 : Infinity} />
          </group>
        </SceneFit>

        {/* 装配态控制基线（总览态参数由 ViewportModeRig 每帧覆盖，双写一致）。
            平移两种模式都开，且鼠标/触屏手感对齐：
              触屏 单指=旋转、双指=平移(+捏合缩放)
              鼠标 左键=旋转、**中键(按住滚轮)拖动=平移**、右键=平移、滚轮=缩放
            ⚠ OrbitControls 的 MIDDLE 默认是 DOLLY（按住推拉缩放），不改成 PAN
              就得不到「按住滚轮拖视角」；滚轮缩放走 enableZoom，与 MIDDLE 无关。 */}
        <OrbitControls
          makeDefault
          enablePan
          mouseButtons={{ LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.PAN, RIGHT: THREE.MOUSE.PAN }}
          enableDamping
          dampingFactor={0.08}
          minDistance={4.5}
          maxDistance={13}
          maxPolarAngle={Math.PI * 0.62}
          target={[0, 0.15, 0]}
        />

        {/* M5-A：视口模式适配（控制参数切换 + 总览固定观察距离 + 阴影显隐） */}
        <ViewportModeRig reducedMotion={reducedMotion} shadowGroup={shadowGroup} />

        {/* 抽屉拖动期间停渲染（零 React 重渲染的 store 订阅） */}
        <DrawerDragRenderGate />
      </Canvas>

      {/* 3D 标注层：普通 DOM，位置由 useFrame 投影直写（替代 drei Html） */}
      <LabelLayer parts={parts} bridge={bridge} />

      {/* 操作提示（读屏隐藏，桌面/触屏均适用） */}
      <div className={styles.hint3d} role="status">
        {loading || !ready ? "正在加载模型…" : "拖动旋转 · 双指或滚轮缩放 · 点击零件查看详情"}
      </div>
    </div>
  );
}
