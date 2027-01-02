import { apiConfig } from "@/lib/config";
import { sharedAccount, configuredRoutes } from "@/lib/api/core/site-routing";
import { cabinetOwner } from "@/lib/api/cabinet/identity";
import { persistedToken, toolToken } from "@/lib/pocketbase";

// 凭据只用于本次原生调用，不写入 IndexedDB 或事件。
export function credentials(owner: string, id: string) {
  if (sharedAccount) {
    const token = toolToken();
    if (!token) throw Error("请登录后同步展柜");
    return { owner: cabinetOwner(owner), id, api: configuredRoutes()!.pb.tools, token };
  }
  return { owner, id, api: apiConfig.pbUrl.replace(/\/+$/, ""), token: persistedToken() };
}
