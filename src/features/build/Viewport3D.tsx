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
 *   正式 glTF 资产接入后，仅需把 PartMesh 内的 RoundedBox 换成
 *   useGLTF 加载的网格（编号/水口/装配状态逻辑不变）。
 *   （SCALE_X/SCALE_Y/SIZE_DIV/EXPLODE_Z 常量随消费方位于 PartMesh.tsx）
 *
 * 已实现的规范点（§06.4）：
 *   - 零件飞入装配动画（幽灵 → 实装），时间轴回退时反向飞出
 *   - 幽灵态呼吸脉冲预览当前步骤待装零件
 *   - 点击零件高亮 + 标注真实编号；水口标记（橙色徽标 + 3D 定位点）
 *     —— 标注 DOM 为自研投影层（LabelLayer），不用 drei Html，
 *        原因与实现见下方「自研 3D 标注层」注释
 *   - 爆炸视图：以场景中心外扩（z 轴额外分离，体现三维层次）
 *   - OrbitControls 旋转/缩放（禁平移，防迷失）；点击空白取消选中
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
import { useMemo, useRef } from "react";
import * as THREE from "three";
import { Canvas } from "@react-three/fiber";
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
import styles from "./workbench.module.css";

/* ---------- 场景 ---------- */
interface Viewport3DProps {
  parts: Part[];
  installedIds: Set<string>;
  ghostIds: Set<string>;
}

export default function Viewport3D({ parts, installedIds, ghostIds }: Viewport3DProps) {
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
              />
            );
          })}

          {/* 接地软阴影：增强「摆在台面上」的空间感（随场景同步缩放；
              包装 group 供 Rig 在总览下整体隐藏——平铺面远大于阴影平面） */}
          <group ref={shadowGroup}>
            <ContactShadows position={[0, -3.05, 0]} opacity={0.32} scale={13} blur={2.4} far={3.4} resolution={512} color="#3a465c" frames={reducedMotion ? 1 : Infinity} />
          </group>
        </SceneFit>

        {/* 装配态控制基线（总览态参数由 ViewportModeRig 每帧覆盖，双写一致） */}
        <OrbitControls
          makeDefault
          enablePan={false}
          enableDamping
          dampingFactor={0.08}
          minDistance={4.5}
          maxDistance={13}
          maxPolarAngle={Math.PI * 0.62}
          target={[0, 0.15, 0]}
        />

        {/* M5-A：视口模式适配（控制参数切换 + 总览取景过渡 + 阴影显隐） */}
        <ViewportModeRig extent={layout.extent} reducedMotion={reducedMotion} shadowGroup={shadowGroup} />
      </Canvas>

      {/* 3D 标注层：普通 DOM，位置由 useFrame 投影直写（替代 drei Html） */}
      <LabelLayer parts={parts} bridge={bridge} />

      {/* 操作提示（读屏隐藏，桌面/触屏均适用） */}
      <div className={styles.hint3d} aria-hidden>
        拖动旋转 · 双指/滚轮缩放 · 点击零件查看编号与水口
      </div>
    </div>
  );
}
