import { resolveTags, usable, type Decision } from "../../kitTags/model";
import { readSitePages } from "@lemo/model-library/kitCatalog";
import { pb, toolPb, toolUserId, toolPublic, sessionUserId } from "../../pocketbase";
import { changes, kitReference, relationKey, retainedLink, siteKit, siteLink, validModelLinks } from "@lemo/cabinet/links";
import { checkedRead, reader, readOwner } from "./identity";
import { sharedAccount } from "../core/site-routing";
import { apiConfig } from "../../config";
import type { CoverStyle, Kit } from "../../types";
import { derivePhotoList, q, remoteBoot, rk, type Row } from "../core";
import { addTag, removeTag } from "./repository";
import { ownerFilter, ownerRecord } from "../core/owner-record";
import { listAllRows, listPreview, listRowsByIds } from "../core/records";

/* ---------- M2-b 改件标签（owned_model_parts，迁移 1794700000） ----------
 * 关系链接表：藏品 × 改件（relation 字段，PB 保证目标存在 + cascadeDelete 防孤儿）；
 * 归属靠跨集合规则 ownedModelId.ownerId = 本人（零钩子）；读全公开（条目页反向展要游客可读）。
 * 自由文本兜底行 = modPartId 空 + note 非空（D4：未收录改件也能记一句）。 */
export interface OwnedModTag {
  id: string;
  modPartId: string;
  note: string;
}

export async function listModTagsByRow(rowId: string, strict = false): Promise<OwnedModTag[]> {
  try {
    // 对账需要全部标签，不能把预览上限当作已有关系总数。
    const rows = await listAllRows("owned_model_parts", "ownedModelId=" + q(rowId));
    return rows.map((r) => ({
      id: String(r.id ?? ""),
      modPartId: relationKey({id:String(r.id), modPartId:String(r.modPartId ?? ""), siteRef:String(r.siteRef ?? "")}, sharedAccount),
      note: String(r.note ?? ""),
    }));
  } catch (error) {
    if (strict) throw error;
    return [];
  }
}

export async function listModTagsByLegacy(legacyId: string, strict = false, owner = sessionUserId()): Promise<OwnedModTag[]> {
  if (!owner || apiConfig.backend === "mock") return [];
  if (strict) {
    const row = await ownerRecord("owned_models", owner, legacyId);
    return row ? listModTagsByRow(row.id, true) : [];
  }
  try {
    const items = await listPreview<{ id: string }>("owned_models", 2, {
      filter: ownerFilter(readOwner(owner), legacyId), fields: "id",
    }, sharedAccount ? reader(owner) : undefined);
    return items.length === 1 ? listModTagsByRow(items[0].id) : [];
  } catch { return []; }
}

/** 提交后对账同步：想要的 = modPartIds 各一行 + note 非空时一行自由文本。
 *  失败返回 false，在线表单只重试关系，离线队列等所有关系确认再出队。 */
export async function syncOwnedModTags(
  legacyId: string, modPartIds: string[], note: string, owner = sessionUserId(),
  baseline?: readonly string[], before?: readonly OwnedModTag[],
): Promise<boolean> {
  if (modPartIds.some(id => !retainedLink(id) && !!sharedAccount !== siteLink(id))) return false;
  const remote = await remoteBoot();
  if (!remote) return false;
  try {
    if (!owner) return false;
    const row = await ownerRecord("owned_models", owner, legacyId);
    if (!row) return false;
    if (!validModelLinks(String(row.kitId ?? ""), modPartIds)) return false;
    const existing = await listModTagsByRow(row.id, true);
    const plan = changes(existing, modPartIds, note, baseline);
    // 其他设备刚绑定的型号不能被旧表单覆盖，也不能让重试创建第二条型号关系。
    if (existing.some(link => kitReference(link.modPartId) && !modPartIds.includes(link.modPartId) &&
      !plan.remove.includes(link.id) && (row.kitId || modPartIds.some(kitReference)))) return false;
    const addedKit = plan.add.find(siteKit);
    // 更换型号已在主记录事务中完成。对账不能退回先增后删，也不能重建刚被另一台设备移除的型号。
    const currentKits = existing.filter(link => kitReference(link.modPartId));
    if (addedKit && (before || currentKits.length)) return false;
    if (before && currentKits.some(link => plan.remove.includes(link.id) &&
      !before.some(old => old.id === link.id && old.modPartId === link.modPartId))) return false;
    if (addedKit && !(await siteKitBatch([addedKit])).some(kit => kit.id === addedKit)) return false;
    for (const id of plan.add) {
      await addTag(owner, row.id, siteLink(id) ? { siteRef:id } : { modPartId:id });
    }
    if (plan.addNote) await addTag(owner, row.id, { note:plan.addNote });
    for (const id of plan.remove) {
      const key = existing.find(row => row.id === id)?.modPartId;
      await removeTag(owner, id, !!key && !!baseline?.includes(key));
    }
    return true;
  } catch {
    return false;
  }
}

