// 仅列出管理端实际消费的宿主能力，保持原实现和权限检查。
export {
  apiConfig,
  banDurationLabel,
  banDurations,
  buildConfig,
  kitFields,
  kitPhotoLimit,
  modPartLicenseMeta,
  recycleRetentionDays,
  reportReasonLabel,
  reportReasons,
  reportStatusMeta,
  sensitiveWordCategories,
} from "@/lib/config";
export { kitInputSchema } from "@/lib/formSchemas";
export { cn, formatDate, timeAgo } from "@/lib/utils";
