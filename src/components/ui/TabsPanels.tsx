"use client";

/**
 * Radix Tabs 完整形态（带面板漫游焦点/aria 接线，面板 forceMount 常驻）。
 *
 * 2026-12-07 首屏性能批从 `Tabs.tsx` 拆出：首页渠道条只用到「仅标签」轻形态，
 * 但整包 `@radix-ui/react-tabs` 曾随该模块静态进首屏 chunk。现在只有真正传
 * `panels` 的调用点（个人主页/私信/帖子楼层）才按需加载本文件。
 */
import * as RadixTabs from "@radix-ui/react-tabs";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import type { TabItem } from "./Tabs";

interface TabsPanelsProps {
  tabs: TabItem[];
  activeKey: string;
  onChange: (key: string) => void;
  className?: string;
  panels: Record<string, ReactNode>;
}

export default function TabsPanels({ tabs, activeKey, onChange, className, panels }: TabsPanelsProps) {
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
