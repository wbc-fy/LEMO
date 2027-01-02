import { kitReference, quickBinding, siteKit, validModelLinks, type KitChange } from "@lemo/cabinet/links";
import { sharedAccount, toolsOnly } from "../core/site-routing";
import { siteKitBatch } from "../kits/catalog";
import { listModTagsByRow, type OwnedModTag } from "./modTags";
import { cabinetOwner } from "./identity";
import { requirePhone } from "@/lib/phoneGate";
import { apiConfig } from "../../config";
import { sessionUserId } from "../../pocketbase";
import { ownedModelSchema, parseRow } from "../../schemas";
import type { CollectionSet, ModelPhoto, OwnedModel, VirtualCollectible } from "../../types";
import {
  currentOwnerId,
  delay,
  demoLocal,
  derivePhotoList,
  remoteBoot,
  serializeOwnedModel,
  serializeSet,
  serializeVirtual,
  withId,
} from "../core";
import type { PhotoEdit, Row } from "../core";
import { CabinetConflict, checkOwner, checkVersion, ownerRecord } from "../core/owner-record";
import { withPhotos, savedModel } from "./mapper";
import {
  patchLocalModel,
  saveVirtualCopy,
  saveSetCopy,
  saveLocalBinding,
  saveDemoModel,
  removeLocalModel,
} from "./local";
import { addTag, isVersionConflict, checkReceipt, createRecord, updateRecord, removeRemoteModel } from "./repository";
import { editAlbum, finishNewAlbum } from "./photos";

/** 单独修改关联，避免用旧副本覆盖另一台设备的照片和备注。 */
export async function bindCabinetKit(item: OwnedModel, kitId: string, tags?: Pick<OwnedModel, "brand" | "productLine">): Promise<OwnedModel> {
  if (currentOwnerId() !== item.ownerId) throw new Error("请重新登录后再试");
  const scoped = siteKit(kitId);
  if (scoped && !sharedAccount) throw Error("无效的型号关联");
  if (await remoteBoot()) {
    const row = await ownerRecord("owned_models", item.ownerId, item.id);
    checkOwner(item.ownerId);
    checkVersion(row, item.baseUpdated);
    if (row) {
      if ((sharedAccount || toolsOnly || kitId.includes(":")) && kitId) {
        const links = await listModTagsByRow(row.id, true);
        checkOwner(item.ownerId);
        const plan = quickBinding(kitId, sharedAccount, row.kitId, links.map(t => t.modPartId));
        if (plan !== "catalog") {
          if (plan === "add") await addTag(item.ownerId, row.id, { siteRef: kitId });
          checkOwner(item.ownerId);
          return item;
        }
      }
      const updated = await updateRecord("owned_models", row.id, { ...tags, kitId }, item.baseUpdated);
      checkReceipt(item, updated);
      if (String(updated.kitId || "") !== kitId) throw new Error("关联保存失败");
      return patchLocalModel(savedModel({ ...item, ...tags, kitId }, updated));
    }
    if (!demoLocal()) throw new Error("请先同步藏品");
  } else if (item.baseUpdated || apiConfig.backend !== "mock") throw new Error("请联网后关联");
  if (scoped) throw Error("请先同步藏品");
  return saveLocalBinding({ ...item, ...tags, kitId });
}

/** 离线新增保存在独立队列，网络恢复后按原编号查重，已传照片不重传。 */
export async function addOwnedModel(
  item: OwnedModel,
  photos?: File[] | null,
  coverIndex = 0,
  requireServer = apiConfig.backend !== "mock"
): Promise<OwnedModel> {
  if (!validModelLinks(item.kitId, [])) throw new CabinetConflict("请重新选择型号");
  if (item.isPublic) await requirePhone();
  if (photos?.length) await (await import("../../cabinetPhotos")).waitForDisplay(photos);
  if (!(await remoteBoot())) {
    if (requireServer || apiConfig.backend !== "mock") throw Error("等待原账号联网");
    await delay(150);
    return patchLocalModel(item);
  }
  const previous = await ownerRecord("owned_models", item.ownerId, item.id);
  checkOwner(item.ownerId);
  if (previous && (previous.modelName !== item.modelName || Date.parse(String(previous.addedAt)) !== Date.parse(item.addedAt)))
    throw new CabinetConflict("编号已占用，请刷新核对");
  const receipt = previous ?? await createRecord("owned_models", serializeOwnedModel(item));
  checkReceipt(item, receipt);
  if (previous) {
    // 回执丢失后其他设备可能已经编辑，绝不把队列中的旧字段配上新版本。
    const parsed = parseRow(ownedModelSchema, withId(previous));
    if (!parsed) throw new CabinetConflict("无法核对已有藏品，请刷新重试");
    item = withPhotos(previous, parsed);
  }
  return patchLocalModel(await finishNewAlbum(item, receipt, photos ?? [], coverIndex, previous));
}

