import { businessApi } from "@/lib/edition/business";
import { internationalEdition, modGlbConfig, modModelContentType, modModelExt } from "../../config";
import { pb, sessionUserId } from "../../pocketbase";
import { remoteBoot } from "../core";

import { sharedAccount } from "../core/site-routing";
import { createModelUpload } from "@lemo/mod-parts/model-upload";
export type { GlbTicket, StepResult } from "@lemo/mod-parts/model-upload";

export const { requestGlbTicket, putGlbToOss, canAttachModel } = createModelUpload({
  strict: () => internationalEdition || sharedAccount,
  sessionUserId: () => sessionUserId(), tokenNow: () => pb().authStore.token,
  remoteBoot: () => remoteBoot(), businessApi: path => businessApi(path),
  modModelExt: file => modModelExt(file), modModelContentType: file => modModelContentType(file),
  prefixOf: () => modGlbConfig.keyPrefix, fetch: (url, options) => fetch(url, options),
});
