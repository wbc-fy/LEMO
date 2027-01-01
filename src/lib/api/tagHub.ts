import { linkedModels, publicKitLinks, siteKitBatch } from "./cabinet/modTags";
import { siteLink, siteKit } from "@lemo/cabinet/links";
import { type SiteTag, readTagKey, tagKey } from "../siteTags";
import { kitLines } from "../kitLines";
import { kitFitScopes } from "../modPartFits";
import { sharedAccount, toolsOnly } from "./core/site-routing";
import { pb, toolPb, toolPublic, toolUserId } from "../pocketbase";
import { derivePhotoUrl, isIntentionalMock, q, remoteBoot, rk, type Row } from "./core";
import { parsePostRows } from "./posts/photos";
import { getPublishedModPartsByIds, listModPartsPage } from "./modparts/catalog";
import { kitsByIds } from "./kits/search";
import type { CoverStyle, Kit, ModPart } from "../types";

export const size = 18;
export type Entry = { title: string; href: string; by: string; cover?: CoverStyle; image?: string; external?: boolean; via?: boolean };
export type Results = { items: Entry[]; total: number };

function element(field: string, value: string) {
  const literal = JSON.stringify(value).replace(/[\\%_]/g, "\\$&");
  return field + "~" + q("%" + literal + "%");
}

export function taggedPostsFilter(tag: SiteTag) {
  const condition = tag.kind === "kit" && !siteKit(tag.value) ? "kitId=" + q(tag.value) : element("tags", tagKey(tag));
  const brand = tag.kind === "brand" ? " || kitId.brand=" + q(tag.value) : "";
  return 'status="published" && isAd=false && (' + condition + brand + ")";
}

export function taggedModelsFilter({ kind, value }: SiteTag) {
  const id = q(value);
  switch (kind) {
    case "brand": return "(brand=" + id + " || kitId.brand=" + id + ")";
    case "line": return "productLine=" + id;
    case "kit": return sharedAccount && siteKit(value) && siteLink(value)
      ? "owned_model_parts_via_ownedModelId.siteRef?=" + id : "kitId=" + id;
    case "part": return sharedAccount ? "owned_model_parts_via_ownedModelId.siteRef?=" + q("part:" + value)
      : "owned_model_parts_via_ownedModelId.modPartId?=" + id;
    case "market": return element("marketPartIds", value);
  }
}

function slice(items: Entry[], page: number): Results {
  return { items: items.slice((page - 1) * size, page * size), total: items.length };
}

