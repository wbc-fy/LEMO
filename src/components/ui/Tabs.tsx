"use client";

/**
 * 顶部二级标签（规范 §05.1：首页 推荐/论坛/官方）
 * - 轻形态（默认）：手写 role=tablist/tab，仅标签条；面板在组件外部（首页渠道条）。
 *   **不静态引入 Radix**——首页首屏只需要这一种形态。
 * - 完整形态（传 `panels`）：动态加载 TabsPanels（Radix Tabs），提供方向键/Home/End
 *   漫游焦点与 Trigger/Content 的 id 自动接线；面板 forceMount 常驻、非激活面板
 *   display:none —— 保持各自滚动位置（首版"全部面板保持挂载"的策略由 CSS 承接）；
 *   Root 使用 display:contents 不产生盒子，外部布局（吸顶头部等）不受影响。
 * - 消费方（grep 实证）：ProfileTabs / FollowLists / MessagesHub 传 panels；
 *   HomeTabs 只传标签（Radix 包不进首页 bundle，2026-12-07 首屏性能批）。
 */
import dynamic from "next/dynamic";
import { useEffect, useState, type ReactNode, type RefObject } from "react";
import { cn } from "@/lib/utils";

export interface TabItem {
  key: string;
  label: string;
}

interface TabsProps {
  tabs: TabItem[];
  activeKey: string;
  onChange: (key: string) => void;
  className?: string;
  /** 面板内容（key → 节点）；传入即启用完整 Radix Tabs（面板常驻挂载） */
  panels?: Record<string, ReactNode>;
}

/* 只有传 panels 的页面才会真正渲染它 → 对应 chunk 只在那些页面加载；
   保留 SSR（服务端也渲染标签，非首屏页面的可访问性/首帧不受影响） */
const TabsPanels = dynamic(() => import("./TabsPanels"));

export default function Tabs({ tabs, activeKey, onChange, className, panels }: TabsProps) {
  if (!tabs?.length) return null;

  if (panels) {
    return (
      <TabsPanels tabs={tabs} activeKey={activeKey} onChange={onChange} className={className} panels={panels} />
    );
  }

  return (
    <div className={cn("lm-tabs", className)} role="tablist">
      {tabs.map((tab) => {
        const active = tab.key === activeKey;
        return (
          <button
            key={tab.key}
            type="button"
            role="tab"
            id={`lm-tab-${tab.key}`}
            aria-selected={active}
            aria-controls={`lm-panel-${tab.key}`}
            className={cn("lm-tab", active && "lm-tab--active")}
            onClick={() => onChange(tab.key)}
          >
            {tab.label}
          </button>
        );
      })}
    </div>
  );
}

/** 首页顶部已无滚动空间时由手势或滚轮唤出频道。 */
export function usePullBar(suppressDirUntil: RefObject<number>) {
  const [barShown, setBarShown] = useState(false);
  useEffect(() => {
    const mobile = window.matchMedia("(max-width: 959px)");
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
      if (!mobile.matches || performance.now() < suppressDirUntil.current) return;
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
      if (!mobile.matches || (window.scrollY || 0) > 0) return;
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
      if (!mobile.matches || (window.scrollY || 0) > 0) return;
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
  }, [suppressDirUntil]);

  return { barShown, setBarShown };
}
