import { discussionEnabled, localOnly } from "@/lib/knowledge/web-discussion";
import { webPickEnabled } from "@/lib/knowledge/web-pick";
import {
  cachedIntent,
  extractIntent,
  rememberIntent,
  searchWeb,
  shouldExtractIntent,
  tagFirstEnabled,
} from "@/lib/knowledge/tag-first";

import { createCatalogPlanner } from "../../../../services/ai/chat/catalog";

export const prepareCatalog = createCatalogPlanner({
  enabled: question => !localOnly(question) && !discussionEnabled() && !webPickEnabled() &&
    tagFirstEnabled() && shouldExtractIntent(question),
  cachedIntent, rememberIntent, searchWeb, extractIntent,
});
