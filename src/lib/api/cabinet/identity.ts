import { pb, pbPublic, sessionUserId, toolOwner, toolPb, toolPublic, toolUserId } from "../../pocketbase";
import { sharedAccount } from "../core/site-routing";
import { createCabinetIdentity } from "@lemo/cabinet/identity";

export const {
  cabinetClient, cabinetPublic, cabinetOwner, readOwner, reader, cabinetData, siteRow, checkedRead,
} = createCabinetIdentity({
  pb: () => pb(), pbPublic: () => pbPublic(), sessionUserId: () => sessionUserId(),
  toolOwner: owner => toolOwner(owner), toolPb: () => toolPb(), toolPublic: () => toolPublic(),
  toolUserId: () => toolUserId(), sharedAccount: () => sharedAccount,
});