/** M2-c 反向展：某改件被哪些藏品挂了标签（游客可读面，含自由文本行外的结构化行） */
export interface ModPartInstance {
  id: string;
  name: string;
  cover: CoverStyle | null;
  ownerHandle: string;
  ownerName: string;
}

const publicLinks = 'reviewKey="" && ownedModelId.isPublic=true && ownedModelId.reviewKey="" && ownedModelId.legacyId!=""';

// 同一型号可关联多个展品。只取工具端已公开、审核通过的链接，在本站按来源解析。
export async function publicKitLinks() {
  if (!sharedAccount || !toolUserId()) return [];
  return checkedRead(() => toolPb().collection("owned_model_parts").getFullList<{ownedModelId:string;siteRef:string}>({
    fields:"ownedModelId,siteRef", filter:publicLinks + ' && siteRef~"kit:"',
    requestKey:rk(), cache:"no-store",
  }));
}

// 先按同一关系行校验来源和审核状态，再取公开展品，避免用其他已审标签匹配待审关系。
export async function linkedModels(ref: string, page: number, perPage: number, fields: string) {
  if (!sharedAccount || !siteLink(ref) || !toolUserId()) return { items:[] as Row[], totalItems:0 };
  return checkedRead(async () => {
    const client = toolPb();
    const token = client.authStore.token;
    const links = await client.collection("owned_model_parts").getList<Row>(page, perPage, {
      fields:"ownedModelId", sort:"-created,id", requestKey:rk(), cache:"no-store",
      filter:publicLinks + ' && siteRef=' + q(ref),
    });
    const ids = links.items.map(row => String(row.ownedModelId));
    if (!token || client.authStore.token !== token) throw Error("账号已变化");
    const items = ids.length ? await listPreview("owned_models", perPage, {
      filter:'isPublic=true && reviewKey="" && (' + ids.map(id => "id=" + q(id)).join(" || ") + ")",
      fields, sort:"-created,id", cache:"no-store",
    }, client) : [];
    if (client.authStore.token !== token) throw Error("账号已变化");
    items.sort((a,b) => ids.indexOf(String(a.id)) - ids.indexOf(String(b.id)));
    return { items, totalItems:links.totalItems };
  });
}

async function instanceRows(partId: string) {
  if (sharedAccount) return (await linkedModels("part:" + partId, 1, 50, "id,ownerId,modelName,cover")).items;
  const tags = await listPreview("owned_model_parts", 50, { filter:"modPartId=" + q(partId), sort:"-created" });
  const ids = tags.map(t => String(t.ownedModelId ?? "")).filter(Boolean);
  return ids.length ? listPreview("owned_models", 50, { filter:ids.map(id => "id=" + q(id)).join(" || "), sort:"-created" }) : [];
}

export async function getModPartInstances(partId: string, strict = false): Promise<ModPartInstance[]> {
  if (sharedAccount && !siteLink("part:" + partId)) return [];
  const remote = await remoteBoot();
  // 详情页可区分加载失败与真实空结果。旧调用方保留离线容错。
  if (!remote || (sharedAccount && !toolUserId())) {
    if (strict) throw Error("关联展品暂时无法加载");
    return [];
  }
  try {
    const models = await instanceRows(partId);
    if (!models.length) return [];
    const ownerIds = [...new Set(models.map((m) => String(m.ownerId ?? "")))].filter(Boolean);
    const users = sharedAccount
      ? ownerIds.length ? await listPreview("users", 50, { filter: ownerIds.map(id => "id=" + q(id)).join(" || "),
          fields:"id,handle,name" }, toolPb()) : []
      : await listRowsByIds("users", ownerIds, "id,handle,name");
    const userById = new Map(users.map((u) => [String(u.id), u]));
    return models.map((m) => {
      const owner = userById.get(String(m.ownerId ?? ""));
      const coverRaw = m.cover as CoverStyle | string | null;
      const cover = typeof coverRaw === "string" ? (JSON.parse(coverRaw || "null") as CoverStyle | null) : coverRaw;
      return {
        id: String(m.id ?? ""),
        name: String(m.name ?? m.modelName ?? "藏品"),
        cover: cover ?? null,
        ownerHandle: String(owner?.handle ?? ""),
        ownerName: String(owner?.name ?? ""),
      };
    });
  } catch (error) {
    if (strict) throw error;
    return [];
  }
}

