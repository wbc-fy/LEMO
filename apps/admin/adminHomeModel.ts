/** 台账和二级页面共用入口定义。数量缺失时保留入口，不把未知显示为零。 */
export const ADMIN_SECTIONS = [
  {
    title: "审核与服务",
    items: [
      { tab: "reports", label: "举报审核", icon: "flag" },
      { tab: "patrol", label: "内容巡查", icon: "gallery" },
      { tab: "tickets", label: "投诉与申诉", icon: "inbox" },
      { tab: "recycle", label: "稿件处置", icon: "archive" },
      { tab: "privacy", label: "个人信息申请", icon: "lock" },
      { tab: "guardian", label: "监护核验", icon: "shield" },
    ],
  },
  {
    title: "社区运营",
    items: [
      { tab: "users", label: "用户管理", icon: "user" },
      { tab: "announcements", label: "公告管理", icon: "megaphone" },
      { tab: "words", label: "敏感词管理", icon: "sliders" },
      { tab: "orgs", label: "组织认领", icon: "users" },
      { tab: "shops", label: "店铺外链", icon: "shop" },
      { tab: "content", label: "内容编辑", icon: "edit" },
    ],
  },
  {
    title: "数据与工具",
    items: [
      { tab: "overview", label: "全站概览", icon: "grid" },
      { tab: "automation", label: "自动化管理中心", icon: "gear" },
      { tab: "jobs", label: "加工队列", icon: "tools" },
      { tab: "ops", label: "运维观测", icon: "bolt" },
      { tab: "tags", label: "模型标签管理", icon: "file", href: "/admin/kit-tags" },
    ],
  },
] as const;

export const ENTRIES = ADMIN_SECTIONS.flatMap(({ items }) => [...items]);
export type AdminTab = Exclude<(typeof ENTRIES)[number]["tab"], "tags">;
export type AdminTarget = AdminTab | "overdue" | "resolved";

export const METRIC_CARDS = [
  { key: "pending", label: "待处理举报", tab: "reports", alert: true },
  { key: "tickets", label: "待办工单", tab: "tickets", alert: true },
  { key: "verify", label: "待审认领", tab: "orgs", alert: true },
  { key: "doneToday", label: "今日已处置", tab: "resolved", alert: false },
] as const;

export function formatMetric(value: number | undefined | null): string {
  if (value == null || !Number.isFinite(value)) return "—";
  return Math.max(0, Math.trunc(value)).toLocaleString("zh-CN");
}

export function isMetricAlert(card: typeof METRIC_CARDS[number], value: number | undefined | null) {
  return card.alert && value != null && Number.isFinite(value) && value >= 1;
}

export function panelTitle(tab: string) {
  return ENTRIES.find(entry => entry.tab === tab)?.label ?? "管理";
}

// 只允许原站已通过管理权限校验的工作区恢复这两个面板。
export function toolPanelTarget(hash: string, paired: boolean) {
  const key = hash.slice(1);
  return !paired && (key === "guardian" || key === "automation") ? key : null;
}
