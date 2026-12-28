/** 保留现有导入路径。各模块的维护边界见 docs/MODULES.md。 */
export {
  buildPartsFilter,
  listModPartsPage,
  getModPartPublic,
  getPublishedModPartsByIds,
  listModPartDesigners,
  listDesignersPage,
  sortDesigners,
  pickRepresentative,
  matchDesignerKeyword,
  DESIGNER_SORTS,
  aggregateDesignerCounts,
  getKits,
  listShopsByOwner,
  syncModPartKits,
  getModPartCatalog,
  /* Batch 02A 排序：枚举 / 白名单表达式 / 默认值 / 判定与比较器（mock 与单测共用） */
  MODPART_SORT_EXPR,
  DEFAULT_MODPART_SORT,
  isModPartSort,
  resolveModPartSort,
  modPartSortExpr,
  compareModPartRows,
  sortModPartRows,
} from "./modparts/catalog";
export type {
  ModPartCatalog,
  PartsFilterQuery,
  ModPartPage,
  ModPartDesigner,
  DesignerEntry,
  DesignerPage,
  DesignerSort,
  ModPartSort,
} from "./modparts/catalog";
export {
  requestGlbTicket,
  putGlbToOss,
  attachModPartModel,
  createModPartDraft,
  attachModPartPhotos,
  deleteModPart,
  listMyModParts,
  loadMyModParts,
  setModPartStatus,
  getMyModPart,
  saveModPartPlacement,
  updateModPartFields,
  updateModPartPhotos,
} from "./modparts/authoring";
export type {
  GlbTicket,
  StepResult,
  ModPartDraftInput,
  ModPartEditInput,
} from "./modparts/authoring";
export {
  fetchModPlayUrl,
  reportModEvent,
  fetchModMagnitudes,
} from "./modparts/delivery";
export type {
  ModPlayLink,
} from "./modparts/delivery";
export {
  fetchModStats,
} from "./modparts/statistics";
export type {
  ModStatsPartRow,
  ModStatsSummary,
  ModEventKind,
  ModStatsDay,
} from "./modparts/statistics";
export {
  listMyUploadJobs,
  loadMyUploadJobs,
  mapJobSummary,
  fetchJobSummaries,
  loadJobSummaries,
  retryModJob,
} from "./modparts/jobs";
export type {
  ModJobBrief,
  ModJobSummary,
} from "./modparts/jobs";
export {
  listMyShops,
  createShop,
  updateShop,
  deleteShop,
} from "./modparts/shops";
export type {
  ShopResult,
} from "./modparts/shops";
export {
  isModPartFavorite,
  setModPartFavorite,
} from "./modparts/favorites";
export {
  isModPartLiked,
  setModPartLiked,
} from "./modparts/likes";

export { searchUsersPage, sortUsers, type UserEntry, type UserPage } from "./modparts/userSearch";