/** 编辑只在服务器确认后写副本。已有版本的记录消失时禁止将旧稿重新创建。 */
export async function saveOwnedModel(
  item: OwnedModel,
  edit?: PhotoEdit | null,
  coverIndex?: number | null,
  syncVisibility = false,
  onConfirmed?: (version: string, photos?: ModelPhoto[], kits?: OwnedModTag[]) => void,
  kitChange?: KitChange,
): Promise<OwnedModel> {
  if (!validModelLinks(item.kitId, [])) throw new CabinetConflict("请重新选择型号");
  if (syncVisibility && item.isPublic) await requirePhone();
  if (!(await remoteBoot())) {
    if (apiConfig.backend !== "mock" || syncVisibility) throw Error("云端未确认修改，请联网重试");
    return saveDemoModel({ ...item, ownerId: currentOwnerId() });
  }
  let row: Row;
  if (edit?.add.length) {
    checkOwner(item.ownerId);
    const { prepareEditPhotos } = await import("../../cabinetPhotos");
    edit = { ...edit, add: await prepareEditPhotos(edit.add, () => checkOwner(item.ownerId)) };
    checkOwner(item.ownerId);
  }
  try {
    const existing = await ownerRecord("owned_models", item.ownerId, item.id);
    checkOwner(item.ownerId);
    checkVersion(existing, item.baseUpdated);
    const data = serializeOwnedModel(item);
    if (kitChange) {
      if (!existing || !item.baseUpdated) throw new CabinetConflict("请刷新后核对型号");
      if (kitChange.next && (!sharedAccount || !(await siteKitBatch([kitChange.next])).some(row => row.id === kitChange.next)))
        throw new CabinetConflict("型号已下架或关联不可用");
      checkOwner(item.ownerId);
      data.kitChange = kitChange;
    }
    // 新图可能失败，收到相册回执前保留原来的封面。
    if (existing && edit?.add.length) delete data.cover;
    if (existing) delete data.legacyId;
    row = existing
      ? await updateRecord("owned_models", existing.id, data, item.baseUpdated)
      : await createRecord("owned_models", data);
    checkReceipt(item, row);
    if (syncVisibility && row.isPublic !== item.isPublic) throw Error();
  } catch (error) {
    if (error instanceof CabinetConflict) throw error;
    if (isVersionConflict(error)) throw new CabinetConflict("这件藏品已在别的设备保存过，请刷新获取最新内容再编辑");
    throw Error("云端未确认修改，请刷新核对或联网重试");
  }
  if (edit && (edit.add.length || edit.remove.length)) {
    // 文字成功、照片请求中断时，仅允许使用本次写入的回执继续，绝不采纳未知的新版本。
    let confirmedKits: OwnedModTag[] | undefined;
    if (kitChange) {
      // 主记录及型号已在同一事务提交。只接收此次提交的目标，不能把并发新增的改件纳入解除基线。
      const links = await listModTagsByRow(String(row.id), true).catch(() => {
        throw new CabinetConflict("文字已保存，未能确认型号关联，请刷新后核对");
      });
      checkOwner(item.ownerId);
      confirmedKits = links.filter(link => kitReference(link.modPartId));
      const expected = kitChange.keep || kitChange.next;
      if (confirmedKits.length !== Number(!!expected) ||
          (kitChange.keep && confirmedKits[0].id !== kitChange.keep) ||
          (kitChange.next && confirmedKits[0].modPartId !== kitChange.next))
        throw new CabinetConflict("型号关联已变化，请刷新后核对");
    }
    if (confirmedKits) onConfirmed?.(String(row.updated), undefined, confirmedKits);
    else onConfirmed?.(String(row.updated));
    try {
      const { receipt, cover } = await editAlbum("owned_models", item, row, edit, coverIndex, onConfirmed);
      return patchLocalModel(savedModel({ ...item, cover }, receipt));
    } catch {
      throw Error("文字已保存，照片或封面未确认，请核对后重试");
    }
  }
  return patchLocalModel(savedModel(item, row));
}

