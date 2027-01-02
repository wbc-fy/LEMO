import { productTags } from "./collectionTags";
import { initialReleases, releaseKey } from "./kitReleases";
import type { Kit } from "./types";

export function offlineRelease(key: string) {
  return initialReleases.find(row => releaseKey(row) === key);
}

// 仅使用公开主目录。标题、模糊搜索结果和异站引用都不能充当外键。
export function resolveProduct(release: {brand:string; jan:string}, entries: readonly {kit:Kit}[]) {
  const matches = entries.filter(({kit}) => kit.brand === release.brand && kit.jan === release.jan);
  if (matches.length !== 1 || !/^[a-z0-9]{15}$/.test(matches[0].kit.id)) return null;
  const {kitId, brand, productLine} = productTags(matches[0].kit);
  return {kitId, brand, productLine};
}
