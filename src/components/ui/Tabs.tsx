"use client";

/**
 * 顶部二级标签（规范 §05.1：首页 推荐/论坛/官方）—— M3：Radix Tabs 渐进接入
 * - 传入 `panels`（key → 面板节点）时走完整 Radix Tabs：
 *     · 方向键/Home/End 漫游焦点、Trigger 与 Content 的 id 自动接线；
 *     · 面板 forceMount 常驻、非激活面板 display:none —— 保持各自滚动位置
 *       （首版"全部面板保持挂载"的策略由 CSS [data-state=inactive] 承接）；
 *     · Root 使用 display:contents 不产生盒子，外部布局（吸顶头部等）不受影响。
 * - 未传 `panels` 时保持首版"仅标签条"渲染（面板在组件外部的调用点，
 *   如 HomeTabs 标签条在吸顶头部、面板在页面主体，后续逐步迁移）。
 */
import * as RadixTabs from "@radix-ui/react-tabs";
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

export default function Tabs({ tabs, activeKey, onChange, className, panels }: TabsProps) {
  if (!tabs?.length) return null;

  /* 渐进路径：面板在组件外部的调用点维持首版渲染（手写 role/aria 已达标） */
  if (!panels) {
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

  return (
    <RadixTabs.Root className="lm-tabs-root" value={activeKey} onValueChange={onChange}>
      <RadixTabs.List className={cn("lm-tabs", className)}>
        {tabs.map((tab) => (
          <RadixTabs.Trigger
            key={tab.key}
            value={tab.key}
            className={cn("lm-tab", tab.key === activeKey && "lm-tab--active")}
          >
            {tab.label}
          </RadixTabs.Trigger>
        ))}
      </RadixTabs.List>
      {tabs.map((tab) => (
        <RadixTabs.Content key={tab.key} value={tab.key} forceMount className="lm-tab-panel">
          {panels[tab.key]}
        </RadixTabs.Content>
      ))}
    </RadixTabs.Root>
  );
}
