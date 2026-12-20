import { terms } from "../knowledge/flash-schema.mjs";

export const scopes = {
  unknown: "范围待定",
  intrinsic: "本体固有",
  default: "默认造型",
  alternative: "替换造型",
  included: "盒内附属",
  optional: "可选装备",
  display: "仅展示",
};
export type Scope = keyof typeof scopes;
const groups: Record<string, string> = {
  color:
    "红色 橙色 黄色 绿色 蓝色 紫色 黑色 白色 灰色 粉色 金色 银色 棕色 沙色 青色 透明件 迷彩 金属感 渐变色",
  hair: "双马尾 马尾 长发 短发 齐刘海 黑发 白发 银发 蓝发 紫发 粉发 绿发 红发 金发 棕发",
  eyes: "红瞳 蓝瞳 绿瞳 异色瞳",
  weapon: "盾牌 长枪 步枪 巨剑 双刀 炮击 浮游炮",
  armor:
    "重装甲 轻装甲 外骨骼 骨架外露 独眼 兽型 多足 履带 翅膀 背包 尖刺 头盔 超变形",
  outfit: "兽耳 猫耳 兔耳 女仆 制服 短裙 长裙 眼镜",
  body: "高挑 纤细 圆润 娇小 长腿 宽肩 厚重 微笑 严肃 圆脸 尖脸 娃娃脸",
  style:
    "科幻 军事 写实 机械 奇幻 古风 和风 哥特 赛博朋克 工业风 可爱 英气 清冷 甜美 端庄 威严 御姐",
  category: "机娘 机甲 手办",
};
const codes: Record<string, string> = {
  白发: "hair.white",
  银发: "hair.silver",
  双马尾: "hair.twintails",
  红瞳: "eyes.red",
  御姐: "style.mature",
  重装甲: "armor.heavy",
  巨剑: "weapon.greatsword",
  机娘: "category.mecha_girl",
};
const aliases: Record<string, string[]> = {
  白发: ["白毛", "白头发"],
  银发: ["银毛"],
  红瞳: ["红眼"],
  机娘: ["鸡娘", "机甲娘"],
  巨剑: ["大剑"],
  重装甲: ["重甲"],
  御姐: ["御姐风"],
};
// 其余词用固定 Unicode 编码，避免词表重排改变 ID。更名时保留旧编码。
export function defineTag(label: string) {
  const category =
    Object.keys(groups).find((k) => groups[k].split(" ").includes(label)) ||
    "legacy";
  return {
    tagId:
      codes[label] ||
      category +
        "." +
        Array.from(label, (c) => c.codePointAt(0)!.toString(16)).join("_"),
    label,
    category,
    aliases: aliases[label] || [],
  };
}
export const dictionary = [
  ...new Set([...terms, ...Object.values(groups).join(" ").split(" ")]),
].map(defineTag);
const byLabel = new Map(dictionary.map((d) => [d.label, d]));
export type Change = {
  tagId: string;
  scope: Scope;
  polarity: "present" | "absent" | "unknown";
};
export type Decision = {
  kit: string;
  edition: string;
  head: string;
  payload: string;
};
export type Tag = ReturnType<typeof defineTag> &
  Change & {
    status:
      | "verified"
      | "multi_view"
      | "unverified"
      | "disputed"
      | "rejected"
      | "consensus";
    sources: string[];
    weight: number;
    evidenceCount: number;
    images: string[];
  };
export type KitTagSnapshot = {
  kitId: string;
  editionKey: string;
  revision: string;
  tags: Tag[];
  conflicts: string[];
  head: string;
};
const pairs = [
  ["白发", "蓝发"],
  ["短发", "长发"],
  ["重装甲", "轻装甲"],
  ["高挑", "娇小"],
  ["双马尾", "马尾"],
];
export function resolveTags(
  kitId: string,
  editionKey: string,
  views: { tags: string[]; image?: string }[],
  decision?: Decision,
): KitTagSnapshot {
  const all = new Map<string, Tag>();
  const seen = new Set<string>();
  for (const v of views) {
    if (v.image && seen.has(v.image)) continue;
    if (v.image) seen.add(v.image);
    for (const label of new Set(v.tags)) {
      const def = byLabel.get(label) ?? defineTag(label);
      const tag: Tag = all.get(def.tagId) ?? {
        ...def,
        scope: "unknown",
        polarity: "present",
        sources: ["ai"],
        evidenceCount: 0,
        images: [],
        weight: 0.35,
        status: "unverified",
      };
      if (v.image) tag.images.push(v.image);
      if (++tag.evidenceCount > 1) {
        tag.status = "multi_view";
        tag.weight = 0.65;
      }
      all.set(tag.tagId, tag);
    }
  }
  const current =
    decision?.kit === kitId && decision.edition === editionKey
      ? decision
      : undefined;
  const changes: Change[] = JSON.parse(current?.payload || "[]");
  for (const change of changes) {
    const old = all.get(change.tagId);
    const def = old ?? dictionary.find((d) => d.tagId === change.tagId);
    if (!def) continue;
    const yes = change.polarity === "present";
    all.set(change.tagId, {
      ...def,
      ...change,
      status: yes
        ? "verified"
        : change.polarity === "absent"
          ? "rejected"
          : "disputed",
      weight: yes && change.scope !== "display" ? 1 : 0,
      sources: old ? ["ai", "admin"] : ["admin"],
      images: old?.images || [],
      evidenceCount: old?.evidenceCount || 0,
    });
  }
  const tags = [...all.values()];
  const conflicts = pairs
    .filter((pair) =>
      pair.every((l) =>
        tags.some(
          (t) =>
            t.label === l &&
            t.weight > 0 &&
            t.scope !== "alternative" &&
            t.scope !== "optional",
        ),
      ),
    )
    .map((p) => p.join(" / "));
  const head = current?.head || "";
  return {
    kitId,
    editionKey,
    head,
    revision: editionKey + "|" + head,
    tags,
    conflicts,
  };
}
export const usable = (tag: Tag) =>
  tag.polarity === "present" && tag.weight > 0;
