import type { KitPreviews } from "./kitPreviews";

/** 仅调整原站已带尺寸参数的商品缩略图。详情、署名与校验原文不变。 */
export function listCover(image: string) {
  if (!image.startsWith("https://kotobukiya-us.com/cdn/shop/")) return image;
  return image.replace(/([?&]width=)460(?=&|$)/, (_, prefix: string) => prefix + "320");
}

// 默认列表按 name,id 排序。只作预加载提示，实际展示仍以接口数据和型号匹配为准。
export function firstCovers(covers: KitPreviews) {
  return Object.entries(covers).filter(([,v]) => v.identity)
    .sort(([a,x],[b,y]) => {
      const left = x.identity!.name, right = y.identity!.name;
      return left === right ? a.localeCompare(b) : left < right ? -1 : 1;
    }).slice(0,4).map(([,v]) => listCover(v.image));
}
