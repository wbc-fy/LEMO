"use client";

/**
 * ============================================================
 *  视口模式适配层（M5-A）：按 viewMode 每帧适配相机控制与场景
 * ============================================================
 * 为什么存在：
 *   总览模式需要与装配模式不同的 OrbitControls 参数（开平移/放宽
 *   近远距离/放宽俯仰角）与一次性的相机取景过渡。若走 React props
 *   条件化会让 Viewport3D 订阅 viewMode 而整树重渲染，破坏 PartMesh
 *   "零订阅、useFrame 读快照"的纪律——故集中到本组件每帧命令式直写。
 * 职责：
 *   ① OrbitControls 参数随 viewMode 切换（幂等直写）；
 *   ② 进入总览时把相机距离阻尼过渡到布局包围盒的取景距离（限时窗口，
 *      超时放手交还用户自由操作；reducedMotion 直接吸附）；
 *   ③ 接地阴影随总览隐藏（平铺面远大于阴影平面，位置穿帮）。
 * 不管什么：
 *   不管零件位置动画（PartMesh 的 layoutCur）与场景缩放（SceneFit）；
 *   不管 target 迁移——两种模式的轨道中心同为 SceneFit 组心 [0, 0.15, 0]。
 */
import { useRef, type RefObject } from "react";
import * as THREE from "three";
import { useFrame } from "@react-three/fiber";
import { useWorkbenchView } from "./workbenchStore";

/* ---------- 控制参数（装配态数值 = Viewport3D 的 OrbitControls JSX 基线，双写一致） ---------- */
const ASSEMBLY = {
  minDistance: 4.5,
  maxDistance: 13,
  maxPolarAngle: Math.PI * 0.62,
  enablePan: false,
};
const OVERVIEW = {
  /** 近距下限放宽：可凑近观察单个零件细节（装配态 4.5 看不清小件） */
  minDistance: 1.8,
  /** 远距上限放宽：容纳平铺布局的整体取景（lm01 布局 extent≈13.5 高，
   *  窄竖屏按高度反推的取景距离 ≈22，26 的上限留有手动拉远余量） */
  maxDistance: 26,
  /** 俯仰放宽到 153°：支持接近平视底部观察（装配态防迷失限制 111.6°） */
  maxPolarAngle: Math.PI * 0.85,
  enablePan: true,
};
/** 取景留白系数：包围盒外扩 18%，零件不贴画面边缘 */
const FIT_MARGIN = 1.18;
/** 距离过渡阻尼（与 PartMesh 各动画的 damp 风格同构） */
const FIT_DAMP = 4;
/** 过渡窗口时长（秒）：超时后不再干预相机，交还用户自由轨道 */
const TRANSITION_S = 1.6;

/** OrbitControls 实例的结构化视角（避免引入 three-stdlib 类型依赖） */
interface OrbitLike {
  enablePan: boolean;
  minDistance: number;
  maxDistance: number;
  maxPolarAngle: number;
  target: THREE.Vector3;
  update: () => void;
}

interface ViewportModeRigProps {
  /** 总览平铺布局包围盒（overviewLayout 计算），用于相机 fit 取景 */
  extent: { width: number; height: number };
  /** 系统「减少动态效果」偏好：过渡直接吸附 */
  reducedMotion: boolean;
  /** 接地阴影包装层：总览模式下隐藏 */
  shadowGroup: RefObject<THREE.Group | null>;
}

export default function ViewportModeRig({ extent, reducedMotion, shadowGroup }: ViewportModeRigProps) {
  /** 上一帧的模式（检测切换瞬间，启动过渡窗口） */
  const prevOverview = useRef(false);
  /** 剩余过渡时间（秒）：>0 期间每帧把相机距离拉向取景距离 */
  const transition = useRef(0);

  useFrame((state, dt) => {
    const st = useWorkbenchView.getState();
    const overview = st.viewMode === "overview";

    /* ---- 阴影显隐：平铺面远大于阴影平面（scale 13），总览下隐藏防穿帮 ---- */
    if (shadowGroup.current) shadowGroup.current.visible = !overview;

    const controls = state.controls as unknown as OrbitLike | null;
    if (!controls) return;

    /* ---- 控制参数切换：每帧幂等直写（布尔/数值赋值零开销） ---- */
    const p = overview ? OVERVIEW : ASSEMBLY;
    controls.enablePan = p.enablePan;
    controls.minDistance = p.minDistance;
    controls.maxDistance = p.maxDistance;
    controls.maxPolarAngle = p.maxPolarAngle;

    /* ---- 模式切换检测：进入总览启动过渡窗口；返回装配交给 distance clamp ---- */
    if (overview !== prevOverview.current) {
      prevOverview.current = overview;
      transition.current = overview && !reducedMotion ? TRANSITION_S : 0;
      // reducedMotion：直接把相机吸附到取景距离（下方一帧完成）
    }
    if (!overview || (transition.current <= 0 && !reducedMotion)) return;
    if (!reducedMotion) transition.current = Math.max(0, transition.current - dt);

    /* ---- 相机取景：沿当前视线方向把距离阻尼到"包围盒恰好入画" ---- */
    const camera = state.camera as THREE.PerspectiveCamera;
    const target = controls.target;
    const aspect = state.size.width / Math.max(state.size.height, 1);
    const tanHalf = Math.tan((camera.fov * Math.PI) / 180 / 2);
    // 可视半高 = d·tan(fov/2)、可视半宽 = d·tan(fov/2)·aspect → 取两者较大距离
    const fitDist = Math.max(
      ((extent.height / 2) * FIT_MARGIN) / tanHalf,
      ((extent.width / 2) * FIT_MARGIN) / (tanHalf * aspect),
    );
    const goal = THREE.MathUtils.clamp(fitDist, OVERVIEW.minDistance + 0.2, OVERVIEW.maxDistance);

    const dir = camera.position.clone().sub(target);
    const dist = dir.length() || 1;
    dir.divideScalar(dist);
    const next = reducedMotion ? goal : THREE.MathUtils.damp(dist, goal, FIT_DAMP, dt);
    camera.position.copy(target).addScaledVector(dir, next);
    controls.update();
  });

  return null;
}
