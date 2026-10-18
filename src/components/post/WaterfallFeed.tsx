/**
 * 瀑布流容器（小红书式多列错落布局）
 * 共享组件：2026-10 模块化重构自 features/feed 上提至 components/post（与 NoteCard 同层）。
 * 纯 CSS columns 实现：窄屏 2 列 → 平板 3 列 → 桌面 4 列 → 宽屏 5 列，
 * 无 JS 布局计算、无水合风险；子项（NoteCard）封面比例错落自然形成瀑布感。
 * 服务端/客户端组件均可使用（本身无交互逻辑）。
 */
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

interface WaterfallFeedProps {
  children: ReactNode;
  className?: string;
}

export default function WaterfallFeed({ children, className }: WaterfallFeedProps) {
  return <div className={cn("lm-waterfall", className)}>{children}</div>;
}
