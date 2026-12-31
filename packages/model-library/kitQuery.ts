export function createKitQuery(
  lexicon: Record<string, string[]>,
  normalizeSearchTerm: (text: string) => string,
  searchGroups: (keyword: string) => string[][],
) {
  // 统一查询端和档案端的型号分隔符。保留分段边界，不能把 RX-178 当成 RX-78。
  const machine = /\b(rx|msn|ms|rgm|zgmf|gnw|gn|xxxg|gnt|asw|rz|ez|gp)[\s-]*(\d{2,4}|[a-z]\d{2,4})(?:[- ]([a-z]?\d[a-z]?))?([a-z]?)\b/gi;
  function normalizeCodes(value: string) {
    return value.normalize("NFKC").replace(/[‐‑–—−]/g, "-")
      .replace(/\bRX[\s-]*78[\s-]*2\b/gi, "RX-78-2")
      .replace(machine, (whole, series, number, suffix, letter, offset, input) => {
        // 后面的 2.0 是独立版本号，不能并入编号。
        const version = suffix && input[offset + whole.length] === ".";
        return series + "-" + number + (suffix ? (version ? " " : "-") + suffix : "") + letter;
      });
  }

  const chineseDigits = "零一二三四五六七八九";
  const nicknames: Record<string, string> = {
    "强自": "强袭自由", "强自高达": "强自", "掉毛": "飞翼零式", "飞零": "飞翼零式", "山楂饼": "沙扎比",
    "渣古": "扎古", "元祖": "元祖高达", "处刑人": "处刑者", "独角兽": "独角兽高达",
  };
  const shortcuts: Record<string, string> = {
    sf: "强袭自由", md: "女神装置", "k社": "寿屋", bandai: "万代", kotobukiya: "寿屋",
    yz: "元祖", qz: "强自", cxz: "处刑者",
  };

  // 全站搜索和适配查询共用配件词。教程只参与分词，不触发配件查询。
  const partSearchTerms = new Set([
    "水贴", "改件", "手型", "手形", "背包", "翅膀", "武器", "特效件",
    "支架", "头雕", "大翅膀", "装备", "配件",
  ]);
  const suffixes = [...partSearchTerms, "教程"].sort((a, b) => b.length - a.length);
  const knownNames = new Set([
    ...Object.entries(lexicon).flatMap(([word, aliases]) => [word, ...aliases]),
    ...Object.keys(nicknames), ...Object.values(nicknames),
    "强袭自由高达", "全能强袭自由高达", "海牛", "海牛高达", "风灵", "巴巴托斯高达",
  ]);

  // 前半段必须是已知名称或完整编号。保留「未知品牌背包」等商品名的原始字距。
  function splitKitSuffix(word: string) {
    for (const suffix of suffixes) {
      if (!word.endsWith(suffix)) continue;
      const name = word.slice(0, -suffix.length).replace(/(?:的|适配)$/, "");
      if (knownNames.has(name) || codeTerm.test(name)) return [name, suffix];
    }
    return [word];
  }

  function kitTerms(keyword: string) {
    const input = keyword.normalize("NFKC").trim()
      .replace(/([零一二三四五六七八九])点([零一二三四五六七八九])/g,
        (_, a, b) => chineseDigits.indexOf(a) + "." + chineseDigits.indexOf(b))
      .replace(/(?:ver(?:sion)?\.?\s*|版本\s*)(?=\d+\.\d+)/gi, " ")
      .replace(/(\d+\.\d+)版/g, "$1")
      .replace(/(?:树屋|壽屋|兽无侠(?=\s*处刑[者人])|K社)/gi, "寿屋")
      .replace(/肥姑妈|肥姑媽|肥古妈|肥姑马/g, "figma")
      .replace(/兵感|冰感工作室/g, "冰感")
      .replace(/蟲系列/g, "虫系列")
      .replace(/(红色|蓝色|白色|黑色|金色|粉色)(?:带有|带|有)(?=翅膀|双翼|机械翼|猫耳)/g, "$1 ")
      .replace(/(翅膀|双翼|机械翼|猫耳)的(?=机娘|机甲|模型)/g, "$1 ")
      .replace(/(万代|寿屋|世界树|女神装置|普通版|标准版|常规版|限定版|初音未来|元祖高达|元祖|处刑者|处刑人)/g, " $1 ")
      .replace(/([一-龥])(?=[a-z]|\d+\.\d+)/gi, "$1 ")
      .replace(/([a-z]|\d+\.\d+)(?=[一-龥])/gi, "$1 ")
      .replace(/\b(MGEX|MG|HG|PG|RG)(?=RX|78(?:\s|$|\d\.)|\d+\.\d+)/gi, "$1 ")
      .replace(/(\d+\.\d+)(?=MGEX|MG|HG|PG|RG)/gi, "$1 ")
      .replace(/\b78(?=\d\.\d+)/g, "78 ");
    const parts = normalizeCodes(input).trim().split(/\s+/).filter(Boolean).flatMap(splitKitSuffix);
    return parts.map(word => {
      if (word === "78" && parts.some(w => /^(mg|rg|pg|hg|万代)$/i.test(w))) return "元祖";
      return word;
    });
  }

  function kitGroups(keyword: string) {
    const input = kitTerms(keyword).join(" ");
    const groups = searchGroups(input);
    // 长查询退回整句匹配时，保留用户原文，避免拆开的型号和汉字破坏商品全名。
    const literal = keyword.normalize("NFKC").trim().replace(/\s+/g, " ");
    if (groups.length === 1 && groups[0].length === 1 && groups[0][0] === input &&
        input.includes(" ") && literal !== input) return [[input, literal]];
    return groups.map(group => {
      const alias = shortcuts[normalizeSearchTerm(group[0])] ?? nicknames[group[0]];
      return alias && typeof alias === "string" ? [...group, alias, ...(nicknames[alias] ? [nicknames[alias]] : [])] : group;
    });
  }

  // 笔记与改件只有自由文本，保留原字面写法并补充常见型号和玩家称呼。
  const references = new Map([
    ["元祖", ["RX-78-2", "RX782"]], ["元祖高达", ["RX-78-2", "RX782"]],
    ["rx-78-2", ["元祖", "RX782"]], ["处刑者", ["处刑人", "Executioner"]],
    ["强袭自由", ["强自", "Strike Freedom"]], ["强自", ["Strike Freedom"]],
    ["强自高达", ["Strike Freedom"]],
    ["扎古", ["渣古", "Zaku"]], ["沙扎比", ["沙萨比", "山楂饼", "Sazabi"]],
    ["万代", ["Bandai"]], ["寿屋", ["Kotobukiya"]],
  ]);
  function contentGroups(keyword: string) {
    const groups = kitGroups(keyword);
    return groups.map(group => [...new Set([...group, ...(references.get(normalizeSearchTerm(group[0])) ?? [])])]);
  }

  const corrections = new Map(Object.entries({
    "处形者": "处刑者", "处行者": "处刑者", "元主": "元祖", "原祖": "元祖",
    "万带": "万代", "万贷": "万代", "自游高达": "自由高达", "扎谷": "扎古",
  }));
  function correctKitQuery(keyword: string) {
    let next = keyword;
    for (const [wrong, right] of corrections) next = next.replaceAll(wrong, right);
    return next;
  }

  function kitIntent(keyword: string) {
    const excluded: string[] = [];
    const positive = keyword.normalize("NFKC").replace(/(?:不要|排除|不含|不看|去掉|(?:^|\s)-(?![^\s,，、]+-(?=\s|$)))\s*([^\s,，、]+)/g, (_, word) => {
      excluded.push(normalizeSearchTerm(word));
      return " ";
    }).trim();
    return { positive, excluded };
  }

  const specialEdition = /限定|限量|联动|配色|特装|电镀|透明|特殊版|特别版|初音|异色|会场|展会|limited|exclusive|clear color|special edition|hatsune miku|gundam base|ガンダムベース/i;
  const gradeTerm = /^(?:mgex|mg|rg|hg|pg)$/i;
  const versionTerm = /^\d+\.\d+$/;
  const codeTerm = /^[a-z]{1,5}-[a-z]?\d{2,}[a-z]?(?:-[a-z]?\d+[a-z]?)?$/i;
  const regularTerm = /^(普通版|标准版|常规版)$/;

  return {
    normalizeCodes, partSearchTerms, kitTerms, kitGroups, contentGroups, correctKitQuery, kitIntent,
    specialEdition, gradeTerm, versionTerm, codeTerm, regularTerm,
  };
}
