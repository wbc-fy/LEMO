import type PocketBase from "pocketbase";
import type { ListResult, RecordListOptions } from "pocketbase";
import type { Row } from "@lemo/api-client/records";
import type { OwnedModel } from "@lemo/api-client/domain";
import type { CabinetPageQuery, cabinetQueries } from "./filters";
import type { createCabinetIdentity } from "./identity";

type Read = Pick<RecordListOptions, "filter" | "sort" | "fields">;
type Repository = Omit<ReturnType<typeof createCabinetIdentity>, "siteRow"> & ReturnType<typeof cabinetQueries> & {
  sharedAccount(): boolean;
  sessionUserId(): string | null;
  sessionHandle(): string | null;
  q(value: string): string;
  remoteBoot(): Promise<boolean>;
  rk(): string;
  conflict(message: string): Error;
  checkOwner(owner: string): void;
  ownerFilter(owner: string, id: string): string;
  versionOptions(base?: string): { query: { expectedUpdatedAt: string }; requestKey: string };
  listPage(table: string, page: number, perPage: number, opts: Read, client?: PocketBase): Promise<ListResult<Row>>;
  listPreview(table: string, limit: number, opts: Read, client: PocketBase): Promise<Row[]>;
};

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

export function createCabinetRepository({
  sharedAccount, sessionUserId, sessionHandle, checkedRead, cabinetClient, cabinetData, cabinetOwner, cabinetPublic,
  reader, readOwner, q, remoteBoot, rk, conflict, checkOwner, ownerFilter, versionOptions, listPage, listPreview,
  ownedQuery, virtualQuery, setQuery,
}: Repository) {
  function checkReceipt(item: CabinetItem, row: Row) {
    checkOwner(item.ownerId);
    if (!row.id || !row.updated || row.ownerId !== cabinetOwner(item.ownerId) || (row.legacyId || row.id) !== item.id)
      throw conflict("无法确认保存结果，请刷新后核对");
  }

  function createRecord(table: CabinetTable, data: Row) {
    return cabinetClient().collection(table).create<Row>(cabinetData(data));
  }

  function updateRecord(table: CabinetTable, rowId: string, data: Row, base?: string) {
    return cabinetClient().collection(table).update<Row>(rowId, cabinetData(data), versionOptions(base));
  }

  // 跨站仓库只允许排序枚举进入查询构造器，关键词、品牌、标签和状态均留在本机。
  function remoteQuery(query: CabinetPageQuery): CabinetPageQuery {
    return sharedAccount() ? { sortKey: query.sortKey, sortDir: query.sortDir } : query;
  }

  function modelPage(ownerId: string, page: number, perPage: number, query: CabinetPageQuery, legacy: boolean, publicOnly = false) {
    // 公开链接的 ownerId 已由国内公开 handle 解析，不能被当前查看者的站点身份重新解释。
    if (sharedAccount() && publicOnly) {
      const options = ownedQuery(ownerId, remoteQuery(query), legacy);
      options.filter += ' && isPublic=true && reviewKey=""';
      return listPage("owned_models", page, perPage, options, cabinetPublic());
    }
    // 浏览器查看其他玩家的展柜时必须使用匿名客户端。
    const client = sharedAccount() ? reader(ownerId) : typeof window === "undefined" || sessionUserId() === ownerId ? cabinetClient() : cabinetPublic();
    return checkedRead(() => listPage("owned_models", page, perPage, ownedQuery(readOwner(ownerId), remoteQuery(query), legacy), client));
  }

  function virtualPage(ownerId: string, page: number, perPage: number, query: CabinetPageQuery, publicOnly = false) {
    if (sharedAccount() && publicOnly) {
      const options = virtualQuery(ownerId, remoteQuery(query));
      options.filter += ' && isPublic=true && reviewKey=""';
      return listPage("virtual_collectibles", page, perPage, options, cabinetPublic());
    }
    return checkedRead(() => listPage("virtual_collectibles", page, perPage, virtualQuery(readOwner(ownerId), remoteQuery(query)), sharedAccount() ? reader(ownerId) : undefined));
  }

  function setPage(handle: string, page: number, perPage: number, query: CabinetPageQuery) {
    const options = setQuery(handle, remoteQuery(query));
    if (sharedAccount()) options.filter += ' && reviewKey=""';
    return checkedRead(() => listPage("collection_sets", page, perPage, options, sharedAccount() ? cabinetPublic() : undefined));
  }

  /** 供全柜合并及离线副本使用。分页与部分投影有各自的入口。 */
  function ownerRows(table: CabinetTable, owner: string) {
    const byHandle = table === "collection_sets";
    if (sharedAccount() && byHandle) {
      // 本人页传入站点资料的 handle，国内 PB 会用国内资料重写 ownerHandle。
      // 只对当前配对账号的两种本人标识使用认证读取。其他人的 handle 仍走匿名查询。
      const site = sessionUserId();
      const own = site && owner && (owner === sessionHandle() || owner === cabinetClient().authStore.record?.handle);
      if (site && own) {
        const remote = cabinetOwner(site);
        return checkedRead(async () => {
          const rows = await cabinetClient().collection(table).getFullList<Row>({
            filter: "ownerId=" + q(remote), sort: "-created,id", requestKey: rk(),
          });
          if (rows.some(row => row.ownerId !== remote)) throw Error("无法核对收藏集归属");
          // 保留工具端 ownerId 交给 mapSet 统一转换，不能在这里提前替换两次。
          return rows.map(row => ({ ...row, ownerHandle: owner }));
        });
      }
    }
    const field = byHandle ? "ownerHandle" : "ownerId";
    const client = byHandle ? (sharedAccount() ? cabinetPublic() : cabinetClient()) : reader(owner);
    return checkedRead(() => client.collection(table).getFullList<Row>({
      filter: field + "=" + q(byHandle ? owner : readOwner(owner)), sort: "-created,id", requestKey: rk(),
    }));
  }

  function kitRows(ownerId: string) {
    return checkedRead(async () => {
      const db = reader(ownerId);
      const owner = q(readOwner(ownerId));
      const rows = await db.collection("owned_models").getFullList<Row>({
        filter: "ownerId=" + owner, fields: "id,legacyId,kitId", requestKey: rk(),
      });
      if (!sharedAccount() || ownerId !== sessionUserId() || !rows.some(row => !row.kitId)) return rows;
      // 仅查询本人的关系。私有展品也可参与自己的推荐，不能复用公开反查。
      const links = await db.collection("owned_model_parts").getFullList<{ownedModelId:string;siteRef:string}>({
        filter: 'ownedModelId.ownerId=' + owner + ' && siteRef~"kit:"', fields:"ownedModelId,siteRef", requestKey:rk(),
      });
      const byModel = new Map(links.map(link => [link.ownedModelId,link.siteRef]));
      return rows.map(row => row.kitId ? row : {...row,kitId:byModel.get(String(row.id)) || ""});
    });
  }

  function findPublicSet(ownerHandle: string, setId: string) {
    return cabinetPublic().collection("collection_sets").getFirstListItem<Row>(
      "legacyId=" + q(setId) + " && ownerHandle=" + q(ownerHandle), { requestKey: rk() },
    );
  }

  /** 仅当公开展柜跨页且打开筛选时读取候选项，不拉取图片和私密字段。 */
  async function getCabinetFacets(ownerId: string) {
    await remoteBoot();
    // 跨页筛选面板仅用于公开展柜。公开编号与查看者站点编号重合时也不得借用本人身份。
    const client = sharedAccount() ? cabinetPublic() : reader(ownerId);
    return client.collection("owned_models").getFullList<Pick<OwnedModel, "modelName" | "brand" | "productLine" | "craftNote" | "status">>({
      filter: sharedAccount() ? `ownerId=${q(ownerId)} && isPublic=true && reviewKey=""` : `ownerId=${q(readOwner(ownerId))}`,
      fields: "id,modelName,brand,productLine,craftNote,status",
      requestKey: rk(),
    });
  }

  async function removeRemoteModel(id: string, ownerId: string) {
    const checkOwner = () => {
      if (sessionUserId() !== ownerId) throw new Error("账号状态已变化，请重新登录后再试");
    };
    checkOwner();
    // 与 withId 一致。没有 legacyId 的旧记录使用真实 id，同一用户若有歧义则停止。
    const remoteOwner = cabinetOwner(ownerId);
    const client = cabinetClient();
    const items = await listPreview("owned_models", 2, {
      filter: ownerFilter(remoteOwner, id),
      fields: "id",
    }, client).catch(() => { throw new Error("无法核对云端藏品，请联网后重试"); });
    checkOwner();
    if (cabinetOwner(ownerId) !== remoteOwner) throw Error("账号已切换");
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
      if (auth?.record?.id !== remoteOwner) throw new Error("无法确认当前账号，已保留本机记录，请重新登录后再试");
    }
    checkOwner();
  }

  /** 只给分享页补齐一批已引用的藏品，允许旧编号和真实行号。 */
  function showcaseRows(table: "owned_models" | "virtual_collectibles", owner: string, ids: string[]) {
    const filter = "ownerId=" + q(readOwner(owner)) + " && (" + ids
      .map(id => "(legacyId=" + q(id) + " || id=" + q(id) + ")").join(" || ") + ")";
    return (sharedAccount() ? cabinetPublic() : cabinetClient()).collection(table).getFullList<Row>({ filter, requestKey: rk(), cache: "no-store" });
  }

  /** 收藏集按关联的真实行号读取，不携带柜主会话。 */
  function publicModelRows(ownerId: string, ids: string[]) {
    const filter = "ownerId=" + q(readOwner(ownerId)) + " && (" + ids.map(id => "id=" + q(id)).join(" || ") + ")";
    return cabinetPublic().collection("owned_models").getFullList<Row>({ filter, requestKey: rk(), cache: "no-store" });
  }

  function findPublicModel(ownerId: string, legacyId: string) {
    const client = !sharedAccount() && typeof window === "undefined" ? cabinetClient() : cabinetPublic();
    return client.collection("owned_models").getFirstListItem<Row>(
      ownerFilter(readOwner(ownerId), legacyId) + ' && isPublic=true && reviewKey=""',
      { requestKey: rk(), cache: "no-store" },
    );
  }

  function saveStage(previous: string[], ids: string[]) {
    return cabinetClient().send("/api/lemo/cabinet/stage", {
      method: "PUT", body: { previous, ids }, requestKey: rk(),
    });
  }

  function removeTag(owner: string, id: string, explicit = false) {
    checkOwner(owner);
    const tags = cabinetClient().collection("owned_model_parts");
    return explicit ? tags.delete(id, {query:{unlink:id}}) : tags.delete(id);
  }

  function addTag(owner: string, ownedModelId: string, tag: { modPartId: string } | { note: string } | { siteRef:string }) {
    checkOwner(owner);
    if ("siteRef" in tag && !sharedAccount()) throw Error("该关联在国内版无法查看");
    if (sharedAccount() && "modPartId" in tag) throw Error("此改件尚未关联国内目录");
    return cabinetClient().collection("owned_model_parts").create({ ownedModelId, ...tag });
  }

  return {
    checkReceipt, createRecord, updateRecord, modelPage, virtualPage, setPage, ownerRows, kitRows,
    findPublicSet, getCabinetFacets, removeRemoteModel, showcaseRows, publicModelRows,
    findPublicModel, saveStage, removeTag, addTag,
  };
}
