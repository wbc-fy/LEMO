"use client";

/**
 * ============================================================
 * 单个零件网格 + useFrame 动画核心（3D 视口的性能关键点）
 * ============================================================
 * 为什么存在：
 *   零件的飞入装配/幽灵脉冲/选中发光/爆炸外扩全部是每帧动画，
 *   集中在此组件的 useFrame 内命令式驱动 three 对象，避免每帧
 *   触发 React 渲染。2026-10 模块化重构自 Viewport3D.tsx 拆出。
 * 不管什么：
 *   不管标注 DOM 的渲染（LabelLayer）与投影写入实现（labelBridge）；
 *   不管场景组装（Canvas/灯光/控制器在 Viewport3D）；
 *   不管平铺布局坐标的计算（overviewLayout.ts，本组件只消费 tile prop）。
 * 坐标映射常量随消费方归位本文件，公式约定与 Viewport3D.tsx 头注一致；
 *   尺寸换算（SIZE_DIV 一族）M5-A 提取至 partGeometry.ts 与总览布局共享。
 * M5-A 总览模式：
 *   viewMode==="overview" 时零件从装配位阻尼过渡到平铺位（layoutCur
 *   混合系数，与 appear/fly/explodeCur 同构），全部零件可见、实色展示，
 *   爆炸系数不生效（平铺位与爆炸语义互斥，store 进入总览时已强制关闭）。
 * 零件改色（2026-10-29）：
 *   色值取 partColors store 的 colorById 快照（同 selected/hovered 一条路，
 *   零重渲染）；真资产走 applyPartColor 整件覆盖子材质，色块回退改材质自身
 *   color。与既有动画不打架——改色只动 color，脉冲/淡入/发光动的是
 *   opacity 与 emissiveIntensity。
 */
import type { partWorldSize as size } from "./partGeometry";
import type { partVisibilityTarget as visibilityTarget } from "./partVisibility";
import { useMemo, useRef } from "react";
import * as THREE from "three";
import { useFrame, type ThreeEvent } from "@react-three/fiber";
import { RoundedBox } from "@react-three/drei";
import type { Part } from "@lemo/api-client/domain";
import { EXPLODE_FACTOR, useWorkbenchView } from "./workbenchStore";
import { syncAnchor, type LabelBridge } from "./labelBridge";
import { applyPartColor, type PartAsset } from "./realAssets";

/* ---------- 坐标映射常量（可按视觉效果调参） ---------- */
const SCALE_X = 3.1;
const SCALE_Y = 3.3;
/** 爆炸视图时 z 轴的额外分离系数（比 x/y 更强，突出三维层次） */
const EXPLODE_Z = EXPLODE_FACTOR + 0.5;

const easeOutCubic = (t: number) => 1 - Math.pow(1 - t, 3);

/** 改色落笔的目标：真资产（一张零件可能有多份子材质）或色块那一份标准材质 */
type PaintTarget = PartAsset | THREE.MeshStandardMaterial | null;

/* ---------- 单个零件网格 ---------- */
export interface PartMeshProps {
  part: Part;
  installed: boolean;
  ghost: boolean;
  reducedMotion: boolean;
  /** 标注桥：useFrame 里把零件锚点投影写入 Canvas 外的标注 DOM */
  bridge: LabelBridge;
  /** 总览平铺位（overviewLayout 计算；缺省时总览回退装配位，lm03 空包不进总览） */
  tile?: [number, number, number];
  /** 真 3D 资产（M5-B）：有则渲染 GLB 网格，无则回退 RoundedBox 色块。
   *  材质由 realAssets 逐件克隆，本组件直接改它的 opacity/emissive 做动画 */
  asset?: PartAsset;
}