export type SiteKitSummary = { id: string; title: string };
export type SiteKitInfo = SiteKitSummary & Omit<Kit,"name"> & {photo?:string[];review?:Omit<Decision,"kit">};

export async function requestKits<T extends SiteKitSummary>(query: {q:string; page:number} | {id:string; detail?:1; tags?:1} | {ids:string;covers?:1} | {catalog:1;page:number;revision?:string;covers?:1;tags?:1}) {
  if (!sharedAccount || !sessionUserId()) throw Error("请先登录");
  const client = pb(), token = client.authStore.token;
  const result = await client.send<{items:T[];more:boolean;related?:SiteKitSummary[];revision?:string;unchanged?:boolean}>("/api/lemo/site-kits", {
    method:"GET", query, requestKey:null, cache:"no-store",
  });
  if (!token || client.authStore.token !== token) throw Error("账号已变化，请重新打开");
  const scoped = <K extends SiteKitSummary>(row: K) => {
    const id = "kit:" + row.id;
    if (!siteLink(id) || !row.title) throw Error("无效的本站型号");
    return { ...row, id };
  };
  return { revision:result.revision, unchanged:result.unchanged, items:result.items.map(scoped), more:result.more, related:(result.related ?? []).map(scoped) };
}

export function siteKits(query: {q:string; page:number} | {id:string}) {
  return requestKits<SiteKitSummary>(query);
}

// 图片和型号保持同源，绝不能让共享库同号图片补位。
export function withSitePhotos(row: SiteKitInfo) {
  const photos = row.photo?.length ? derivePhotoList({
    collectionName:"kits", siteCatalog:true, id:row.id.slice(4), photo:row.photo,
  }) : [];
  return { ...row, photos, imageUrl: photos[0]?.url };
}

// 本站目录不写入共享索引或持久缓存，换号中断整次分页。
export function createSiteCatalogReader() {
  let previous: { token:string; revision:string; items:Kit[] } | undefined;
  return async ():Promise<Kit[]> => {
    const token = pb().authStore.token;
    if (previous?.token !== token) previous = undefined;
    const cached = previous;
    const {revision,items} = await readSitePages<Kit>(async page => {
      const response = await requestKits<SiteKitInfo>({
        catalog:1,tags:1, page, covers:1, ...(page === 1 && cached ? {revision:cached.revision} : {}),
      });
      if (!token || pb().authStore.token !== token) throw Error("账号已变化");
      return {...response, items:response.items.map(({review,...row}) => {
        const searchTags = review ? resolveTags(row.id,review.edition,[],{...review,kit:row.id})
          .tags.filter(usable).flatMap(tag=>[tag.label,...tag.aliases]) : [];
        return {...withSitePhotos(row), name:row.title, searchTags};
      })};
    },cached);
    previous = revision ? {token,revision,items} : undefined;
    return items;
  };
}

export async function siteKitBatch(keys:string[], covers = false) {
  const items:SiteKitInfo[] = [];
  const token = pb().authStore.token;
  for (let i=0;i<keys.length;i+=20) {
    const ids = keys.slice(i,i+20);
    if (!ids.every(key => siteLink(key) && key.startsWith("kit:"))) throw Error("本站型号编号无效");
    const result = await requestKits<SiteKitInfo>({ ids:ids.map(id=>id.slice(4)).join(","), ...(covers ? {covers:1} : {}) });
    if (pb().authStore.token !== token || result.items.some(row => !ids.includes(row.id))) throw Error("型号关联已变化");
    items.push(...result.items.map(withSitePhotos));
  }
  return items;
}

export async function siteKitDetail(key: string) {
  if (!siteLink(key) || !key.startsWith("kit:")) throw Error("无效的本站型号");
  const { items, related } = await requestKits<SiteKitInfo>({ id:key.slice(4), detail:1 });
  if (items.length !== 1 || items[0].id !== key) return null;
  const row = items[0];
  return { kit:{ ...withSitePhotos(row), name:row.title }, related };
}

export async function originalPartName(key: string) {
  if (!sharedAccount || !retainedLink(key) || !key.startsWith("local:")) return;
  const row = await toolPublic().collection("mod_parts").getOne(key.slice(6), {
    fields:"id,title,status", requestKey:null, cache:"no-store",
  });
  return row.status === "published" && row.id === key.slice(6) ? String(row.title) : undefined;
}
