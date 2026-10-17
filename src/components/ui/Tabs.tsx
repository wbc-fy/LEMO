"use client";

/**
 * 顶部二级标签（规范 §05.1：首页 推荐/论坛/官方）
 * 交互要求：标签位置固定；面板切换时保持各自滚动位置 ——
 * 由父组件"全部面板保持挂载、非激活面板 display:none"实现，
 * 本组件只负责标签条渲染与切换回调。
 */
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
}

export default function Tabs({ tabs, activeKey, onChange, className }: TabsProps) {
  if (!tabs?.length) return null;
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
