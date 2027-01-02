import { pocketBuild } from "@/lib/pocketBuild";
import { persistPocketPhotos } from "../../pocketMedia";
import { apiConfig, storageKeys } from "../../config";
import { CURRENT_USER_ID } from "../../mock/users";
import { mockOwnedModels, mockPublicModels } from "../../mock/cabinet";
import { isDemoSession, sessionUserId } from "../../pocketbase";
import { normalizeCabinetStatus } from "../../schemas";
import type { CollectionSet, OwnedModel, VirtualCollectible } from "../../types";
import { storageGet, storageSet } from "../../utils";
import { demoLocal } from "../core";
import type { CabinetItem } from "./repository";

/** 真实会话只合并本人的副本。旧演示墓碑只用于过滤内置示例。 */
export function localModels(ownerId: string) {
  if (apiConfig.backend !== "mock" && ownerId !== sessionUserId()) return [];
  return storageGet<OwnedModel[]>(storageKeys.addedModels, [])
    .filter(m => m.ownerId === ownerId)
    .map(m => ({ ...m, status: normalizeCabinetStatus(m.status) }));
}

export function localVirtual(ownerId: string, requireServer: boolean) {
  return storageGet<VirtualCollectible[]>(storageKeys.virtualCollectibles, []).filter(
    (v) => (!requireServer || !v.baseUpdated) && v.ownerId === ownerId && (apiConfig.backend === "mock" || ownerId === sessionUserId())
  );
}

export function localSets(ownerHandle: string, requireServer: boolean) {
  return storageGet<CollectionSet[]>(storageKeys.userSets, []).filter(
    (s) => (!requireServer || !s.baseUpdated) && s.ownerHandle === ownerHandle && (apiConfig.backend === "mock" || s.ownerId === sessionUserId())
  );
}

export function localSet(ownerHandle: string, setId: string) {
  return storageGet<CollectionSet[]>(storageKeys.userSets, []).find(
    (s) => s.id === setId && s.ownerHandle === ownerHandle
  );
}

export function demoModels(ownerId: string, remote: boolean) {
  let base: OwnedModel[] = [];
  if (!remote || demoLocal()) {
    base =
      ownerId === CURRENT_USER_ID || isDemoSession()
        ? [...mockOwnedModels.map(m => ownerId === sessionUserId() ? { ...m, ownerId } : m), ...mockPublicModels.filter((m) => m.ownerId === ownerId)]
        : mockPublicModels.filter((m) => m.ownerId === ownerId);
  }
  // 旧版删除失败也会写入全局墓碑。仅过滤内置示例，不能让墓碑遮住仍存在的本人记录。
  const deleted = new Set(storageGet<string[]>(storageKeys.deletedModels, []));
  return base.filter(m => !deleted.has(m.id));
}

// 读最新列表再替换，避免覆盖请求期间另一件藏品或其他账号的修改。
function saveCopy<T extends CabinetItem>(key: string, item: T): T {
  const list = storageGet<T[]>(key, []);
  const ok = storageSet(key, [item, ...list.filter(m => m.id !== item.id || m.ownerId !== item.ownerId)]);
  if (!ok && apiConfig.backend === "mock") throw Error("本机保存失败，请检查存储空间");
  return item;
}

export function patchLocalModel(item: OwnedModel) {
  return saveCopy(storageKeys.addedModels, pocketBuild ? persistPocketPhotos(item) : item);
}

export function saveVirtualCopy(item: VirtualCollectible) {
  return saveCopy(storageKeys.virtualCollectibles, item);
}

export function saveSetCopy(item: CollectionSet) {
  return saveCopy(storageKeys.userSets, item);
}

export function saveLocalBinding(item: OwnedModel) {
  const existing = storageGet<OwnedModel[]>(storageKeys.addedModels, []);
  if (!storageSet(storageKeys.addedModels, [item, ...existing.filter(m => m.id !== item.id || m.ownerId !== item.ownerId)])) {
    throw new Error("本机保存失败");
  }
  return item;
}

export function saveDemoModel(item: OwnedModel) {
  const saved = patchLocalModel(item);
  const deleted = storageGet<string[]>(storageKeys.deletedModels, []);
  if (deleted.includes(item.id)) storageSet(storageKeys.deletedModels, deleted.filter(id => id !== item.id));
  return saved;
}

export function removeLocalModel(id: string, ownerId: string, localOnly: boolean) {
  const all = storageGet<OwnedModel[]>(storageKeys.addedModels, []);
  const kept = all.filter(m => m.id !== id || m.ownerId !== ownerId);
  const localOk = kept.length === all.length || storageSet(storageKeys.addedModels, kept);
  // 墓碑只用于屏蔽内置演示数据，不让不同账号的同号藏品被一起隐藏。
  if (localOnly || demoLocal()) {
    const deleted = storageGet<string[]>(storageKeys.deletedModels, []);
    if (!deleted.includes(id) && !storageSet(storageKeys.deletedModels, [...deleted, id])) {
      throw new Error("本机删除标记未保存，请检查存储空间后重试");
    }
  }
  if (!localOk) throw new Error(localOnly ? "本机删除失败，请检查存储空间" : "云端已删除，本机副本未清除，请重试");
  return { ok: true };
}
