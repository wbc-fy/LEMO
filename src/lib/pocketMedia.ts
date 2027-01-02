import type { OwnedModel } from "./types";

// 本机包中把相册移出 localStorage。网页预览没有此接口，仍沿用预览存储。
export function persistPocketPhotos(item: OwnedModel): OwnedModel {
  const media = (window as Window & { PocketImages?: { store(data: string): string } }).PocketImages;
  if (!media || !item.photos?.length) return item;
  const photos = item.photos.map(photo => {
    if (!photo.url.startsWith("data:")) return photo;
    const url = media.store(photo.url);
    if (!url) throw Error("本机照片保存失败，请检查图片格式和剩余空间");
    return { ...photo, url, urlLg: url, urlFull: url };
  });
  const cover = photos.find(p => p.filename === item.cover.photo) ?? photos[0];
  return { ...item, photos, cover: { ...item.cover, photo: cover.filename, url: cover.url } };
}
