import { pb } from "../pocketbase";
import { remoteBoot, rk } from "./core";
import { profileRegionName } from "../profileRegion";

/** 仅公开主页单查，不进入用户列表、消息快照或本机持久化。 */
export async function getProfileRegion(id: string): Promise<string> {
  if (!/^[a-zA-Z0-9]{15}$/.test(id)) return "";
  try {
    if (!(await remoteBoot())) return "";
    const data = await pb().send<{ code: unknown }>("/api/lemo/profile-region/" + id, {
      method: "GET", requestKey: rk(), cache: "no-store", signal: AbortSignal.timeout(2000),
    });
    return profileRegionName(data?.code);
  } catch {
    return "";
  }
}
