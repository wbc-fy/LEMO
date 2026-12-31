import type PocketBase from "pocketbase";
import type { Row } from "@lemo/api-client/records";

// 本地判定失败不能像断网一样自动进入上传队列。
export class CabinetConflict extends Error {
  readonly status = 409;
}

export function createOwnerRecords({ sharedAccount, cabinetOwner, cabinetClient, sessionUserId, q, rk, listPreview }: {
  sharedAccount(): boolean;
  cabinetOwner(owner: string): string;
  cabinetClient(): PocketBase;
  sessionUserId(): string | null;
  q(value: string): string;
  rk(): string;
  listPreview<T>(table: string, count: number, options: { filter: string; cache: "no-store" }, client?: PocketBase): Promise<T[]>;
}) {
  function checkOwner(owner: string) {
    if (!owner || sessionUserId() !== owner) throw new CabinetConflict("账号已变化，请返回原账号重试");
  }

  function ownerFilter(owner: string, id: string) {
    const key = q(id);
    return `ownerId=${q(owner)} && (legacyId=${key} || (legacyId="" && id=${key}))`;
  }

  /** 取两条即可判歧义。查询失败、切号、重号都不能降级为创建。 */
  async function ownerRecord(
    table: "owned_models" | "virtual_collectibles" | "collection_sets",
    owner: string,
    id: string,
  ) {
    checkOwner(owner);
    if (!id) throw new CabinetConflict("缺少编号，请刷新后重试");
    const remoteOwner = cabinetOwner(owner);
    const items = await listPreview<Row & { id: string }>(table, 2, {
      filter: ownerFilter(remoteOwner, id), cache: "no-store",
    }, sharedAccount() ? cabinetClient() : undefined);
    checkOwner(owner);
    if (cabinetOwner(owner) !== remoteOwner) throw new CabinetConflict("账号已变化，请返回原账号重试");
    if (items.length > 1) throw new CabinetConflict("存在重复编号，已停止保存，请联系管理员");
    const row = items[0];
    if (row && (!row.id || row.ownerId !== remoteOwner || (row.legacyId || row.id) !== id))
      throw new CabinetConflict("无法核对记录，请刷新后重试");
    return row ?? null;
  }

  function checkVersion(row: Row | null, base?: string) {
    if (!row && base) throw new CabinetConflict("原记录已不存在，请刷新后核对");
    if (row && (!base || base !== row.updated))
      throw new CabinetConflict("记录已在别的设备保存过，或缺少版本，请刷新后核对");
  }

  function versionOptions(base?: string) {
    return { query: { expectedUpdatedAt: base ?? "" }, requestKey: rk() };
  }

  return {
    checkOwner, ownerFilter, ownerRecord, checkVersion, versionOptions,
  };
}
