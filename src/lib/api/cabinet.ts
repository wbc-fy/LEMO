/** 展柜公共入口。内部模块直接引用同域实现，避免由此反向导入。 */
export type { CabinetPageQuery } from "./cabinet/filters";
export { getCabinetFacets } from "./cabinet/repository";
export {
  getFeaturedSets,
  cabinetKitReferences,
  getOwnedModels,
  getVirtualCollectibles,
  getCollectionSets,
  getCollectionSet,
} from "./cabinet/queries";
export { getOwnedModelsPage, getVirtualCollectiblesPage, getCollectionSetsPage } from "./cabinet/pages";
export type { CabinetPage } from "./cabinet/pages";
export {
  getShowcaseReferences,
  getOwnedModelsByIds,
  getPublicOwnedModel,
  isOwnedModelOnServer,
  getCabinetStage,
  saveCabinetStage,
} from "./cabinet/showcase";
export {
  bindCabinetKit,
  addOwnedModel,
  saveOwnedModel,
  deleteOwnedModel,
  saveVirtualPhotos,
  setVirtualVisibility,
  saveCollectionSet,
} from "./cabinet/commands";
export {
  listModTagsByRow,
  listModTagsByLegacy,
  syncOwnedModTags,
  getModPartInstances,
} from "./cabinet/modTags";
export type { OwnedModTag, ModPartInstance } from "./cabinet/modTags";
