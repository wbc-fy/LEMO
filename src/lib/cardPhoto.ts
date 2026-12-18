import { apiConfig } from "./config";
import { validPostCover } from "./postCoverPath";
import type { CoverStyle } from "./types";

type Collection = "posts" | "owned_models" | "virtual_collectibles";

// 仅在渲染卡片和缩略条时替换 PB 直出的 WebP。图集、编辑和导出始终持有原地址。
export function cardPhoto(url: string, collection: Collection): string {
  const root = apiConfig.pbUrl.replace(/\/+$/, "") + "/api/files/";
  if (!url.startsWith(root) || !/\.webp$/i.test(url)) return url;
  const parts = url.slice(root.length).split("/");
  const [, id, file] = parts;
  if (parts.length !== 3 || !validPostCover(id, file)) return url;
  const path = "/api/post-cover/" + id + "/" + file;
  return collection === "posts" ? path : path + "?collection=" + collection;
}

export function cabinetCover(cover: CoverStyle, collection: Exclude<Collection, "posts">) {
  return cover.url ? { ...cover, url: cardPhoto(cover.url, collection) } : cover;
}