// 老帖子和藏品可能只选了型号。按关联型号的厂商收窄候选，使用资料库的系列规则，
// 不用标题关键词推断。先取索引，按创建顺序去重分页后再拉本页内容。
async function linePage(collection: "posts" | "owned_models", tag: SiteTag, page: number, fields: string) {
  const posts = collection === "posts";
  const delegated = !posts && sharedAccount && !!toolUserId();
  const visible = posts ? 'status="published" && isAd=false'
    : delegated ? 'legacyId!="" && isPublic=true && reviewKey=""' : 'legacyId!=""';
  const exact = posts ? element("tags", tagKey(tag)) : taggedModelsFilter(tag);
  const brand = tag.value.split(" · ")[0];
  // 国际库只保留共享型号的同号外键，品牌与产品线必须到共享库确认。
  const links = delegated ? await publicKitLinks() : [];
  const byKit = sharedAccount && posts ? 'kitId!="" || tags~"乐模 型号/kit:"' : "kitId.brand=" + q(brand);
  const source = !posts && sharedAccount ? (delegated ? toolPb() : toolPublic()) : pb();
  const index = (legacy: boolean) => source.collection(collection).getFullList<Row>({
    filter: sharedAccount && !posts ? visible : visible + " && (" + (legacy ? byKit : exact + " || " + byKit) + ")",
    fields: "id,kitId," + (posts ? "tags" : "productLine,brand,created"), sort: "-created,id", requestKey: rk(),
  });
  const rows = await index(false).catch(error => {
    if (posts || error.status !== 400) throw error;
    return index(true);
  });
  const exactTag = tagKey(tag);
  const direct = (row: Row) => posts ? Array.isArray(row.tags) && row.tags.includes(exactTag) : tag.kind === "brand" ? row.brand === tag.value : row.productLine === tag.value;
  const versions = [...new Set(rows.filter(row => row.kitId && !siteKit(String(row.kitId)) && !direct(row)).map(row => String(row.kitId)))];
  const related = new Set<string>();
  for (let i = 0; i < versions.length; i += 40) {
    const batch = await (sharedAccount ? toolPb() : pb()).collection("kits").getList<Kit>(1, 40, {
      filter: versions.slice(i, i + 40).map(id => "id=" + q(id)).join(" || "),
      fields: "id,name,brand,productNo,aliases,sourceUrl,grade,productType", skipTotal: true, requestKey: rk(),
    });
    for (const kit of batch.items) if (matchesFamily(tag, kit)) related.add(kit.id);
  }
  const local = new Map<string,string[]>();
  for (const {ownedModelId,siteRef} of links) {
    const refs = local.get(ownedModelId) ?? [];
    refs.push(siteRef);
    local.set(ownedModelId,refs);
  }
  if (sharedAccount && posts) {
    for (const row of rows) {
      if (direct(row) || !Array.isArray(row.tags)) continue;
      const keys = row.tags.flatMap(value => {
        const ref = typeof value === "string" && readTagKey(value);
        return ref && ref.kind === "kit" && siteKit(ref.value) ? [ref.value] : [];
      });
      if (keys.length) local.set(String(row.id),keys);
    }
  }
  const family = await familySiteIds(tag,[...local.values()].flat());
  const localMatch = (id:string) => local.get(id)?.some(key => family.has(key));
  const matches = rows.filter(row => direct(row) || related.has(String(row.kitId)) || localMatch(String(row.id)));
  if (links.length) {
    // 先在授权关系表取公开展品 ID。只补查未按品牌命中的展品，不让匿名查询探测站外编号。
    const known = new Set(matches.map(row => String(row.id)));
    const extra = [...local.keys()].filter(id => !known.has(id) && localMatch(id));
    for (let i = 0; i < extra.length; i += 40) {
      const batch = await source.collection(collection).getList<Row>(1,40,{
        filter: visible + " && (" + extra.slice(i,i+40).map(id => "id=" + q(id)).join(" || ") + ")",
        fields:"id,created", requestKey:rk(), skipTotal:true,
      });
      matches.push(...batch.items);
    }
    if (extra.length) matches.sort((a,b) => String(b.created).localeCompare(String(a.created)) || String(a.id).localeCompare(String(b.id)));
  }
  const selected = matches.slice((page - 1) * size, page * size);
  if (!selected.length) return { items: [] as Row[], totalItems: matches.length };
  const result = await source.collection(collection).getList<Row>(1, size, {
    filter: visible + " && (" + selected.map(row => "id=" + q(String(row.id))).join(" || ") + ")",
    fields, sort: "-created,id", requestKey: rk(), skipTotal: true,
  });
  return { items: result.items, totalItems: matches.length };
}

export async function taggedPosts(tag: SiteTag, page: number): Promise<Results> {
  if (toolsOnly) return { total:0, items:[] };
  const link = (id: string) => "/posts/" + encodeURIComponent(id);
  if (!(await remoteBoot())) {
    if (!isIntentionalMock()) throw new Error("帖子暂时无法加载");
    const { mockPosts } = await import("../mock/posts");
    return slice(mockPosts.filter(p => (!p.status || p.status === "published") && !p.isAd &&
      (tag.kind === "kit" ? p.kitId === tag.value : p.siteTags?.includes(tagKey(tag))))
      .map(p => ({ title: p.title, href: link(p.id), by: p.authorName, cover: p.covers[0] })), page);
  }
  const fields = "id,legacyId,collectionId,collectionName,board,kind,title,authorId,authorName,authorAvatar,time,lastReplyTime,photo,covers,status,isAd";
  const result = tag.kind === "line" || (sharedAccount && tag.kind === "brand") ? await linePage("posts", tag, page, fields)
    : await pb().collection("posts").getList<Row>(page, size, {
      filter: taggedPostsFilter(tag), sort: "-created,id", requestKey: rk(), fields,
    });
  const posts = parsePostRows(result.items.filter(p => p.status === "published" && !p.isAd));
  return { total: result.totalItems, items: posts.map(p => ({
    title: p.title, href: link(p.id), by: p.authorName, cover: p.covers.find(c => c.url) ?? p.covers[0],
  })) };
}

