"use client";

import { useEffect, useRef, useState } from "react";

/** 首页和改件共用方向阈值，顶部已无滚动空间时由手势或滚轮唤出。 */
export function usePullBar() {
  const [barShown, setBarShown] = useState(false);
  /* 程序化滚动（切 tab / 展开搜索后的复位）不该被方向判定当成用户手指，忽略一小段 */
  const suppressDirUntil = useRef(0);
  useEffect(() => {
    let lastY = window.scrollY || 0;
    let acc = 0;
    let startX = 0;
    let startY = 0;
    /* 方向判定阈值：小于它当抖动（惯性滚动末端的回弹会来回变向） */
    const DIR_EPS = 6;
    /* 顶部下拉 / 上滚阈值 */
    const PULL_EPS = 12;
    const WHEEL_EPS = 4;
    const onScroll = () => {
      const y = window.scrollY || 0;
      const dy = y - lastY;
      lastY = y;
      if (performance.now() < suppressDirUntil.current) return;
      /* 已经到顶：保持现状不判方向（否则顶部最后几像素会来回抖），唤出靠下面两条兜底 */
      if (y <= 0) return;
      acc += dy;
      if (Math.abs(acc) < DIR_EPS) return;
      /* 往回看（往下划）→ 拉出；继续看内容（往上划）→ 收回 */
      setBarShown(acc < 0);
      acc = 0;
    };
    /* 已经在最顶还往上滚：内容滚不动了，这时就是想看上面的东西 → 直接把条拉出来 */
    const onWheel = (e: WheelEvent) => {
      if ((window.scrollY || 0) > 0) return;
      if (e.deltaY < -WHEEL_EPS) setBarShown(true);
    };
    const onTouchStart = (e: TouchEvent) => {
      const t = e.touches[0];
      if (!t) return;
      startX = t.clientX;
      startY = t.clientY;
    };
    const onTouchMove = (e: TouchEvent) => {
      /* 页面还能滚就交给 scroll 判方向，这里只处理「已经到顶还往下拖」 */
      if ((window.scrollY || 0) > 0) return;
      const t = e.touches[0];
      if (!t) return;
      const dy = t.clientY - startY;
      const dx = Math.abs(t.clientX - startX);
      if (dy > PULL_EPS && dy > dx) {
        startY = t.clientY;
        setBarShown(true);
      }
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("wheel", onWheel, { passive: true });
    window.addEventListener("touchstart", onTouchStart, { passive: true });
    window.addEventListener("touchmove", onTouchMove, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("wheel", onWheel);
      window.removeEventListener("touchstart", onTouchStart);
      window.removeEventListener("touchmove", onTouchMove);
    };
  }, []);

  return { barShown, setBarShown, suppressDirUntil };
}
