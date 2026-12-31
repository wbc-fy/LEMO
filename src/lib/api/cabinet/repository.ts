import { sessionUserId, sessionHandle } from "../../pocketbase";
import { sharedAccount } from "../core/site-routing";
import { checkedRead, cabinetClient, cabinetData, cabinetOwner, cabinetPublic, reader, readOwner } from "./identity";
import { q, remoteBoot, rk } from "../core";
import { CabinetConflict, checkOwner, ownerFilter, versionOptions } from "../core/owner-record";
import { listPage, listPreview } from "../core/records";
import { ownedQuery, virtualQuery, setQuery } from "./filters";

import { createCabinetRepository } from "@lemo/cabinet/repository";

export { isVersionConflict, type CabinetItem } from "@lemo/cabinet/repository";
export const {
  checkReceipt, createRecord, updateRecord, modelPage, virtualPage, setPage, ownerRows, kitRows,
  findPublicSet, getCabinetFacets, removeRemoteModel, showcaseRows, publicModelRows,
  findPublicModel, saveStage, removeTag, addTag,
} = createCabinetRepository({
  sharedAccount: () => sharedAccount, checkedRead, cabinetClient, cabinetData, cabinetOwner, cabinetPublic, reader, readOwner,
  sessionUserId: () => sessionUserId(), sessionHandle: () => sessionHandle(),
  q: s => q(s), remoteBoot: () => remoteBoot(), rk: () => rk(),
  conflict: message => new CabinetConflict(message), checkOwner: owner => checkOwner(owner),
  ownerFilter: (...args) => ownerFilter(...args), versionOptions: base => versionOptions(base),
  listPage: (...args) => listPage(...args), listPreview: (...args) => listPreview(...args),
  ownedQuery, virtualQuery, setQuery,
});
