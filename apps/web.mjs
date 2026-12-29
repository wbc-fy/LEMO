import * as cn from "./web-cn/index.mjs";
import * as globalWeb from "./web-global/index.mjs";

export const webTargets = new Map([["web-cn", cn], ["web-global", globalWeb]]);

// 未拆分的现网及未知值沿用原始构建，不增加跨站响应头。
export function webForEdition(edition) {
  return [...webTargets.values()].find(target => target.edition === edition);
}
