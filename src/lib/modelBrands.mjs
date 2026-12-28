import { releasedBrands } from "./releasedBrands.mjs";

// 停止资料站采集后仍需保留筛选、搜索及旧快照中的厂商。
export const domesticBrands = ["核金重构","和模线","酋长大陆","无限维度","将魂姬","模寿","藏道模型","御模道","橘猫工业","蜗之壳","无限新星"];
export const makerPages = {
  "冰感工作室": /^https:\/\/www\.btctoy\.cn\/brand\/\d+\.html$/,
  "Hot Toys": /^https:\/\/www\.hottoys\.jp\/item\/view\/\d{13}\.php$/,
  threezero: /^https:\/\/toydojo\.com\/products\/[a-z0-9_-]+$/i,
  INART: /^https:\/\/global\.inart\.studio\/products\/[a-z0-9_-]+$/i,
  "Good Smile": /^https:\/\/www\.goodsmileus\.com\/products\/[a-z0-9_-]+$/i,
};
export const existingBrands = ["摩动核","万代","寿屋","藏玩阁",...domesticBrands,...Object.keys(makerPages)];

export const modelBrands = [...existingBrands, ...releasedBrands];
