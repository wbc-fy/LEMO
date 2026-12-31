import type { Kit } from "@lemo/api-client/domain";

export function createKitText(
  translations: Record<string, string>,
  lexicon: Record<string, string[]>,
) {
  // 只替换完整商品名。原名仍用于图源校验、去重、购买和展柜关联。
  const names = new Map(Object.entries(translations));
  const kitTitle = (name: string) => names.get(name) ?? name;

  // 新到货的外文型号只用词表里核对过的名称，保留原文和未识别的版本后缀。
  const translationsByWord = new Map(Object.entries(lexicon).filter(([word, [zh]]) =>
    /^[A-Z0-9☆. -]+$/.test(word) && /[一-龥]/.test(zh)));
  const foreign = new RegExp("(?<![a-z0-9])(?:" + [...translationsByWord.keys()]
    .sort((a, b) => b.length - a.length).map(word => word.replaceAll(".", "\\.")).join("|") + ")(?![a-z0-9])", "gi");
  // 已有整款译名也要索引词表里的其他叫法，不依赖定时补词是否已运行。
  const chineseAliases = Object.entries(lexicon).filter(([word]) => /[一-龥]/.test(word));
  function kitNameAliases(kit: Kit) {
    const aliases = new Set<string>();
    const title = displayKitTitle(kit);
    for (const [word, variants] of chineseAliases) {
      if (title.includes(word)) for (const alias of variants) aliases.add(alias);
    }
    for (const value of [kit.name, kit.englishName, kit.machineCode, kit.aliases]) {
      if (!value) continue;
      const name = value.normalize("NFKC").replace(/\bRX[- ]?78[- ]?2\b/gi, "RX-78-2");
      for (const word of name.match(foreign) ?? []) {
        for (const alias of translationsByWord.get(word.toUpperCase()) ?? []) aliases.add(alias);
      }
    }
    return [...aliases];
  }

  function displayKitTitle(kit: Kit) {
    const known = kit.localizedName || names.get(kit.name);
    if (!kit.name) return known || "";
    if (known) {
      const english = /[a-z]/i.test(kit.name) && !/[一-龥ぁ-ヿ가-힣]/.test(kit.name);
      const original = kit.name.replaceAll("&lt;", "<").replaceAll("&gt;", ">");
      return english && !known.includes(original) ? known + " · " + original : known;
    }
    if (/[一-龥]/.test(kit.name)) return kit.name;
    const translated = kit.name.replace(foreign, word => translationsByWord.get(word.toUpperCase())?.[0] ?? word);
    return translated === kit.name ? kit.name : translated + " · " + kit.name;
  }

  // 多个型号共用中文简称时，保留完整型号以区分版本。
  const shortTitles = new Set<string>();
  const ambiguous = new Set<string>();
  for (const title of names.values()) {
    const short = title.split(" · ")[0];
    if (shortTitles.has(short)) ambiguous.add(short);
    shortTitles.add(short);
  }

  const translated = [...names.values(), ...[...translationsByWord.values()].flat()].join("\n");
  function hasKitTranslation(keyword: string) {
    return keyword.match(/[一-龥]+/g)?.some(term => translated.includes(term)) ?? false;
  }

  type Details = { series?: string; size?: string; material?: string; contents?: string; scale?: string };

  function kitIntroduction(kit: Kit, line = "", info?: Details) {
    if (kit.intro && /[一-龥]/.test(kit.intro)) return kit.intro.trim();

    const full = displayKitTitle(kit);
    const short = names.has(kit.name) ? full.split(" · ")[0] : full;
    const title = ambiguous.has(short) ? full : short;
    const scale = kit.scale || info?.scale || title.match(/\b1[/:]\d+\b/)?.[0];
    const grade = kit.grade && kit.grade !== "other" ? kit.grade : "";
    const version = kit.version && !title.includes(kit.version) ? kit.version : "";
    const kind = kit.productType === "拼装" ? "拼装模型" : kit.productType === "成品" ? "成品模型" : "模型";
    const series = info?.series || line;
    const spec = [grade && !title.startsWith(grade + " ") && grade, version].filter(Boolean).join(" ");
    const subject = title.replace(/\b1[/:]\d+\b/, "").replace(/  +/g, " ").trim() || title;
    const maker = kit.brand ? kit.brand + "推出的" : "";
    const sentences = [`「${subject}」是${maker}${spec ? spec + " " : ""}${kind}。`];
    if (scale && series && !title.includes(series)) sentences.push(`这款模型属于「${series}」系列，比例为 ${scale}。`);
    else if (scale) sentences.push(`模型采用 ${scale} 比例。`);
    else if (series && !title.includes(series)) sentences.push(`这款模型属于「${series}」系列。`);
    if (kit.machineCode && !title.includes(kit.machineCode)) sentences.push(`机体编号为 ${kit.machineCode}。`);
    if (info?.size) sentences.push(`成品尺寸为${info.size}。`);
    if (info?.material) sentences.push(`主要材质为${info.material}。`);
    if (info?.contents && info.contents.length <= 80) sentences.push(`套装包含${info.contents.replace(/[。；]+$/, "")}。`);
    const feature = [
      [/飞翼零式高达|自由高达/, "机体背部的大型翼展是整体轮廓中最醒目的部分。"],
      [/异端高达 红色机|异端高达红色机/, "红色骨架与外层装甲形成鲜明的色彩对比。"],
    ] as const;
    const note = feature.find(([pattern]) => pattern.test(title))?.[1];
    if (note) sentences.push(note);
    else if (kit.releaseDate && sentences.length <= 2) sentences.push("标注的发售日期为 " + kit.releaseDate + "。");
    return sentences.join("");
  }

  return {
    kitTitle, kitNameAliases, displayKitTitle, hasKitTranslation, kitIntroduction,
  };
}
