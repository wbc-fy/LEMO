import { siteRow } from "./identity";
import { collectionSetSchema, ownedModelSchema, parseRow, virtualCollectibleSchema } from "../../schemas";
import type { CollectionSet, CoverStyle, ModelPhoto, OwnedModel, VirtualCollectible } from "../../types";
import { derivePhotoList, withId } from "../core";
import type { Row } from "../core";

/**
 * 批次13④：photo 多文件行 → photos 三档派生 + cover.url 回填**选中封面**：
 * cover.photo（持久化 filename）命中 photos → 该图 640x0；未命中/缺省 → photos[0]
 * （防御：删图后旧选中键失效自动降级）；无图 → 不设 url 落回预设渐变。
 * 卡片消费点（OwnedModelCard/VirtualCard/CollectionBlocks）吃 cover.url **零改动**；
 * mock 49 处 cover 无 photo 键天然兼容。photos 派生不入库（avatar.url 同款教义）。
 */
export function withPhotos<T extends { cover: CoverStyle; photos?: ModelPhoto[] }>(
  row: Row,
  parsed: T
): T {
  const photos = derivePhotoList(row);
  if (!photos.length) return { ...parsed, photos };
  const chosenName = typeof parsed.cover?.photo === "string" ? parsed.cover.photo : "";
  const chosen = photos.find((p) => p.filename === chosenName) ?? photos[0];
  return { ...parsed, photos, cover: { ...parsed.cover, url: chosen.url } };
}

/** cover 剥 url 入库（serializeOwnedModel 同款约定：图片真相源=photo 文件字段，
 *  photo 选中键**保留**——它是用户选择不是派生地址，批次13④） */
export function coverJson(cover: CoverStyle): Record<string, unknown> {
  const { url: _u, ...rest } = cover;
  return rest;
}

// 普通编辑、换图和封面回写均可能重新送审。用同一份回执刷新权限和全部图片地址。
export function savedModel(item: OwnedModel, row: Row): OwnedModel {
  const photos = derivePhotoList(row);
  const { url, ...cover } = item.cover;
  const chosen = cover.photo ? photos.find(p => p.filename === cover.photo) : url ? photos[0] : undefined;
  // 没有自传照片时，保留模型库带入的封面。
  const fallback = !cover.photo && !item.photos?.length ? item.cover : cover;
  return {
    ...item,
    isPublic: row.isPublic === true,
    reviewKey: String(row.reviewKey || ""),
    baseUpdated: String(row.updated || ""),
    photos,
    cover: chosen ? { ...cover, url: chosen.url } : fallback,
  };
}

/** 只有可编辑的读取路径携带版本基线，分享路径不使用这个字段。 */
export function mapOwned(row: Row): OwnedModel | null {
  const parsed = parseRow(ownedModelSchema, withId(siteRow(row)));
  return parsed ? { ...withPhotos(row, parsed), baseUpdated: String(row.updated ?? "") } : null;
}

export function mapVirtual(row: Row): VirtualCollectible | null {
  const parsed = parseRow(virtualCollectibleSchema, withId(siteRow(row)));
  return parsed ? { ...withPhotos(row, parsed), baseUpdated: String(row.updated ?? "") } : null;
}

export function mapSet(row: Row): CollectionSet | null {
  const parsed = parseRow(collectionSetSchema, withId(siteRow(row)));
  return parsed ? { ...parsed, baseUpdated: String(row.updated ?? "") } : null;
}

export function mapRows<T>(rows: Row[], parse: (row: Row) => T | null): T[] {
  return rows.map(parse).filter((item): item is T => item !== null);
}
