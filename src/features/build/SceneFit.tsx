"use client";

/**
 * 窄屏自适应：按视口宽高比整体缩放场景。
 * 2026-10 模块化重构自 Viewport3D.tsx 拆出，语句逐字迁移。
 * 纯场景内组件：包住零件与接地阴影，随画布尺寸每帧阻尼缩放。
 * M5-A：总览模式下恒为 1 不缩放——平铺布局的窄屏取景由相机距离
 * 承担（ViewportModeRig 的 fit 公式含 aspect），场景再缩会与取景重复。
 */
import { useRef, type ReactNode } from "react";
import * as THREE from "three";
import { useFrame } from "@react-three/fiber";
import { useWorkbenchView } from "./workbenchStore";

/* 窄屏自适应：按视口宽高比整体缩放场景
   移动端竖屏可视宽度窄（底座等宽零件会溢出画面），
   以宽高比派生缩放系数，桌面宽屏保持 1 不缩放。
   公式中 6.5/4.8 是对装配场景包围盒宽度的经验值。 */
export default function SceneFit({ children }: { children: ReactNode }) {
  const ref = useRef<THREE.Group>(null);
  useFrame((state, dt) => {
    if (!ref.current) return;
    const aspect = state.size.width / Math.max(state.size.height, 1);
    // 总览模式恒 1（取景交给 ViewportModeRig 的相机 fit，避免双重缩放）
    const target =
      useWorkbenchView.getState().viewMode === "overview"
        ? 1
        : Math.min(1, (6.5 * aspect) / 4.8);
    ref.current.scale.setScalar(THREE.MathUtils.damp(ref.current.scale.x, target, 8, dt));
  });
  return (
    /* 组原点必须在 0：真资产导出的 position 已把模型包围盒中心落在 CENTER_Y=0.15
       （对齐 OrbitControls target），这里再抬 0.15 就成了双重偏移、整机比瞄准点高。
       旧手填 mock 的中心在 0，靠这个抬升对齐——那条补偿已随真资产接入作废。 */
    <group ref={ref} position={[0, 0, 0]}>
      {children}
    </group>
  );
}
