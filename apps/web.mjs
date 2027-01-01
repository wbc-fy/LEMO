import * as cn from "./web-cn/index.mjs";
import * as globalWeb from "./web-global/index.mjs";

export const webTargets = new Map([["web-cn", cn], ["web-global", globalWeb]]);

// 未拆分的现网及未知值沿用原始构建，不增加跨站响应头。
export function webForEdition(edition) {
  return [...webTargets.values()].find(target => target.edition === edition);
}

// 正式域名标识配对部署。保留原单站和本地无凭证演练，正式站缺参时中断构建。
export function verifyPairedTarget(env) {
  const host = env.NEXT_PUBLIC_POCKETBASE_URL?.replace(/\/$/, "");
  const edition = env.NEXT_PUBLIC_LEMO_EDITION;
  const paired = env.NEXT_PUBLIC_LEMO_SHARED_ACCOUNT === "1";
  const api = env.NEXT_PUBLIC_LEMO_BACKEND;
  if (host === "https://api.lemo67.net" && (edition !== "legacy" || !paired || api !== "pocketbase" ||
      env.NEXT_PUBLIC_LEMO_TOOL_PB_URL !== "https://api.lemo67.com" ||
      env.NEXT_PUBLIC_LEMO_COMMUNITY_ORIGIN !== "https://lemo67.net" ||
      env.NEXT_PUBLIC_LEMO_DOMESTIC_ORIGIN !== "https://lemo67.com"))
    throw Error("国际站配对配置不完整");
  if (host === "https://api.lemo67.com" && (edition === "cn" || paired || env.NEXT_PUBLIC_LEMO_COMMUNITY_ORIGIN) &&
      (edition !== "cn" || !paired || api !== "pocketbase" || env.NEXT_PUBLIC_LEMO_COMMUNITY_ORIGIN !== "https://lemo67.net"))
    throw Error("国内工具站配对配置不完整");
}

// 共享账号的完整站复用 legacy 业务页面。国际站必须使用原站双库。
export function webBuildEdition(name, env) {
  const target = webTargets.get(name);
  if (!target) throw new Error("未知网页构建目标");
  const shared = env.NEXT_PUBLIC_LEMO_SHARED_ACCOUNT;
  if (shared && shared !== "0" && shared !== "1") throw new Error("共享账号开关无效");
  if (shared === "1" && env.NEXT_PUBLIC_LEMO_BACKEND !== "pocketbase")
    throw new Error("共享账号网页必须使用 PocketBase");
  if (target === globalWeb && shared !== "1")
    throw new Error("国际站构建须显式设置 NEXT_PUBLIC_LEMO_SHARED_ACCOUNT=1 和 NEXT_PUBLIC_LEMO_BACKEND=pocketbase。");
  const selected = target.edition;
  if (env.NEXT_PUBLIC_LEMO_EDITION && env.NEXT_PUBLIC_LEMO_EDITION !== selected)
    throw new Error("网页构建目标与已有的版本参数冲突");
  verifyPairedTarget({ ...env, NEXT_PUBLIC_LEMO_EDITION:selected });
  return selected;
}