export function createPartMesh(
  partWorldSize: (part: Part) => ReturnType<typeof size>,
  partVisibilityTarget: typeof visibilityTarget,
  readColor: (partId: string) => string | null,
) {
  return function PartMesh({ part, installed, ghost, reducedMotion, bridge, tile, asset }: PartMeshProps) {
    const group = useRef<THREE.Group>(null);
    const mat = useRef<THREE.MeshStandardMaterial>(null);
    /** 水口定位球组：显隐由 useFrame 命令式切 three 的 visible（不经 React） */
    const gateGroup = useRef<THREE.Group>(null);
    /** 可见度 0→1：隐藏↔显示 的淡入淡出驱动源 */
    const appear = useRef(installed || ghost ? 1 : 0);
    /** 飞入进度 0→1：1=位于装配位；隐藏态零件实装时从入场偏移飞入，
     *  幽灵→实装时已为 1（幽灵本就在装配位预览），不产生跳变 */
    const fly = useRef(installed || ghost ? 1 : 0);
    /** 爆炸系数平滑过渡 */
    const explodeCur = useRef(1);
    /** 布局过渡系数 0→1：0=装配位、1=总览平铺位（M5-A，与 appear/fly 同构阻尼） */
    const layoutCur = useRef(0);
    /** 改色落笔记录：记住"上一次是把哪个颜色涂在哪个材质对象上"。
     *  比对对象身份而不只比色值——色块↔真资产切换、资产索引重建都会换掉
     *  材质对象，那时即使色值没变也必须重涂（否则新材质是出厂色）。 */
    const paint = useRef<{ target: PaintTarget; color: string | null }>({ target: null, color: null });

    /* 注意：selected / hovered / explode / showGates 一律不在这里订阅。
       高频交互态全部在 useFrame 里用 useWorkbenchView.getState() 读快照，
       本组件只在步骤推进（installed/ghost 变化）时才重渲染 —— 点选/悬停/
       开关切换零重渲染，既保住帧率，也从源头杜绝 Html 内部 root 的卸载竞态。 */

    /* 尺寸与基准位置（不随帧变化，memo 一次）：
       w/h/d/radius 走 partGeometry 共享公式（总览布局同源），
       x/y/z 为装配位映射（百分比 → 世界坐标），tile 为总览平铺位。 */
    const geo = useMemo(() => {
      const size = partWorldSize(part);
      return {
        ...size,
        x: ((part.position.x - 50) / 50) * SCALE_X,
        y: ((50 - part.position.y) / 50) * SCALE_Y,
        z: part.position.z ?? 0,
        tileX: tile?.[0] ?? 0,
        tileY: tile?.[1] ?? 0,
        tileZ: tile?.[2] ?? 0,
      };
    }, [part, tile]);

    /* 水口定位点：沿零件顶边均匀分布（精确坐标由三维资产提供后替换） */
    const gateDots = useMemo(() => {
      const n = part.gates?.length ?? 0;
      return Array.from({ length: n }, (_, i) => ({
        id: part.gates[i].id,
        x: (i - (n - 1) / 2) * Math.min(0.34, (geo.w * 0.8) / Math.max(n, 1)),
        y: geo.h / 2 - 0.06,
        z: geo.d / 2 + 0.03,
      }));
    }, [part, geo]);

    useFrame((state, dt) => {
      const g = group.current;
      if (!g) return;

      /* --- 交互态命令式同步：读 zustand 快照，直写 DOM / three 对象，零 React 渲染。
             点选/悬停/水口开关/爆炸等高频状态一律不订阅（见组件头部说明）。 --- */
      const st = useWorkbenchView.getState();
      const selected = st.selectedPartId === part.id;
      const hovered = st.hoveredPartId === part.id;
      /* 总览模式（M5-A）：全部零件可见并平铺，水口徽标不再绑定 installed
         （盒内零件未装也要能看到水口数量——这正是"预览盒内所有东西"的意义） */
      const overview = st.viewMode === "overview";
      const showGateBadge = st.showGates && (installed || overview) && gateDots.length > 0;
      if (gateGroup.current) gateGroup.current.visible = showGateBadge;

      /* --- 零件改色：覆盖表同样读快照（高频态不进 props）。只在"色值变了"
             或"材质对象换了"时落笔，每帧成本是一次对象比较。
             放在 partVisible 早退之前——隐藏零件也要先把色涂好，
             实装现身那一帧才不会闪一下出厂色。 --- */
      const color = readColor(part.id);
      const target: PaintTarget = asset ?? mat.current;
      if (paint.current.target !== target || paint.current.color !== color) {
        paint.current = { target, color };
        if (asset) applyPartColor(asset, color);
        else if (mat.current) mat.current.color.set(color ?? part.color ?? "#93c5fd");
      }

      /* --- 可见度 / 飞入进度 / 布局过渡 ---
             离场瞬隐（2026-10-24 用户定版）：回退卸装（含越过的幽灵件、退出总览）
             不做任何离场动画，目标为隐即直接消失——此前试过"原地消散"淡出，
             用户明确只要直接消失；出场（0→1）仍保留淡入 + 飞入。 */
      const visibility = partVisibilityTarget({ installed, ghost, overview, reducedMotion });
      const appearTarget = visibility.appear;
      const layoutTarget = visibility.layout;
      if (reducedMotion) {
        /* 减弱动效只跳过过渡，不能把“应显示”的零件也设成 0。
           2026-12-07 真机/WebView 复盘：Android“移除动画”会把
           prefers-reduced-motion 置为 reduce，旧分支把 appear 直接归零，
           导致预拼装工作台整场空白（零件 group.visible=false，但仍占位）。
           正确语义：目标可见 → 直接 1；目标隐藏 → 直接 0。 */
        appear.current = appearTarget;
        fly.current = visibility.fly;
        layoutCur.current = layoutTarget;
      } else if (appearTarget === 0) {
        appear.current = 0;
        fly.current = 0;
        layoutCur.current = layoutTarget;
      } else {
        appear.current = THREE.MathUtils.damp(appear.current, visibility.fly, 7, dt);
        fly.current = THREE.MathUtils.damp(fly.current, visibility.fly, 6, dt);
        layoutCur.current = THREE.MathUtils.damp(layoutCur.current, layoutTarget, 5, dt);
        if (appear.current > 0.997) appear.current = 1;
        if (fly.current > 0.997) fly.current = 1;
        if (Math.abs(layoutCur.current - layoutTarget) < 0.003) layoutCur.current = layoutTarget;
      }
      const partVisible = appear.current > 0.004;
      g.visible = partVisible;

      /* --- 标注层桥接：零件锚点世界坐标 → 屏幕投影，直写 Canvas 外的标注 DOM。
             放在提前 return 之前——隐藏零件的标注也要同步复位。
             锚点偏移与原 drei Html 的 position 完全一致（标注在顶边上方、徽标在右上角）。 --- */
      const entry = bridge.current.get(part.id);
      if (entry) {
        const { width, height } = state.size;
        syncAnchor(entry.label, partVisible && selected, g, 0, geo.h / 2 + 0.32, 0, state.camera, width, height);
        syncAnchor(entry.badge, partVisible && showGateBadge, g, geo.w / 2 + 0.06, geo.h / 2 + 0.06, 0, state.camera, width, height);
      }

      if (!partVisible) return;

      /* --- 爆炸系数阻尼（总览下强制 1：平铺位与爆炸语义互斥） --- */
      const explodeOn = st.explode && !overview;
      explodeCur.current = reducedMotion
        ? (explodeOn ? EXPLODE_FACTOR : 1)
        : THREE.MathUtils.damp(explodeCur.current, explodeOn ? EXPLODE_FACTOR : 1, 8, dt);
      const ef = explodeCur.current;
      const zf = 1 + (ef - 1) * (EXPLODE_Z / EXPLODE_FACTOR);

      /* --- 位置：装配位（爆炸时外扩）与总览平铺位按 layoutCur 线性混合。
             飞入偏移随 (1-L) 衰减——总览下隐藏零件直接可见（fly 目标已为 1，
             e=1 偏移为零），双保险防平铺位叠加相机方向的飞入位移。 --- */
      const e = easeOutCubic(fly.current);
      const L = layoutCur.current;
      const inv = 1 - L;
      const homeX = geo.x * ef;
      const homeY = geo.y * ef;
      const homeZ = geo.z * zf;
      g.position.set(
        homeX + (geo.tileX - homeX) * L,
        homeY + (geo.tileY - homeY) * L + (1 - e) * 0.45 * inv,
        homeZ + (geo.tileZ - homeZ) * L + (1 - e) * 2.6 * inv,
      );

      /* --- 选中轻微放大 --- */
      const sc = selected ? 1.05 : 1;
      g.scale.setScalar(THREE.MathUtils.damp(g.scale.x, sc, 12, dt));

      /* --- 材质：幽灵脉冲 / 飞入淡入 / 选中与悬停发光。
             总览下不显示幽灵脉冲（!overview）：盒内全部零件一律实色展示，
             呼吸脉冲只服务装配模式的"当前步骤待装"语义 --- */
      const mats = asset ? asset.materials : mat.current ? [mat.current] : [];
      const emissiveTarget = selected ? 0.5 : hovered ? 0.22 : 0;
      for (const m of mats) {
        if (ghost && !installed && !overview) {
          m.transparent = true;
          m.opacity = reducedMotion ? 0.35 : 0.26 + 0.12 * Math.sin(state.clock.elapsedTime * 3.2);
          m.depthWrite = false;
        } else {
          m.opacity = Math.min(1, appear.current * 1.6);
          m.transparent = m.opacity < 0.995;
          /* 飞入淡入的半透明阶段关闭深度写入：透明材质写深度会错误遮挡
             其余零件（透明 + 深度写入的经典错误）；离场已瞬隐，仅此路径用到 */
          m.depthWrite = !m.transparent;
        }
        m.emissiveIntensity = THREE.MathUtils.damp(m.emissiveIntensity, emissiveTarget, 12, dt);
      }
    });

    const onClick = (ev: ThreeEvent<MouseEvent>) => {
      ev.stopPropagation();
      useWorkbenchView.getState().toggleSelect(part.id);
    };
    const onOver = (ev: ThreeEvent<PointerEvent>) => {
      ev.stopPropagation();
      useWorkbenchView.getState().setHovered(part.id);
      document.body.style.cursor = "pointer";
    };
    const onOut = () => {
      useWorkbenchView.getState().setHovered(null);
      document.body.style.cursor = "auto";
    };

    return (
      <group ref={group} onClick={onClick} onPointerOver={onOver} onPointerOut={onOut}>
        {asset ? (
          /* 真网格：节点已在 realAssets 里克隆并逐件配好独占材质；几何已烘到
             自身原点、节点为单位变换，挂在 group 原点即落装配位 */
          <primitive object={asset.object} />
        ) : (
          <RoundedBox args={[geo.w, geo.h, geo.d]} radius={geo.radius} smoothness={3}>
            <meshStandardMaterial
              ref={mat}
              color={part.color ?? "#93c5fd"}
              emissive="#2e65cf"
              emissiveIntensity={0}
              roughness={0.42}
              metalness={0.06}
            />
          </RoundedBox>
        )}

        {/* 水口 3D 定位点（橙色小球，对齐零件顶边）：常驻挂载，
            显隐由 useFrame 命令式切 gateGroup.visible（纯 three 对象）。
            数量徽标与选中标注的 DOM 在 Canvas 外的 LabelLayer 中（见 Viewport3D
            头注 "自研 3D 标注层"），本组件只负责经 bridge 写入投影坐标与显隐。 */}
        <group ref={gateGroup} visible={false}>
          {gateDots.map((g) => (
            <mesh key={g.id} position={[g.x, g.y, g.z]}>
              <sphereGeometry args={[0.045, 12, 12]} />
              <meshStandardMaterial color="#f59e0b" emissive="#b45309" emissiveIntensity={0.4} roughness={0.5} />
            </mesh>
          ))}
        </group>
      </group>
    );
  };
}
