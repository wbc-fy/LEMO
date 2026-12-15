import "server-only";
import { publicCovers } from "../publicKitCovers";
import { listCover } from "../listCover";
import type { CitationSource } from "./citation-types";

/** 只按站内已核对的型号匹配缩略图，历史记录和模型都不能提供图片 URL。 */
export async function addKitThumbnail(sources: CitationSource[]) {
  const pick = sources.find(s => s.section === "小乐推荐" && /^kits\/[a-z0-9]{15}$/.test(s.sourceId));
  if (!pick) return sources;
  const covers: import("../kitPreviews").KitPreviews = await publicCovers();
  const cover = covers[pick.sourceId.slice(5)];
  const identity = cover?.identity;
  if (identity && identity.name === pick.title && pick.excerpt.startsWith(identity.brand + " · ") &&
      (!identity.productNo || pick.excerpt.split(" · ").includes("品番 " + identity.productNo))) {
    pick.thumbnail = listCover(cover.image);
  }
  return sources;
}
