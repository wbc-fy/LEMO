import { sharedAccount } from "../core/site-routing";

// 仅授权的型号库搜索可读本站。匿名合并需要分值，本站检索词禁止写入公共需求统计。
export function catalogRequest(request: Request, view?: string, trend?: unknown) {
  return sharedAccount && view === "library" && !trend && request.headers.has("authorization")
    ? request : undefined;
}

export function searchPolicy(request?: Request) {
  return { withScores: sharedAccount && !request, recordDemand: !sharedAccount };
}
