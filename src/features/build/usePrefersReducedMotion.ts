/**
 * 系统「减少动态效果」偏好 hook（规范可用性达标项）。
 * 2026-10 模块化重构自 Viewport3D.tsx 拆出，语句逐字迁移。
 * 消费方：Viewport3D（关闭飞入动画/脉冲/阴影逐帧重算，状态直接切换）。
 */
import { useEffect, useState } from "react";

/** 尊重系统「减少动态效果」偏好（规范可用性达标项） */
export default function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    setReduced(mq.matches);
    const onChange = () => setReduced(mq.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);
  return reduced;
}
