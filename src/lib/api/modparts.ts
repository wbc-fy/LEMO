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
} from "./modparts/catalog";
export type {
  ModPartCatalog,
  PartsFilterQuery,
  ModPartPage,
  ModPartDesigner,
  DesignerEntry,
  DesignerPage,
  DesignerSort,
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
  isModPartFavorite,
  setModPartFavorite,
} from "./modparts/favorites";
export {
  isModPartLiked,
  setModPartLiked,
} from "./modparts/likes";
