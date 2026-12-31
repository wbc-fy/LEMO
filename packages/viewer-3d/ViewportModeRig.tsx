"use client";

/**
 * ============================================================
 *  视口模式适配层（M5-A）：按 viewMode 每帧适配相机控制与场景
 * ============================================================
 * 为什么存在：
 *   总览模式需要与装配模式不同的 OrbitControls 参数（放宽近远距离/放宽
 *   俯仰角）与一次性的相机取景过渡。平移两种模式都开（双指拖动看视角），
 *   故不在本组件切换，由 Viewport3D 的 JSX 一次性设定。若走 React props
 *   条件化会让 Viewport3D 订阅 viewMode 而整树重渲染，破坏 PartMesh
 *   "零订阅、useFrame 读快照"的纪律——故集中到本组件每帧命令式直写。
 * 职责：
 *   ① OrbitControls 参数随 viewMode 切换（幂等直写）；
 *   ② 进入总览时把相机距离阻尼过渡到固定观察距离 OVERVIEW_DIST（限时窗口，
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

/* ---------- 控制参数（装配态数值 = Viewport3D 的 OrbitControls JSX 基线，双写一致）
   enablePan 不在此列：两种模式都开（双指拖动平移视角），由 JSX 一次性设定 ---------- */
const ASSEMBLY = {
  minDistance: 4.5,
  maxDistance: 13,
  maxPolarAngle: Math.PI * 0.62,
};
const OVERVIEW = {
  /** 近距下限放宽：可凑近观察单个零件细节（装配态 4.5 看不清小件） */
  minDistance: 1.8,
  /** 远距上限：总览不整屏 fit，全貌靠用户自己拖/缩着看，故留足手动拉远余量 */
  maxDistance: 26,
  /** 俯仰放宽到 153°：支持接近平视底部观察（装配态防迷失限制 111.6°） */
  maxPolarAngle: Math.PI * 0.85,
};
/**
 * 总览取景距离：**固定值，不按布局包围盒反推**。
 * 原实现是 fit-all（把 extent 算进取景距离），234 件平铺后 extent 高达数十
 * 单位，fit-all 会把每个零件缩成几个像素、等于什么都看不见。
 * 产品定版为「不整屏塞满，让用户自己拖着看」——只给一个能看清单件的固定距离，
 * 平移/缩放交给用户（OVERVIEW.enablePan 已开）。要改观感只动这个数。
 */
const OVERVIEW_DIST = 9;
/** 距离过渡阻尼（与 PartMesh 各动画的 damp 风格同构） */
const FIT_DAMP = 4;
/** 过渡窗口时长（秒）：超时后不再干预相机，交还用户自由轨道 */
const TRANSITION_S = 1.6;

/** OrbitControls 实例的结构化视角（避免引入 three-stdlib 类型依赖） */
interface OrbitLike {
  minDistance: number;
  maxDistance: number;
  maxPolarAngle: number;
  target: THREE.Vector3;
  update: () => void;
}

interface ViewportModeRigProps {
  /** 系统「减少动态效果」偏好：过渡直接吸附 */
  reducedMotion: boolean;
  /** 接地阴影包装层：总览模式下隐藏 */
  shadowGroup: RefObject<THREE.Group | null>;
}

export default function ViewportModeRig({ reducedMotion, shadowGroup }: ViewportModeRigProps) {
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

    /* ---- 控制参数切换：每帧幂等直写（数值赋值零开销） ---- */
    const p = overview ? OVERVIEW : ASSEMBLY;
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

    /* ---- 相机取景：沿当前视线方向把距离阻尼到固定观察距离 ---- */
    const camera = state.camera as THREE.PerspectiveCamera;
    const target = controls.target;
    const goal = THREE.MathUtils.clamp(OVERVIEW_DIST, OVERVIEW.minDistance + 0.2, OVERVIEW.maxDistance);

    const dir = camera.position.clone().sub(target);
    const dist = dir.length() || 1;
    dir.divideScalar(dist);
    const next = reducedMotion ? goal : THREE.MathUtils.damp(dist, goal, FIT_DAMP, dt);
    camera.position.copy(target).addScaledVector(dir, next);
    controls.update();
  });

  return null;
}
