import type { ModJobSummary } from "@lemo/mod-parts/jobs";
export * from "@lemo/mod-parts/jobs";
import { businessApi } from "@/lib/edition/business";
import { pb, persistedToken } from "../../pocketbase";
import { apiConfig } from "../../config";

import { createJobClient } from "@lemo/mod-parts/job-client";
export type { ModJobBrief } from "@lemo/mod-parts/job-client";

export const { listMyUploadJobs, loadMyUploadJobs, fetchJobSummaries, loadJobSummaries, retryModJob } = createJobClient<ModJobSummary>({
  businessApi: path => businessApi(path),
  tokenForRead: () => pb().authStore.token || persistedToken(),
  tokenNow: () => pb().authStore.token, pbUrl: () => apiConfig.pbUrl, fetch: (url, options) => fetch(url, options),
});
