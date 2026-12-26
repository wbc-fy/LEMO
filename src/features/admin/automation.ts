import { z } from "zod";

export const tasks = {
  catalog: ["模型扩库", "白天每小时，凌晨部分时段每 5 分钟"],
  market: ["分级行情", "按日、周、月轮查，繁忙时让行"],
  quotes: ["每日采价", "每天 03:10"],
  "release-archive": ["发版归档", "每天 02:00"],
  images: ["旧镜像清理", "每天 04:35 至 04:40"],
  "backup-retention": ["备份校验与清理", "每天 04:45"],
  "android-cdn": ["安卓安装包分发", "目录变化时触发，每 5 分钟重查"],
} as const;
export const states = {
  scheduled: "已调度",
  running: "执行中",
  paused: "已暂停",
  failed: "执行失败",
  unknown: "状态未知",
};
export const events = { done: "结束", failed: "执行失败", dependency: "缺少 zod 依赖", deferred: "暂缓执行" };
export const actions = { pause: "暂停调度", resume: "恢复调度", run: "执行一次" };
export const hooks: Record<string, string> = {
  cabinet_photo_gc: "展柜照片回收",
  lemo_push_dispatch: "消息推送",
  kit_prices_public: "行情导入",
  kit_prices_reviewed: "复核报价导入",
  kit_prices_daily: "商品接口采价（依赖单独配置）",
  lemo_ban_sanctions_expire: "封禁到期处理",
  media_usage_recalc: "媒体配额重算",
  post_views_cleanup: "浏览记录清理",
  mod_event_seen_clean: "改件事件清理",
  removed_posts_purge: "回收站清理",
  rate_counters_cleanup: "限流记录清理",
  mod_part_counts_reconcile: "改件计数校准",
  lemo_safety_cleanup: "安全记录维护",
  lemo_privacy_cleanup: "隐私记录维护",
  lemo_patrol_retention: "巡查记录维护",
  lemo_youth_cleanup: "青少年记录维护",
  lemo_green_cleanup: "机审记录维护",
};
export const control = z
  .object({
    key: z.enum(["catalog", "market", "quotes"]),
    action: z.enum(["pause", "resume", "run"]),
  })
  .strict();
const count = z.number().int().nonnegative();
const metric = count.nullish();
const rounds = z.object({ completed: count, failed: count });
const task = z.object({
  key: z.enum(Object.keys(tasks) as [keyof typeof tasks, ...(keyof typeof tasks)[]]),
  state: z.enum(Object.keys(states) as [keyof typeof states, ...(keyof typeof states)[]]),
  last: metric,
  next: metric,
  queued: metric,
  tried: metric,
  published: metric,
  review: metric,
  index: metric,
  checked: metric,
  valid: metric,
  offers: metric,
  rounds: z.object({ light: rounds, full: rounds }).optional(),
  problem: z.object({ at: count, result: z.enum(["failed", "dependency"]) }).nullish(),
  events: z
    .array(z.object({ at: count, result: z.enum(["done", "failed", "dependency", "deferred"]) }))
    .max(6),
});
export const snapshot = z.object({
  at: count,
  tasks: z.array(task).max(7),
  cpu: metric,
  memory: metric,
  disk: metric,
  free: metric,
  backup: metric,
  oss: metric,
  inserted: metric,
  waiting: metric,
  ready: metric,
  scanned: metric,
  pending: metric,
  running: metric,
  failed: metric,
  errors: metric,
  reviewed: metric,
  devices: metric,
  worker: z.boolean().optional(),
  green: z.boolean().optional(),
  watcher: z.boolean().optional(),
  sync: z.boolean().optional(),
  webhook: z.boolean().optional(),
  outages: metric,
  stage: z.enum(["text", "download", "image"]).optional(),
  priced: metric,
  hooks: z
    .array(z.string().regex(/^[a-z_]{1,64}$/))
    .max(100)
    .optional(),
});
export type Snapshot = z.infer<typeof snapshot>;
export type Command = z.infer<typeof control>;
export const result = z.object({ result: z.enum(["accepted", "busy", "window", "forbidden"]) });
