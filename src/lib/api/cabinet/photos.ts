import type { CoverStyle, ModelPhoto, OwnedModel, VirtualCollectible } from "../../types";
import { applyPhotoEdit, derivePhotoList, uploadPhotoMulti } from "../core";
import type { PhotoEdit, Row } from "../core";
import { CabinetConflict } from "../core/owner-record";
import { coverJson, savedModel } from "./mapper";
import { checkReceipt, updateRecord } from "./repository";

// 每一步只接续上一步的回执版本，不能拿重读的最新版本覆盖其他设备的改动。
export async function editAlbum(
  table: "virtual_collectibles" | "owned_models",
  item: OwnedModel | VirtualCollectible,
  row: Row,
  edit: PhotoEdit,
  index?: number | null,
  onConfirmed?: (version: string, photos: ModelPhoto[]) => void,
) {
  const id = String(row.id);
  const updated = await applyPhotoEdit(table, id, edit, "photo", String(row.updated));
  if (!updated) throw Error("照片未确认");
  checkReceipt(item, updated);
  const photos = derivePhotoList(updated);
  if (table === "owned_models" && photos.length !== edit.keep.length + edit.add.length) throw Error("相册未完整保存");
  onConfirmed?.(String(updated.updated), photos);
  const chosen = typeof index === "number" && index >= 0
    ? photos[Math.min(index, photos.length - 1)]
    : photos.find(p => p.filename === item.cover?.photo);
  const { url: _url, photo: _photo, ...rest } = item.cover;
  const cover = chosen ? { ...rest, photo: chosen.filename, url: chosen.url } : rest;
  let receipt = updated;
  if (chosen && chosen.filename !== item.cover?.photo) {
    receipt = await updateRecord(table, id, { cover: coverJson(cover) }, String(updated.updated));
    checkReceipt(item, receipt);
  }
  return { receipt, cover };
}

/** 断网续传只补缺少的照片与封面，每次都以已确认的行版本继续。 */
export async function finishNewAlbum(
  item: OwnedModel, receipt: Row, files: File[], coverIndex: number, previous: Row | null,
) {
  const rowId = String(receipt.id);
  if (files.length) {
    let list = derivePhotoList(receipt);
    if (!list.length) {
      const uploaded = await uploadPhotoMulti("owned_models", rowId, files, "photo", undefined, String(receipt.updated));
      if (!uploaded?.row) throw Error("照片尚未同步");
      receipt = uploaded.row;
      checkReceipt(item, receipt);
      list = uploaded.photos;
    }
    if (list.length !== files.length) throw Error("照片尚未同步");
    const chosen = coverIndex >= 0 ? list[Math.min(coverIndex, list.length - 1)] : null;
    if (chosen) {
      const cover = { ...item.cover, photo: chosen.filename, url: chosen.url };
      const current = (receipt.cover as CoverStyle)?.photo;
      if (previous && current && current !== chosen.filename) throw new CabinetConflict("封面已变化，请刷新核对");
      if (current !== chosen.filename) {
        receipt = await updateRecord("owned_models", rowId, { cover: coverJson(cover) }, String(receipt.updated));
        checkReceipt(item, receipt);
      }
      item = { ...item, cover };
    }
  }
  return savedModel(item, receipt);
}