/** 删除不能沿用编辑的本机兜底。先确认本人云端记录已删除或不存在，再清理副本。 */
export async function deleteOwnedModel(id: string, ownerId: string) {
  const localOnly = apiConfig.backend === "mock";
  if (!id || !ownerId) throw new Error("藏品信息不完整，请刷新后重试");
  if (!localOnly) {
    if (!(await remoteBoot())) throw new Error("无法连接服务器，尚未删除，请联网后重试");
    await removeRemoteModel(id, ownerId);
  }
  return removeLocalModel(id, ownerId, localOnly);
}

/**
 * 批次13④：虚拟收藏多图编辑（原 saveVirtualPhoto 单图换封面的多图升级，
 * PhotoEdit 契约与 saveOwnedModel 同款——keep/remove/add + coverIndex 选封面）。
 * mock 种子项（无远程行）先"提升"为真实行再编图（原 saveVirtualPhoto 提升语义保留：
 * serializeVirtual 盖当前会话 ownerId，legacyId=原 id → mergeById 远程压 mock）。
 * 返回更新后的藏品（UI 以返回值刷新状态）；离线/编辑失败返回 null（UI 提示重试）。
 */
export async function saveVirtualPhotos(
  item: VirtualCollectible,
  edit: PhotoEdit,
  coverIndex?: number | null
): Promise<VirtualCollectible | null> {
  if (!(await remoteBoot())) return null;
  if (!edit.add.length && !edit.remove.length) return null; // 未动图：无事可做
  const existing = await ownerRecord("virtual_collectibles", item.ownerId, item.id);
  checkOwner(item.ownerId);
  checkVersion(existing, item.baseUpdated);
  const row = existing ?? await createRecord("virtual_collectibles", serializeVirtual(item));
  checkReceipt(item, row);
  const { receipt, cover } = await editAlbum("virtual_collectibles", item, row, edit, coverIndex);
  return saveVirtualCopy({
    ...item, cover, photos: derivePhotoList(receipt), baseUpdated: String(receipt.updated),
    reviewKey: String(receipt.reviewKey || ""),
  });
}

export async function setVirtualVisibility(item: VirtualCollectible, isPublic: boolean) {
  if (isPublic) await requirePhone();
  if (!(await remoteBoot()) || sessionUserId() !== item.ownerId) throw Error("请登录后联网修改");
  const row = await ownerRecord("virtual_collectibles", item.ownerId, item.id);
  checkOwner(item.ownerId);
  checkVersion(row, item.baseUpdated);
  if (!row || row.ownerId !== cabinetOwner(item.ownerId)) throw Error("请刷新藏品后重试");
  const updated = await updateRecord("virtual_collectibles", row.id, { isPublic }, item.baseUpdated);
  checkReceipt(item, updated);
  if (updated.isPublic !== isPublic) throw Error("请刷新后重试");
  return saveVirtualCopy({ ...withPhotos(updated, { ...item, isPublic, reviewKey: String(updated.reviewKey || "") }), baseUpdated: String(updated.updated) });
}

/** 保存/更新收藏集：本地 upsert + 远程 upsert（按 legacyId 定位） */
export async function saveCollectionSet(set: CollectionSet): Promise<{ ok: boolean; saved: CollectionSet }> {
  if (set.isPublic) await requirePhone();
  let saved = set;
  if (await remoteBoot()) {
    try {
      const existing = await ownerRecord("collection_sets", set.ownerId, set.id);
      checkOwner(set.ownerId);
      checkVersion(existing, set.baseUpdated);
      const data = serializeSet(set);
      if (existing) delete data.legacyId;
      const receipt = existing
        ? await updateRecord("collection_sets", existing.id, data, set.baseUpdated)
        : await createRecord("collection_sets", data);
      checkReceipt(set, receipt);
      if (receipt.isPublic !== set.isPublic) throw Error();
      saved = { ...set, baseUpdated: String(receipt.updated), reviewKey: String(receipt.reviewKey || "") };
    } catch (err) {
      if (err instanceof CabinetConflict) throw err;
      if (isVersionConflict(err)) throw new CabinetConflict("这个收藏集已在别的设备保存过，请刷新获取最新内容再编辑");
      throw Error("收藏集未确认，请刷新核对后重试");
    }
  } else if (apiConfig.backend !== "mock") throw Error("收藏集未确认，请联网重试");
  return { ok: true, saved: saveSetCopy(saved) };
}
