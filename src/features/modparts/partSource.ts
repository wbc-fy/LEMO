import { markets } from "@/lib/kitPrices";

export const sourceLabels = {
  all: "全部来源", local: "站内", external: "外链",
  xianyu: "闲鱼", taobao: markets.taobao, jd: markets.jd,
};
export type PartSource = keyof typeof sourceLabels;

export function externalOnly(source: PartSource) {
  return source !== "all" && source !== "local";
}
