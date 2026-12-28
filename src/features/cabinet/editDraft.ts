import { apiConfig, storageKeys, uploadConfig } from "@/lib/config";
import type { AddItemFormValues } from "@/lib/formSchemas";
import type { OwnedModel } from "@/lib/types";
import { storageGet, storageRemove, uid } from "@/lib/utils";
import { originalPhoto } from "@/lib/cabinetPhotos";
import type { PhotoEditState } from "./usePhotoEditState";
import { transaction } from "./offline/db";

type Field = keyof AddItemFormValues;
export interface AlbumDraft {
  original: string[];
  keep: string[];
  files: File[];
  coverIndex: number | null;
  confirmed?: string[]; // 服务器已确认相册，但封面还未确认
}

export interface EditDraft {
  id?: string; // 旧 localStorage 纯文字稿没有编号
  base?: string;
  values: AddItemFormValues;
  changed: Field[];
  tagsLoaded: boolean;
  labels?: string;
  album?: AlbumDraft;
}

export const editKeyFor = (owner: string, model: string) =>
  storageKeys.addItemDraft + ":edit:" + owner + ":" + model;

// 与新建上传队列、已确认的快照分开。这里只保存用户输入和文件，不保存签名链接或上传凭据。
const keyFor = (key: string) => "edit:" + apiConfig.backend + ":" + key;

// 只枚举当前后端、当前账号的键，点开时再加载该件草稿的文件。
export async function localDraftModels(owner: string, models: OwnedModel[]) {
  const start = keyFor(editKeyFor(owner, ""));
  const keys = await transaction("readonly", store =>
    store.getAllKeys(IDBKeyRange.bound(start, start + "\uffff")));
  const drafts = new Set(keys);
  return models.filter(item => {
    if (item.ownerId !== owner || !item.id) return false;
    const key = editKeyFor(owner, item.id);
    return drafts.has(keyFor(key)) || !!storageGet(key, null);
  });
}

export function captureAlbum(photos: PhotoEditState): AlbumDraft | undefined {
  if (!photos.touched) return;
  const original = photos.originalOrder;
  const edit = photos.buildEdit();
  return {
    original, keep: edit?.keep ?? original,
    files: (edit?.add ?? []).map(originalPhoto),
    coverIndex: photos.coverIndexOf(),
  };
}

export function makeEditDraft(
  item: OwnedModel, previous: AddItemFormValues, values: AddItemFormValues,
  tagsLoaded: boolean, labels: string, album?: AlbumDraft,
): EditDraft {
  const changed = (Object.keys(values) as Field[]).filter(key =>
    key !== "isPublic" && JSON.stringify(values[key]) !== JSON.stringify(previous[key]));
  return { id: uid("draft"), base: item.baseUpdated, values, changed, tagsLoaded, labels, album };
}

export function restoreValues(draft: EditDraft, current: AddItemFormValues, base: string | undefined, tagsReady: boolean) {
  const values = { ...current };
  for (const key of draft.changed) {
    // 恢复不扩大公开范围，也不把旧标签写回新版本。
    if (key === "isPublic" || key === "modPartIds" || key === "modNote" || !Object.hasOwn(current, key)) continue;
    Object.assign(values, { [key]: draft.values[key] });
  }
  if (draft.values.isPublic === false) values.isPublic = false;
  if (draft.tagsLoaded && draft.base === base && tagsReady) {
    values.modPartIds = draft.values.modPartIds;
    values.modNote = draft.values.modNote;
  }
  return values;
}

export async function readEditDraft(key: string): Promise<EditDraft | null> {
  const legacy = storageGet<EditDraft | null>(key, null);
  let saved: EditDraft | undefined;
  try {
    saved = await transaction<EditDraft | undefined>("readonly", store => store.get(keyFor(key)));
  } catch (error) {
    if (!legacy) throw error;
  }
  const draft = saved ?? legacy;
  if (!draft) return null;
  const a = draft.album;
  if (!draft.values || !Array.isArray(draft.changed) || (a && (
    !Array.isArray(a.keep) || !Array.isArray(a.original) || !Array.isArray(a.files) ||
    !a.keep.every(name => a.original.includes(name)) ||
    (a.confirmed && (!Array.isArray(a.confirmed) || a.confirmed.length !== a.files.length + a.keep.length)) ||
    (a.coverIndex !== null && (!Number.isInteger(a.coverIndex) || a.coverIndex < 0 || a.coverIndex >= a.files.length + a.keep.length)) ||
    a.files.length + a.keep.length > uploadConfig.maxPhotos ||
    a.files.some(f => !(f instanceof File) || !f.size || !uploadConfig.mimeTypes.includes(f.type))
  ))) throw Error("本机草稿不完整");
  return draft;
}

// 事务完成后才能显示“已存本机”。File 由 IndexedDB 结构化克隆，避免把九张图塞进文字存储。
export async function writeEditDraft(key: string, draft: EditDraft) {
  await transaction("readwrite", store => store.put(draft, keyFor(key)));
  storageRemove(key);
}

// 另一页可能已经写了新稿，旧的回执不能覆盖或清掉它。
export async function finishEditDraft(key: string, id?: string, confirmed?: string[]) {
  if (!id) { if (!confirmed) storageRemove(key); return; }
  await transaction("readwrite", store => {
    const request = store.get(keyFor(key));
    request.onsuccess = () => {
      const draft: EditDraft | undefined = request.result;
      if (draft?.id !== id) return;
      if (!confirmed) store.delete(keyFor(key));
      else if (draft.album) store.put({ ...draft, album: { ...draft.album, confirmed } }, keyFor(key));
    };
    return request;
  });
}
