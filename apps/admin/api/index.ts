/** 保留现有导入路径。各模块的维护边界见 docs/MODULES.md。 */
export type {
  AdminStats,
  TrendPoint,
  Paged,
  AdminPostRow,
  AdminCommentRow,
  UserFlag,
} from "./types";
export {
  checkAdmin,
  getAdminStats,
  getPostTrend,
} from "./overview";
export {
  getAdminHomeMetrics,
} from "./home";
export type {
  AdminHomeMetrics,
} from "./home";
export {
  reportQueue,
  listAllReports,
  setReportStatus,
  listReportAudit,
  listAllShops,
  setShopStatus,
  approveShopReview,
  listOrgClaims,
  setOrgClaimStatus,
  deleteReportTarget,
  getMessageContext,
} from "./governance";
export type {
  ReportAuditRow,
  OrgClaimRow,
} from "./governance";
export {
  listSensitiveWords,
  addSensitiveWord,
  deleteSensitiveWord,
  listUsersPaged,
  setUserFlag,
  setUserBan,
} from "./users";
export {
  listPostsPaged,
  listPostsByStatusPaged,
  listCommentsPaged,
  moderatePost,
  purgePost,
  setPostFlag,
  deleteAnyComment,
} from "./moderation";
export type {
  PostAction,
  PostFlag,
} from "./moderation";
export {
  listAnnouncementsAdmin,
  publishAnnouncement,
  toggleAnnouncementPin,
  deleteAnnouncement,
  getActiveAnnouncement,
} from "./announcements";
export {
  listOpsSnapshots,
} from "./operations";
export type {
  OpsSnapshotRow,
} from "./operations";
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
} from "./content";
export type {
  KitInput,
  AdminModPartRow,
  ModPartAdminPatch,
  AdminBuildModelRow,
  BuildModelAdminPatch,
} from "./content";
