/**
 * 运营后台台账（指南 35 /admin）的纯函数与配置。
 * 页面只做壳、AdminHome 管取数与渲染，判定/文案/入口表在这里（带单测）。
 *
 * 口径（指南要求）：
 * - 只显示真实计数：指标取不到时给 undefined → UI 显示「—」，不拿 0 冒充。
 * - 待办优先：五个高频任务排在前面（举报审核带待处理数量角标）。
 * - 其余既有面板不隐藏，收进「全部功能」区，保证能力不减。
 */

/** 指标卡（概念图：3 / 2 / 12 → 待处理 / 待核实 / 今日完成） */
export interface MetricCard {
  key: "pending" | "verify" | "doneToday";
  label: string;
  /** 有未处理事项时高亮数字（只对"待"类指标生效） */
  alert?: boolean;
}

export const METRIC_CARDS: MetricCard[] = [
  { key: "pending", label: "待处理", alert: true },
  { key: "verify", label: "待核实", alert: true },
  { key: "doneToday", label: "今日完成" },
];

export interface AdminMetrics {
  pending?: number;
  verify?: number;
  doneToday?: number;
}

/** 数字展示：未知（undefined/null/NaN）=「—」，0 就是 0（确实没有）*/
export function formatMetric(value: number | undefined | null): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "—";
  return Math.max(0, Math.trunc(value)).toLocaleString("zh-CN");
}

/** 该指标是否要警示色：只有"待"类且 >0 */
export function isMetricAlert(card: MetricCard, value: number | undefined | null): boolean {
  return Boolean(card.alert) && typeof value === "number" && value > 0;
}

/** 待办事项（概念图五项，顺序即展示序） */
export interface TodoEntry {
  /** 对应 admin 页签 key */
  tab: string;
  label: string;
  desc: string;
  /** 图标键（AdminHome 里映射到具体图标组件） */
  icon: "report" | "patrol" | "user" | "announcement" | "word";
  /** 角标取哪个指标（只有举报审核有，概念图如此） */
  badgeFrom?: keyof AdminMetrics;
}

export const TODO_ENTRIES: TodoEntry[] = [
  { tab: "reports", label: "举报审核", desc: "处理用户提交的举报", icon: "report", badgeFrom: "pending" },
  { tab: "patrol", label: "内容巡查", desc: "检查违规及下架内容", icon: "patrol" },
  { tab: "users", label: "用户管理", desc: "账号、认证、封禁", icon: "user" },
  { tab: "announcements", label: "公告管理", desc: "官方动态与公告", icon: "announcement" },
  { tab: "words", label: "敏感词管理", desc: "规则配置", icon: "word" },
];

/**
 * 副标题：有待处理数时把数量说清楚（概念图「3 条待处理」），否则用静态描述。
 * 数量未知时退回静态描述，不显示「— 条待处理」这种别扭文案。
 */
export function todoSubtitle(entry: TodoEntry, metrics: AdminMetrics): string {
  if (!entry.badgeFrom) return entry.desc;
  const value = metrics[entry.badgeFrom];
  if (typeof value !== "number" || value <= 0) return entry.desc;
  return `${value} 条待处理`;
}

/** 「全部功能」区：除五个待办外的既有面板（能力不减，只是不在首屏抢注意力） */
export const MORE_ENTRIES: { tab: string; label: string; desc: string }[] = [
  { tab: "automation", label: "自动化管理中心", desc: "任务调度、异常与备份" },
  { tab: "overview", label: "全站概览", desc: "统计数字与 14 天趋势" },
  { tab: "jobs", label: "加工队列", desc: "模型加工重试与进度" },
  { tab: "shops", label: "店铺外链", desc: "设计师店铺状态" },
  { tab: "orgs", label: "组织认领", desc: "官方组织认领审核" },
  { tab: "ops", label: "运维观测", desc: "运行快照" },
  { tab: "recycle", label: "稿件处置", desc: "回收站与待审内容" },
  { tab: "content", label: "内容", desc: "改件/机体/3D 模型字段" },
];

/** 页脚免责句（概念图原句）：管理动作以服务端为准 */
export const ADMIN_HOME_NOTE = "管理操作以服务器权限与最新记录为准。";

/** 面板标题：从页签 key 反查中文名（返回台账时显示"正在查看 xxx"） */
export function panelTitle(tab: string): string {
  const hit = [...TODO_ENTRIES, ...MORE_ENTRIES].find((e) => e.tab === tab);
  return hit?.label ?? "管理";
}
