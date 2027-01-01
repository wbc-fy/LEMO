import { createKitRequests } from "@lemo/model-library/requests";
import { pb } from "@/lib/pocketbase";

export type { Suggestion } from "@lemo/model-library/requests";
// 申请标题可能直接来自搜索框，收录与审核始终由当前站点处理。
export const {
  submitKitRequest, listKitRequests, reviewKitRequest,
} = createKitRequests(() => pb(), id => id);
