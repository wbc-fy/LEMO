import { pb, sessionUserId } from "../../pocketbase";
import { q } from "@lemo/api-client/records";

import { createSiteRefresh } from "@lemo/community/site-refresh";

export const {
  watchSite, invalidateSiteCursor, readSiteCursor, watchSiteTopic,
} = createSiteRefresh({ pb: () => pb(), sessionUserId: () => sessionUserId(), q });