export async function taggedModels(tag: SiteTag, page: number): Promise<Results> {
  const scoped = tag.kind === "kit" && siteKit(tag.value) ? tag.value
    : sharedAccount && tag.kind === "part" ? "part:" + tag.value : "";
  if (scoped && (!sharedAccount || !siteLink(scoped) || !toolUserId())) return { total:0, items:[] };
  if (!(await remoteBoot())) {
    if (!isIntentionalMock()) throw new Error("藏品暂时无法加载");
    return { total: 0, items: [] };
  }
  // 仅取公开展品页所需字段，私人备注、入手价和制作日志均不进入聚合页。
  const fields = "id,legacyId,collectionId,collectionName,ownerId,modelName,photo";
  const client = scoped || (sharedAccount && (tag.kind === "brand" || tag.kind === "line") && toolUserId()) ? toolPb() : sharedAccount ? toolPublic() : pb();
  const result = scoped ? await linkedModels(scoped, page, size, fields)
    : tag.kind === "line" || (sharedAccount && tag.kind === "brand") ? await linePage("owned_models", tag, page, fields)
    : await client.collection("owned_models").getList<Row>(page, size, {
      filter: 'legacyId!="" && ' + taggedModelsFilter(tag), sort: "-created,id", requestKey: rk(), fields,
    }).catch(error => {
      if (tag.kind !== "market" || error.status !== 400) throw error;
      return { items: [] as Row[], totalItems: 0 };
    });
  const owners = [...new Set(result.items.map(r => String(r.ownerId)))];
  const users = owners.length ? await client.collection("users").getList<Row>(1, size, {
    fields: "id,handle,name", filter: owners.map(id => "id=" + q(id)).join(" || "), requestKey: rk(),
  }) : null;
  const byId = new Map(users?.items.map(u => [u.id, u]));
  return { total: result.totalItems, items: result.items.flatMap(row => {
    const user = byId.get(row.ownerId);
    if (!user?.handle) return [];
    return [{ title: String(row.modelName), by: String(user.name || user.handle), image: derivePhotoUrl(row, "640x0"),
      href: "/u/" + encodeURIComponent(String(user.handle)) + "/collectibles/" + encodeURIComponent(String(row.legacyId)) }];
  }) };
}

export function partEntry(part: ModPart): Entry {
  return { href: "/mod-parts/" + encodeURIComponent(part.id), title: part.title, by: part.authorName || "站内作品",
    image: part.effectPhotos[0]?.url };
}

export function inFamily(tag: SiteTag, scope: string) {
  return scope === tag.value || scope.startsWith(tag.value + " · ");
}

// 产品线标签页展示全系、细分样式和单款作品；适配筛选仍只展示适用于所选范围的作品。
async function familyParts(tag: SiteTag, page: number): Promise<Results> {
  if (!(await remoteBoot())) {
    if (!isIntentionalMock()) throw new Error("改件暂时无法加载");
    const { mockModParts } = await import("../mock/modparts");
    const kits = await kitsByIds(mockModParts.flatMap(p => p.kitIds));
    return slice(mockModParts.filter(p => kits.some(k => p.kitIds.includes(k.id) && matchesFamily(tag, k))).map(partEntry), page);
  }
  const [links, scopes] = await Promise.all([
    pb().collection("mod_part_kits").getFullList<Row>({ fields: "kitId,partId", requestKey: rk() }),
    pb().collection("mod_parts").getFullList<Row>({
      fields: "id,fitScopes", filter: 'status="published" && fitScopes:each?~' + q(tag.value), requestKey: rk(),
    }).catch(error => { if (error.status === 400) return [] as Row[]; throw error; }),
  ]);
  const matches = new Set(scopes.filter(row => Array.isArray(row.fitScopes) && row.fitScopes.some(s => inFamily(tag, s))).map(r => String(r.id)));
  if (links.length) {
    const brand = tag.value.split(" · ")[0];
    const kits = await (sharedAccount ? toolPb() : pb()).collection("kits").getFullList<Kit>({
      filter: sharedAccount ? undefined : "brand=" + q(brand), requestKey: rk(),
      fields: tag.kind === "brand" ? "id,brand" : "id,name,brand,productNo,aliases,sourceUrl,grade,productType",
    });
    const ids = await familySiteIds(tag,links.map(row => String(row.kitId)));
    for (const kit of kits) if (matchesFamily(tag,kit)) ids.add(kit.id);
    for (const row of links) if (ids.has(String(row.kitId))) matches.add(String(row.partId));
  }
  // 链接表可能还有已下架作品。只交付公开记录，避免在分页总数中泄露草稿。
  const ids = [...matches];
  const published: { id: string; time: string }[] = [];
  for (let i = 0; i < ids.length; i += 40) {
    const rows = await pb().collection("mod_parts").getList<Row>(1, 40, {
      fields: "id,created", filter: 'status="published" && (' + ids.slice(i, i + 40).map(id => "id=" + q(id)).join(" || ") + ")",
      sort: "-created,id", requestKey: rk(), skipTotal: true,
    });
    published.push(...rows.items.map(row => ({ id: String(row.id), time: String(row.created) })));
  }
  published.sort((a, b) => b.time.localeCompare(a.time) || a.id.localeCompare(b.id));
  const selected = published.slice((page - 1) * size, page * size).map(row => row.id);
  const parts = await getPublishedModPartsByIds(selected);
  parts.sort((a, b) => selected.indexOf(a.id) - selected.indexOf(b.id));
  return { items: parts.map(partEntry), total: published.length };
}

