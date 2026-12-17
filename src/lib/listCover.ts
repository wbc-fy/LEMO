import type { KitPreviews } from "./kitPreviews";

/** 正式库使用同版本的 OSS 缩略图，原站尺寸参数仅限本机采集预览。 */
export function listCover(image: string) {
  if (image.startsWith("/api/kit-covers/")) return image.replace(/\.(jpg|png|webp)$/, "-thumb.webp");
  if (!image.startsWith("https://kotobukiya-us.com/cdn/shop/")) return image;
  return image.replace(/([?&]width=)460(?=&|$)/, (_, prefix: string) => prefix + "320");
}

// 默认列表按 name,id 排序。只作预加载提示，实际展示仍以接口数据和型号匹配为准。
const sorted = new WeakMap<KitPreviews,string[]>();
export function initialIds(covers: KitPreviews) {
  const existing=sorted.get(covers);
  if(existing)return existing;
  const ids = Object.entries(covers).filter(([,v]) => v.identity)
    .sort(([a,x],[b,y]) => {
      const left = x.identity!.name, right = y.identity!.name;
      return left === right ? a.localeCompare(b) : left < right ? -1 : 1;
    }).slice(0,30).map(([id])=>id);
  sorted.set(covers,ids);
  return ids;
}

export function firstCovers(covers: KitPreviews) {
  return initialIds(covers).slice(0,4).map(id=>listCover(covers[id].image));
}
