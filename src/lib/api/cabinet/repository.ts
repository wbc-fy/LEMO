import { pb, pbPublic, sessionUserId } from "../../pocketbase";
import type { OwnedModel } from "../../types";
import { q, remoteBoot, rk } from "../core";
import type { Row } from "../core";
import { CabinetConflict, checkOwner, ownerFilter, versionOptions } from "../core/owner-record";
import { listPage, listPreview } from "../core/records";
import type { CabinetPageQuery } from "./filters";
import { ownedQuery, virtualQuery, setQuery } from "./filters";

/** 展柜远端仓库。这里保留表名、真实行号、版本参数与客户端选择。 */
type CabinetTable = "owned_models" | "virtual_collectibles" | "collection_sets";
export type CabinetItem = { id: string; ownerId: string };

/** 优先识别字段错误码，兼容升级前的服务端。 */
export function isVersionConflict(err: unknown): boolean {
  const st = (err as { status?: number })?.status;
  const msg =
    (err as { response?: { message?: string } })?.response?.message ??
    (err as { message?: string })?.message ??
    "";
  const data = (err as { response?: { data?: { expectedUpdatedAt?: { code?: string } } } })?.response?.data;
  return st === 400 && (data?.expectedUpdatedAt?.code === "cabinet_conflict" || msg.includes("别的设备"));
}

export function checkReceipt(item: CabinetItem, row: Row) {
  checkOwner(item.ownerId);
  if (!row.id || !row.updated || row.ownerId !== item.ownerId || (row.legacyId || row.id) !== item.id)
    throw new CabinetConflict("无法确认保存结果，请刷新后核对");
}

export function createRecord(table: CabinetTable, data: Row) {
  return pb().collection(table).create<Row>(data);
}

export function updateRecord(table: CabinetTable, rowId: string, data: Row, base?: string) {
  return pb().collection(table).update<Row>(rowId, data, versionOptions(base));
}

export function modelPage(ownerId: string, page: number, perPage: number, query: CabinetPageQuery, legacy: boolean) {
  // 浏览器查看其他玩家的展柜时必须使用匿名客户端。
  const client = typeof window === "undefined" || sessionUserId() === ownerId ? pb() : pbPublic();
  return listPage("owned_models", page, perPage, ownedQuery(ownerId, query, legacy), client);
}

export function virtualPage(ownerId: string, page: number, perPage: number, query: CabinetPageQuery) {
  return listPage("virtual_collectibles", page, perPage, virtualQuery(ownerId, query));
}

export function setPage(handle: string, page: number, perPage: number, query: CabinetPageQuery) {
  return listPage("collection_sets", page, perPage, setQuery(handle, query));
}

/** 供全柜合并及离线副本使用。分页与部分投影有各自的入口。 */
export function ownerRows(table: CabinetTable, owner: string) {
  const field = table === "collection_sets" ? "ownerHandle" : "ownerId";
  return pb().collection(table).getFullList<Row>({
    filter: field + "=" + q(owner), sort: "-created,id", requestKey: rk(),
  });
}

export function kitRows(ownerId: string) {
  return pb().collection("owned_models").getFullList<Row>({
    filter: `ownerId=${q(ownerId)}`, fields: "id,legacyId,kitId", requestKey: rk(),
  });
}

export function findPublicSet(ownerHandle: string, setId: string) {
  return pbPublic().collection("collection_sets").getFirstListItem<Row>(
    "legacyId=" + q(setId) + " && ownerHandle=" + q(ownerHandle), { requestKey: rk() },
  );
}

/** 仅当公开展柜跨页且打开筛选时读取候选项，不拉取图片和私密字段。 */
export async function getCabinetFacets(ownerId: string) {
  await remoteBoot();
  return pb().collection("owned_models").getFullList<Pick<OwnedModel, "modelName" | "brand" | "productLine" | "craftNote" | "status">>({
    filter: `ownerId=${q(ownerId)}`,
    fields: "id,modelName,brand,productLine,craftNote,status",
    requestKey: rk(),
  });
}

export async function removeRemoteModel(id: string, ownerId: string) {
  const checkOwner = () => {
    if (sessionUserId() !== ownerId) throw new Error("账号状态已变化，请重新登录后再试");
  };
  checkOwner();
  // 与 withId 一致。没有 legacyId 的旧记录使用真实 id，同一用户若有歧义则停止。
  const client = pb();
  const items = await listPreview("owned_models", 2, {
    filter: ownerFilter(ownerId, id),
    fields: "id",
  }, client).catch(() => { throw new Error("无法核对云端藏品，请联网后重试"); });
  checkOwner();
  if (items.length > 1) throw new Error("检测到重复藏品编号，已停止删除，请联系管理员");
  if (items.length) {
    const rowId = items[0].id;
    if (typeof rowId !== "string" || !rowId || !await client.collection("owned_models").delete(rowId, { requestKey: rk() }).catch(() => false)) {
      throw new Error("未能确认云端删除，已保留本机记录，请刷新后重试");
    }
  } else {
    // 列表规则可能把失效身份过滤成 200 空页。验真当前凭据，不能覆盖期间切换的会话。
    const token = client.authStore?.token;
    const path = token?.startsWith("lweb_") ? "/api/lemo/international/identity" : "/api/collections/users/auth-refresh";
    const auth = await client.send<{ record?: { id?: string } }>(path, {
      method: "POST", requestKey: rk(), query: { fields: "record.id" }, cache: "no-store", redirect: "error",
      ...(token ? { headers: { Authorization: token } } : {}),
    }).catch(() => null);
    if (auth?.record?.id !== ownerId) throw new Error("无法确认当前账号，已保留本机记录，请重新登录后再试");
  }
  checkOwner();
}

/** 只给分享页补齐一批已引用的藏品，允许旧编号和真实行号。 */
export function showcaseRows(table: "owned_models" | "virtual_collectibles", owner: string, ids: string[]) {
  const filter = "ownerId=" + q(owner) + " && (" + ids
    .map(id => "(legacyId=" + q(id) + " || id=" + q(id) + ")").join(" || ") + ")";
  return pb().collection(table).getFullList<Row>({ filter, requestKey: rk(), cache: "no-store" });
}

/** 收藏集按关联的真实行号读取，不携带柜主会话。 */
export function publicModelRows(ownerId: string, ids: string[]) {
  const filter = "ownerId=" + q(ownerId) + " && (" + ids.map(id => "id=" + q(id)).join(" || ") + ")";
  return pbPublic().collection("owned_models").getFullList<Row>({ filter, requestKey: rk(), cache: "no-store" });
}

export function findPublicModel(ownerId: string, legacyId: string) {
  const client = typeof window === "undefined" ? pb() : pbPublic();
  return client.collection("owned_models").getFirstListItem<Row>(
    ownerFilter(ownerId, legacyId) + ' && isPublic=true && reviewKey=""',
    { requestKey: rk(), cache: "no-store" },
  );
}

export function saveStage(previous: string[], ids: string[]) {
  return pb().send("/api/lemo/cabinet/stage", {
    method: "PUT", body: { previous, ids }, requestKey: rk(),
  });
}

export function removeTag(owner: string, id: string) {
  checkOwner(owner);
  return pb().collection("owned_model_parts").delete(id);
}

export function addTag(owner: string, ownedModelId: string, tag: { modPartId: string } | { note: string }) {
  checkOwner(owner);
  return pb().collection("owned_model_parts").create({ ownedModelId, ...tag });
}
