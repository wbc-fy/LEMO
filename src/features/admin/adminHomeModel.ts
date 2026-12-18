/**
 * 运营后台值班台（指南 35 /admin）的纯函数与配置。
 * 页面只做壳、AdminHome 管取数与渲染，判定/文案/入口表在这里（带单测）。
 *
 * 口径：
 * - 只显示真实计数：指标取不到时给 undefined → UI 显示「—」，不拿 0 冒充。
 * - 首屏只放「今天要处理」的四件事；其余既有面板不删除，收进可展开的
 *   「更多工具」并按内容/系统分组——能力不减，但不再用十二条入口同时抢注意力。
 * - 面板 key 与 AdminLoader 的 panels 一一对应；新增面板必须同时补进这里，
 *   由单测保证「12 个面板不重复、不遗漏」。
 */

/** 指标卡（待处理举报 / 待核实组织 / 今日已处置） */
export type MetricKey = "pending" | "verify" | "doneToday";

export interface MetricCard {
  key: MetricKey;
  label: string;
  /** 有未处理事项时高亮数字（只对"待"类指标生效） */
  alert?: boolean;
}

export const METRIC_CARDS: MetricCard[] = [
  { key: "pending", label: "待处理举报", alert: true },
  { key: "verify", label: "待核实组织", alert: true },
  { key: "doneToday", label: "今日已处置" },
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

/** 指标卡的落点：待处理→举报队列；待核实→组织认领；今日已处置→已处置筛选 */
export function metricTarget(key: MetricKey): string {
  if (key === "verify") return "orgs";
  if (key === "doneToday") return "resolved";
  return "reports";
}

/** 首屏待办图标键（AdminHome 里映射到具体图标组件） */
export type TodoIcon = "report" | "patrol" | "user" | "org";

/** 首屏待办（顺序即优先级，只保留每天真正要看的四件事） */
export interface TodoEntry {
  /** 对应 admin 页签 key */
  tab: string;
  label: string;
  desc: string;
  icon: TodoIcon;
  /** 角标取哪个指标 */
  badgeFrom?: keyof AdminMetrics;
  /** 角标数量文案后缀，例如「条待处理」「个组织待核实」 */
  badgeSuffix?: string;
}

export const TODO_ENTRIES: TodoEntry[] = [
  {
    tab: "reports",
    label: "举报处理",
    desc: "处理用户提交的举报",
    icon: "report",
    badgeFrom: "pending",
    badgeSuffix: "条待处理",
  },
  {
    tab: "patrol",
    label: "内容巡查",
    desc: "检查违规、下架与置顶加精",
    icon: "patrol",
  },
  {
    tab: "users",
    label: "用户管理",
    desc: "账号、认证、封禁与额度",
    icon: "user",
  },
  {
    tab: "orgs",
    label: "组织认领",
    desc: "官方组织认领审核",
    icon: "org",
    badgeFrom: "verify",
    badgeSuffix: "个组织待核实",
  },
];

/**
 * 副标题：有待处理数时把数量说清楚（「3 条待处理」/「2 个组织待核实」），
 * 否则用静态描述。数量未知时退回静态描述，不显示「— 条待处理」这种别扭文案。
 */
export function todoSubtitle(entry: TodoEntry, metrics: AdminMetrics): string {
  if (!entry.badgeFrom || !entry.badgeSuffix) return entry.desc;
  const value = metrics[entry.badgeFrom];
  if (typeof value !== "number" || value <= 0) return entry.desc;
  return `${value} ${entry.badgeSuffix}`;
}

/** 首屏是否已经没有任何待处理事项（仅当两个计数都拿到且为 0 才算清空） */
export function isQueueClear(metrics: AdminMetrics): boolean {
  return metrics.pending === 0 && metrics.verify === 0;
}

/** 「更多工具」中的单个面板入口 */
export interface ToolEntry {
  tab: string;
  label: string;
  desc: string;
}

/** 「更多工具」分组：首屏只露一个开关，展开后按用途分组，避免十二条入口平铺 */
export interface ToolGroup {
  key: "content" | "system";
  label: string;
  entries: ToolEntry[];
}

export const TOOL_GROUPS: ToolGroup[] = [
  {
    key: "content",
    label: "内容与公告",
    entries: [
      { tab: "announcements", label: "公告管理", desc: "官方动态与公告" },
      { tab: "words", label: "敏感词管理", desc: "规则配置" },
      { tab: "recycle", label: "稿件处置", desc: "回收站与待审内容" },
      { tab: "content", label: "内容字段", desc: "改件 / 机体 / 3D 模型" },
    ],
  },
  {
    key: "system",
    label: "数据与运行",
    entries: [
      { tab: "overview", label: "全站概览", desc: "统计数字与 14 天趋势" },
      { tab: "jobs", label: "加工队列", desc: "模型加工重试与进度" },
      { tab: "shops", label: "店铺外链", desc: "设计师店铺状态" },
      { tab: "ops", label: "运维观测", desc: "运行快照" },
    ],
  },
];

/** 扁平入口表：筛选、反查标题与「能力不减」覆盖性断言共用 */
export const MORE_ENTRIES: ToolEntry[] = TOOL_GROUPS.flatMap((group) => group.entries);

/** 首屏「更多工具」开关上的数量，避免写死 8 */
export const MORE_ENTRY_COUNT = MORE_ENTRIES.length;

/** 页脚免责句（概念图原句）：管理动作以服务端为准 */
export const ADMIN_HOME_NOTE = "管理操作以服务器权限与最新记录为准。";

/** 面板标题：从页签 key 反查中文名（返回台账时显示"正在查看 xxx"） */
export function panelTitle(tab: string): string {
  const hit = [...TODO_ENTRIES, ...MORE_ENTRIES].find((e) => e.tab === tab);
  return hit?.label ?? "管理";
}
