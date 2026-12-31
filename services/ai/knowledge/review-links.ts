// 只允许平台规范详情地址，站内模型链接继续单独校验。
export function reviewPlatform(url: string) {
  if (/^https:\/\/www\.bilibili\.com\/video\/BV[A-Za-z0-9]{10}\/$/.test(url))
    return "B站";
  if (/^https:\/\/tieba\.baidu\.com\/p\/\d{5,14}$/.test(url)) return "贴吧";
  if (/^https:\/\/zhuanlan\.zhihu\.com\/p\/\d{4,22}$/.test(url)) return "知乎";
  if (
    /^https:\/\/www\.zhihu\.com\/question\/\d{4,22}\/answer\/\d{4,22}$/.test(
      url,
    )
  )
    return "知乎";
  if (/^https:\/\/www\.xiaohongshu\.com\/explore\/[a-f0-9]{24}$/.test(url))
    return "小红书";
  if (/^https:\/\/weibo\.com\/\d{5,14}\/[A-Za-z0-9]{6,16}$/.test(url))
    return "微博";
  if (/^https:\/\/bbs\.78dm\.net\/forum\/post\/\d+\.html$/.test(url))
    return "78动漫";
  if (/^https:\/\/gunplapocchi\.com\/[a-z0-9-]{1,100}\/$/.test(url))
    return "Pocchi";
  return "";
}

// 允许的本站档案必须同时匹配来源编号和该编号唯一的站内链接。
export function isSiteKitHref(href: string, kitId: string) {
  return /^kit:[a-z0-9]{15}$/.test(kitId) && href === "/tags?type=kit&value=" + encodeURIComponent(kitId);
}

export function isCommentHref(url: string, kitId: string) {
  return (
    (/#comment-[a-zA-Z0-9_-]{1,72}$/.test(url) && isSiteKitHref(url.slice(0,url.lastIndexOf("#")),kitId)) ||
    (/^\/kits\/[a-z0-9]{15}#comment-[a-zA-Z0-9_-]{1,72}$/.test(url) &&
      url.startsWith("/kits/" + kitId + "#")) ||
    /^\/posts\/[a-zA-Z0-9_-]{1,72}#comment-[a-zA-Z0-9_-]{1,72}$/.test(url)
  );
}

export const observations = [
  "需要修桩",
  "面雕好评",
  "换脸困难",
  "换手困难",
  "发丝易断",
  "发型影响可动",
  "涂装好评",
  "合金质感好评",
  "站立稳固",
  "桩位紧（大力金刚指）",
  "组合顺畅",
  "背包较重，独立站立困难",
  "背包和侧翼易脱落",
  "喷口易脱落",
  "活动受限",
  "需局部补色",
  "存在明显拼缝",
  "拼装顺手",
  "保持力好",
  "作者未遇掉件",
  "水口明显",
  "关节稳固",
  "贴纸偏多",
  "把玩易掉漆",
  "组合略紧",
  "手感偏软（未说明部位）",
  "身体松散",
  "作者提及问题（未说明细节）",
  "开箱或评测线索",
  "组合变差",
  "零件易掉",
  "关节松",
  "关节紧",
  "造型好评",
  "细节丰富",
  "拼装费劲",
  "可动好评",
  "分色好评",
  "涂装溢色",
  "素组效果好",
  "站立不稳",
  "白痕",
  "变形顺畅",
  "断件经历",
  "J4断桩修复教程",
];

// 只读有出处的个人观察。缺项保留未知，评测入口和教程不进入体验结论。
export function experienceEvidence(excerpt: string, question: string) {
  const entries = [
    ...excerpt.matchAll(
      /玩家观察·([^（]{1,24})（([^〔]{1,128})）〔评[a-f0-9]{12}〕/g,
    ),
  ];
  const noStand =
    /无支架|不用支架|不要支架|不靠支架|裸站|独立站立|自己站稳/.test(question);
  return entries.map(([, source, labels]) => {
    const terms = labels.split("、").filter((t) => observations.includes(t));
    const positives = terms.filter((t) =>
      /好评|丰富|顺畅|顺手|稳固|保持力好|效果好|未遇/.test(t),
    );
    const risks = terms.filter((t) => !positives.includes(t));
    return {
      来源: source,
      优点: positives,
      风险或局限: risks,
      与独立站立要求冲突:
        noStand && risks.some((t) => /站立不稳|独立站立困难/.test(t)),
    };
  });
}
