import { releasedBrands } from "./releasedBrands.mjs";

// 厂商名称同时供资料库筛选、采集器和后台使用。资料站仅提供事实。
export const companies = {"核金重构":"855","和模线":"930","酋长大陆":"1457","无限维度":"1012","将魂姬":"571","模寿":"694","藏道模型":"835","御模道":"387","橘猫工业":"411","蜗之壳":"544","无限新星":"961"};
export const makerPages = {
  "冰感工作室": /^https:\/\/www\.btctoy\.cn\/brand\/\d+\.html$/,
  "Hot Toys": /^https:\/\/www\.hottoys\.jp\/item\/view\/\d{13}\.php$/,
  threezero: /^https:\/\/toydojo\.com\/products\/[a-z0-9_-]+$/i,
  INART: /^https:\/\/global\.inart\.studio\/products\/[a-z0-9_-]+$/i,
  "Good Smile": /^https:\/\/www\.goodsmileus\.com\/products\/[a-z0-9_-]+$/i,
};
export const existingBrands = ["摩动核","万代","寿屋","藏玩阁",...Object.keys(companies),...Object.keys(makerPages)];

export const modelBrands = [...existingBrands, ...releasedBrands];
