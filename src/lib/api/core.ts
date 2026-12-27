/** 保留现有导入路径。各模块的维护边界见 docs/MODULES.md。 */
export {
  delay,
  mockReturn,
  result,
  mockClone,
  q,
  withId,
  mergeById,
  rk,
  getById,
  listPage,
  listPreview,
  countRows,
  listAllRows,
  listRowsByIds,
  listRows,
  rowByLegacyId,
  rowsByLegacyId,
  rowByLegacyIdUnique,
  AmbiguousLegacyIdError,
  isUniqueConflict,
} from "./core/records";
export type {
  Row,
} from "./core/records";
export {
  derivePhotoUrl,
  derivePhotoList,
  deriveAvatarCover,
  uploadPhoto,
  uploadPhotoMulti,
  applyPhotoEdit,
} from "./core/media";
export type {
  PhotoEdit,
} from "./core/media";
export {
  EMPTY_STATS,
  mapUserRow,
  overlayAuthors,
} from "./core/authors";
export {
  currentOwnerId,
  demoLocal,
  isIntentionalMock,
} from "./core/identity";
export {
  serializeOwnedModel,
  serializeVirtual,
  serializeSet,
  serializePost,
  serializeNewPost,
  serializeDraftPost,
  serializeComment,
} from "./core/serializers";
export {
  remoteBoot,
  upsertSession,
  syncSessionInteraction,
} from "./core/session";
export {
  syncInteraction,
} from "./core/interaction-sync";
