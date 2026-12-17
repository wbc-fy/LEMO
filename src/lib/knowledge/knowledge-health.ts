import type { Kit } from "./public-index";
import type { KitPreview, KitInfo } from "../kitPreviews";
import { sameEdition } from "./kit-specs";
import { hasOfficial } from "./official-model";

// 不合并成一个分数。厂商核对、可回答的规格、图像与主观体验各自有不同的证据门槛。
export function assess(
  k: Kit,
  cover: KitPreview | undefined,
  fields: KitInfo | undefined,
  verified: boolean,
  previous?: string,
) {
  const pictures =
    cover && sameEdition(k, cover.identity)
      ? 1 + (cover.gallery?.length || 0)
      : 0;
  const semantic = k.views?.length ?? (k.visual ? 1 : 0);
  const vectors =
    k.pictureVectors?.length || k.views?.filter((v) => v.vector).length || 0;
  const experience = !!k.feedback && /玩家观察·|位作者/.test(k.feedback);
  const aliases = k.learnedTerms?.length || 0;
  const tasks: string[] = [];
  if (k.pendingVerification) tasks.push("人工核对版本或制造商");
  else {
    if (!verified)
      tasks.push(hasOfficial(k) ? "核对厂商商品页" : "寻找同版原发资料");
    if (!k.scale) tasks.push("核对比例");
    if (!fields?.size) tasks.push("核对尺寸");
    if (!fields?.material) tasks.push("核对材质");
    if (!fields?.contents) tasks.push("核对内容物");
    if (pictures < 2) tasks.push("补充审核图片");
    if ((k.paletteCount || 0) < pictures) tasks.push("提取图片配色");
    if (Math.max(k.flashChecked || 0, semantic) < pictures)
      tasks.push("补充视觉语义");
    if (vectors < pictures) tasks.push("补充图文向量");
    if (!experience) tasks.push("寻找同版玩家体验");
    if (!aliases) tasks.push("查证玩家俗称");
  }
  return {
    id: k.id,
    updated: k.updated,
    changed: previous !== k.updated,
    priority: k.pendingVerification
      ? 0
      : previous !== k.updated
        ? 1
        : !fields
          ? 2
          : 3,
    name: k.name,
    brand: k.brand,
    grade: k.grade,
    productNo: k.productNo,
    verified,
    pictures,
    semantic,
    flashChecked: k.flashChecked || 0,
    pageNote: k.pageNote,
    vectors,
    colors: k.paletteCount || 0,
    experience,
    aliases,
    tasks,
  };
}
