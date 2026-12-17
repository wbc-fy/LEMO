// posts.tags 既有 JSON 字符串数组。保留可读前缀与空格，正文 #话题 不可能生成该前缀。
const prefix = { brand: "乐模 品牌/", line: "乐模 产品线/", kit: "乐模 型号/", part: "乐模 改件/", market: "乐模 商品/" };
export type TagKind = keyof typeof prefix;
export type SiteTag = { kind: TagKind; value: string };
export type TagSelection = { brand: string; productLine: string; modPartIds: string[]; marketPartIds: string[] };

export function siteTag(kind: string, value: string): SiteTag | null {
  if (!Object.hasOwn(prefix, kind) || !value || value !== value.trim() || /[\x00-\x1f]/.test(value)) return null;
  if (kind === "brand" && value.length > 40) return null;
  if (kind === "line" && (value.length > 120 || value.split(" · ").length !== 2)) return null;
  if ((kind === "kit" || kind === "part") && !/^[a-zA-Z0-9_-]{1,64}$/.test(value)) return null;
  if (kind === "market" && !/^(jd|taobao|xianyu):[a-zA-Z0-9_-]{1,116}$/.test(value)) return null;
  return { kind: kind as TagKind, value };
}

export function tagHref(kind: TagKind, value: string) {
  return "/tags?type=" + kind + "&value=" + encodeURIComponent(value);
}

export function tagKey(tag: SiteTag) { return prefix[tag.kind] + tag.value; }

export function readTagKey(key: string) {
  const kind = (Object.keys(prefix) as TagKind[]).find(k => key.startsWith(prefix[k]));
  return kind ? siteTag(kind, key.slice(prefix[kind].length)) : null;
}

// 型号保持原 kitId 关系，其他维度与普通话题分开读写。
export function selectionKeys(tags: TagSelection) {
  return [...new Set([
    ...(tags.brand ? [prefix.brand + tags.brand] : []),
    ...(tags.productLine ? [prefix.line + tags.productLine] : []),
    ...tags.modPartIds.map(id => prefix.part + id),
    ...tags.marketPartIds.map(id => prefix.market + id),
  ])];
}

export function readSelection(keys: string[] = []): TagSelection {
  const tags: TagSelection = { brand: "", productLine: "", modPartIds: [], marketPartIds: [] };
  for (const key of new Set(keys)) {
    const tag = readTagKey(key);
    if (!tag) continue;
    if (tag.kind === "brand") tags.brand = tag.value;
    if (tag.kind === "line") tags.productLine = tag.value;
    if (tag.kind === "part") tags.modPartIds.push(tag.value);
    if (tag.kind === "market") tags.marketPartIds.push(tag.value);
  }
  return tags;
}
