import "server-only";
import { linkReviews } from "./web-reviews";
import { cleanKitField } from "./public-index";
import { localizedName, foreignTopics } from "./kit-chinese";
import { allCovers } from "../makerCovers";
import { listCover } from "../listCover";
import type { CitationSource } from "./citation-types";

/** 只按站内已核对的型号匹配缩略图，历史记录和模型都不能提供图片 URL。 */
export async function addKitThumbnail(sources: CitationSource[]) {
  const pick = sources.find(
    (s) => s.section === "小乐推荐" && /^kits\/[a-z0-9]{15}$/.test(s.sourceId),
  );
  if (pick) {
    const covers: import("../kitPreviews").KitPreviews = await allCovers();
    const cover = covers[pick.sourceId.slice(5)];
    const identity = cover?.identity;
    if (
      identity &&
      cleanKitField(identity.name) === pick.title &&
      pick.excerpt.startsWith(identity.brand + " · ") &&
      (!identity.productNo ||
        pick.excerpt.split(" · ").includes("品番 " + identity.productNo))
    ) {
      pick.thumbnail = listCover(cover.image);
    }
  }
  return (await linkReviews(sources)).map(localizeKitCitation);
}

// 仅对已经核验的客户端副本做中文展示。历史与实时共用，审计层仍保留原文和原始标题。
export function localizeKitCitation(source: CitationSource): CitationSource {
  if (!/^kits\/[a-z0-9]{15}$/.test(source.sourceId)) return source;
  const title = localizedName(source.title) || source.title;
  const parts = source.excerpt.split(" · ");
  const i = parts.findIndex((t) => /^(寿屋美国商品页|万代商品页) /.test(t));
  const note =
    i < 0
      ? ""
      : parts[i].startsWith("寿屋")
        ? "已核对寿屋商品页"
        : "已核对万代商品页";
  const fields = parts
    .slice(0, i < 0 ? undefined : i)
    .filter(
      (t) =>
        t !== source.title &&
        !t.startsWith("中文检索别名 ") &&
        (/^(规格出处|尺寸|材质|系列|页面货号|形态|内容物|原型师|适龄标注|页面标注日期|页面标价（非实时）) /.test(
          t,
        ) ||
          !/[\u30a0-\u30ff]{3}|[a-zA-Z]{4,} [a-zA-Z]{4,}/.test(t)),
    );
  const topics = i < 0 ? [] : foreignTopics(parts.slice(i).join(" "));
  const excerpt = [
    ...fields,
    note,
    topics.length ? "原文关键词（不代表标配）" + topics.join("、") : "",
  ]
    .filter(Boolean)
    .join(" · ");
  return { ...source, title, excerpt: excerpt || source.excerpt };
}