async function familySiteIds(tag:SiteTag, refs:string[]) {
  const keys = [...new Set(refs.filter(key => siteKit(key) && siteLink(key)))];
  if (!sharedAccount || !keys.length || !toolUserId()) return new Set<string>();
  const rows = await siteKitBatch(keys);
  return new Set(rows.filter(row => matchesFamily(tag,{...row,name:row.title})).map(row => row.id));
}

function matchesFamily(tag: SiteTag, kit: Kit) {
  return tag.kind === "brand" ? kit.brand === tag.value : kitLines(kit).some(line => kit.brand + " · " + line === tag.value);
}

// 页面按需提供市场目录。这里只依赖查询和链接生成，不加载改件界面。
type Offer = { title: string; platform: "jd" | "xianyu" | "taobao"; price?: string; image: string; via?: unknown };
type Market<T extends Offer> = {
  marketByIds(ids: string[]): T[];
  familyOffers(matches: (scope: string) => boolean): T[];
  marketHref(product: T): string;
};

export async function taggedParts<T extends Offer>(
  tag: SiteTag, page: number, loadMarket: () => Promise<Market<T>>, kit?: Kit,
): Promise<Results> {
  if (tag.kind === "part") {
    const parts = await getPublishedModPartsByIds([tag.value]);
    return slice(parts.map(partEntry), page);
  }
  if (tag.kind === "kit" && siteKit(tag.value)) {
    if (!sharedAccount || !siteLink(tag.value)) return {items:[],total:0};
    const pageResult = await listModPartsPage({kitId:tag.value,page,perPage:size,strict:true});
    return {items:pageResult.parts.map(partEntry),total:pageResult.totalItems};
  }
  const market = await loadMarket();
  const offers = tag.kind === "market" ? market.marketByIds([tag.value])
    : market.familyOffers(scope => kit ? kitFitScopes(kit).includes(scope) : inFamily(tag, scope));
  const remote = tag.kind === "kit" ? await listModPartsPage({ kitId: tag.value, page, perPage: size, strict: true })
    : undefined;
  const result: Results = remote ? { items: remote.parts.map(partEntry), total: remote.totalItems }
    : tag.kind === "market" ? { items: [], total: 0 } : await familyParts(tag, page);
  const offset = Math.max(0, (page - 1) * size - result.total);
  const available = Math.max(0, Math.min(size, page * size - result.total));
  for (const item of offers.slice(offset, offset + available)) {
    const shop = item.via ? "淘宝" : ({ jd: "京东", xianyu: "闲鱼", taobao: "淘宝" })[item.platform];
    result.items.push({ href: market.marketHref(item), title: item.title, by: shop + (item.price ? " · ¥" + item.price : ""),
      image: item.image, external: true, via: !!item.via });
  }
  return { items: result.items, total: result.total + offers.length };
}
