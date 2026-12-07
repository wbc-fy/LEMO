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
import type { ReactNode } from "react";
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
