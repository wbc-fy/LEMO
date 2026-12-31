import { createModAuthoring } from "@lemo/mod-parts/authoring";
import { canAttachModel } from "./model-upload";
import { applyPhotoEdit, derivePhotoList, listRows, q, remoteBoot, rk, uploadPhotoMulti } from "../core";
import { pb } from "../../pocketbase";
import { modPartRowSchema, parseRow } from "../../schemas";

export type { GlbTicket, StepResult } from "./model-upload";
export { requestGlbTicket, putGlbToOss } from "./model-upload";
export type { ModPartDraftInput, ModPartEditInput } from "@lemo/mod-parts/authoring";
export const {
  createModPartDraft, attachModPartPhotos, deleteModPart, loadMyModParts, listMyModParts,
  setModPartStatus, getMyModPart, saveModPartPlacement, attachModPartModel, updateModPartFields,
  updateModPartPhotos,
} = createModAuthoring({
  pb: () => pb(), remoteBoot: () => remoteBoot(), parsePart: raw => parseRow(modPartRowSchema, raw),
  canAttachModel: (...args) => canAttachModel(...args), listRows: (...args) => listRows(...args),
  q: value => q(value), rk: () => rk(), derivePhotoList: (...args) => derivePhotoList(...args),
  applyPhotoEdit: (...args) => applyPhotoEdit(...args), uploadPhotoMulti: (...args) => uploadPhotoMulti(...args),
});
