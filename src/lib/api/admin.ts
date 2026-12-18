/** 保留现有导入路径。各模块的维护边界见 docs/MODULES.md。 */
export type {
  AdminStats,
  TrendPoint,
  Paged,
  AdminPostRow,
  AdminCommentRow,
  UserFlag,
} from "./admin/types";
export {
  checkAdmin,
  getAdminStats,
  getPostTrend,
} from "./admin/overview";
export {
  getAdminHomeMetrics,
} from "./admin/home";
export type {
  AdminHomeMetrics,
} from "./admin/home";
export {
  reportQueue,
  listAllReports,
  setReportStatus,
  listReportAudit,
  listAllShops,
  setShopStatus,
  approveShopReview,
  listPendingBuyLinks,
  approveBuyLink,
  listOrgClaims,
  setOrgClaimStatus,
  deleteReportTarget,
  getMessageContext,
} from "./admin/governance";
export type {
  ReportAuditRow,
  OrgClaimRow,
  PendingBuyLink,
} from "./admin/governance";
export {
  listSensitiveWords,
  addSensitiveWord,
  deleteSensitiveWord,
  listUsersPaged,
  setUserFlag,
  setUserBan,
} from "./admin/users";
export {
  listPostsPaged,
  listPostsByStatusPaged,
  listCommentsPaged,
  moderatePost,
  purgePost,
  setPostFlag,
  deleteAnyComment,
} from "./admin/moderation";
export type {
  PostAction,
  PostFlag,
} from "./admin/moderation";
export {
  listAnnouncementsAdmin,
  publishAnnouncement,
  toggleAnnouncementPin,
  deleteAnnouncement,
  getActiveAnnouncement,
} from "./admin/announcements";
export {
  listOpsSnapshots,
} from "./admin/operations";
export type {
  OpsSnapshotRow,
} from "./admin/operations";
export {
  listKitsAdmin,
  saveKit,
  listModPartsAdmin,
  adminUpdateModPart,
  adminEditModPartPhotos,
  listBuildModelsAdmin,
  adminUpdateBuildModel,
  adminUploadBuildModelCover,
  adminClearBuildModelCover,
} from "./admin/content";
export type {
  KitInput,
  AdminModPartRow,
  ModPartAdminPatch,
  AdminBuildModelRow,
  BuildModelAdminPatch,
} from "./admin/content";
