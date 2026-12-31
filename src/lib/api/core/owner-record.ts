import { sharedAccount } from "./site-routing";
import { cabinetClient, cabinetOwner } from "../cabinet/identity";
import { sessionUserId } from "../../pocketbase";
import { listPreview, q, rk } from "./records";

import { createOwnerRecords } from "@lemo/cabinet/owner-record";
export { CabinetConflict } from "@lemo/cabinet/owner-record";

export const {
  checkOwner, ownerFilter, ownerRecord, checkVersion, versionOptions,
} = createOwnerRecords({
  sharedAccount: () => sharedAccount, cabinetOwner: owner => cabinetOwner(owner), cabinetClient: () => cabinetClient(),
  sessionUserId: () => sessionUserId(), q: value => q(value), rk: () => rk(), listPreview: (...args) => listPreview(...args),
});
