import translations from "./kitNames.json" with { type: "json" };
import type { Kit } from "./types";

// 只替换完整商品名。原名仍用于图源校验、去重、购买和展柜关联。
const names = new Map(Object.entries(translations));
export const kitTitle = (name: string) => names.get(name) ?? name;

const translated = [...names.values()].join("\n");
export function hasKitTranslation(keyword: string) {
  return keyword.match(/[一-龥]+/g)?.some(term => translated.includes(term)) ?? false;
}

type Details = { series?: string; size?: string; material?: string; contents?: string; scale?: string };

export function kitIntroduction(kit: Kit, line = "", info?: Details, background?: string) {
  if (kit.intro && /[一-龥]/.test(kit.intro)) return kit.intro.trim();

  const title = names.get(kit.name)?.split(" · ")[0] ?? kit.name;
  const scale = kit.scale || info?.scale || title.match(/\b1[/:]\d+\b/)?.[0];
  const grade = kit.grade && kit.grade !== "other" ? kit.grade : "";
  const version = kit.version && !title.includes(kit.version) ? kit.version : "";
  const kind = kit.productType === "拼装" ? "拼装模型" : kit.productType === "成品" ? "成品模型" : "模型";
  const series = info?.series || line;
  const spec = [grade && !title.startsWith(grade + " ") && grade, version].filter(Boolean).join(" ");
  const subject = title.replace(/\b1[/:]\d+\b/, "").replace(/  +/g, " ").trim() || title;
  const maker = kit.brand ? kit.brand + "推出的" : "";
  const sentences = [`「${subject}」是${maker}${spec ? spec + " " : ""}${kind}。`];
  if (background) {
    const prefix = [kit.brand, scale, spec].filter(Boolean).join(" ");
    return `「${subject}」是${prefix ? prefix + " " : ""}${kind}。${background}`;
  }
  if (scale && series && !title.includes(series)) sentences.push(`这款模型属于「${series}」系列，比例为 ${scale}。`);
  else if (scale) sentences.push(`模型采用 ${scale} 比例。`);
  else if (series && !title.includes(series)) sentences.push(`这款模型属于「${series}」系列。`);
  if (kit.machineCode && !title.includes(kit.machineCode)) sentences.push(`机体编号为 ${kit.machineCode}。`);
  if (info?.size) sentences.push(`成品尺寸为${info.size}。`);
  if (info?.material) sentences.push(`主要材质为${info.material}。`);
  if (info?.contents && info.contents.length <= 80) sentences.push(`套装包含${info.contents.replace(/[。；]+$/, "")}。`);
  const feature = [
    [/全装甲|重装甲/, "厚重的装甲是这款机体的造型重点。"],
    [/飞翼零式高达|自由高达/, "机体背部的大型翼展是整体轮廓中最醒目的部分。"],
    [/异端高达 红色机|异端高达红色机/, "红色骨架与外层装甲形成鲜明的色彩对比。"],
    [/透明配色|透明版/, "透明配色让外壳下的结构也能透出来。"],
    [/可动人偶/, "可以通过调整关节来改变角色的姿势。"],
    [/黏土人/, "角色采用大头小身的比例，突出了面部表情。"],
    [/机甲少女/, "造型把少女角色与机械装甲结合在一起。"],
    [/猛兽匣/, "设计将动物造型与方盒形态结合在一起。"],
  ] as const;
  const note = feature.find(([pattern]) => pattern.test(title))?.[1];
  if (note) sentences.push(note);
  else if (kit.releaseDate && sentences.length <= 2) sentences.push("标注的发售日期为 " + kit.releaseDate + "。");
  return sentences.join("");
}
