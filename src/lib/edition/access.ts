import { siteKit, siteLink, validModelLinks } from "@lemo/cabinet/links";
import { sharedAccount } from "../api/core/site-routing";

// 目录能力只决定可请求的来源，不授予访问权。私有结果仍由服务端验票。
export const catalogAccess = {
  get siteCatalog() { return sharedAccount; },
  acceptsKit(id: string) { return sharedAccount && siteKit(id) && siteLink(id); },
  siteReferences(ids: string[]) { return sharedAccount ? ids.filter(siteKit) : []; },
  forOwner(owner?: string | null) { return sharedAccount && !!owner && !owner.endsWith(".guest"); },
  reviewsHere(site: boolean) { return site === sharedAccount; },
  canUpload(kitId: string | undefined, parts: readonly string[]) {
    return validModelLinks(kitId, parts) && parts.every(id => !!sharedAccount === siteLink(id));
  },
  get instancesRequireSession() { return sharedAccount; },
};

export const sessionAccess = {
  ownCollections<T extends {ownerId?: string; ownerHandle?: string}>(rows: T[], id: string, handle: string) {
    if (!sharedAccount) return rows;
    return rows.filter(row => row.ownerId === id).map(row =>
      row.ownerHandle === handle ? row : { ...row, ownerHandle: handle });
  },
  get verifyBothIdentities() { return sharedAccount; },
  get waitForDraftOwner() { return sharedAccount; },
  get watchSiteTopics() { return sharedAccount; },
  get externalAccountSettings() { return sharedAccount; },
  canEdit(editId?: string | null, loadedId?: string) {
    return !sharedAccount || !editId || loadedId === editId;
  },
};
