import * as cn from "./web-cn/index.mjs";
import * as globalWeb from "./web-global/index.mjs";

export const webTargets = new Map([["web-cn", cn], ["web-global", globalWeb]]);

// 未拆分的现网及未知值沿用原始构建，不增加跨站响应头。
export function webForEdition(edition) {
  return [...webTargets.values()].find(target => target.edition === edition);
}

// 共享账号的完整站复用 legacy 业务页面。归档社区只接受明确指定的旧版本。
export function webBuildEdition(name, env) {
  const target = webTargets.get(name);
  if (!target) throw new Error("未知网页构建目标");
  const shared = env.NEXT_PUBLIC_LEMO_SHARED_ACCOUNT;
  if (shared && shared !== "0" && shared !== "1") throw new Error("共享账号开关无效");
  if (shared === "1" && env.NEXT_PUBLIC_LEMO_BACKEND !== "pocketbase")
    throw new Error("共享账号网页必须使用 PocketBase");
  if (target === globalWeb && shared !== "1" && env.NEXT_PUBLIC_LEMO_EDITION !== globalWeb.edition)
    throw new Error("国际站构建须显式设置 NEXT_PUBLIC_LEMO_SHARED_ACCOUNT=1 和 NEXT_PUBLIC_LEMO_BACKEND=pocketbase。仅归档联验可显式指定 NEXT_PUBLIC_LEMO_EDITION=international。");
  const selected = shared === "1" && target === globalWeb ? "legacy" : target.edition;
  if (env.NEXT_PUBLIC_LEMO_EDITION && env.NEXT_PUBLIC_LEMO_EDITION !== selected)
    throw new Error("网页构建目标与已有的版本参数冲突");
  return selected;
}
