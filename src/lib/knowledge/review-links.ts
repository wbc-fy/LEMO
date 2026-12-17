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
  return "";
}

export const observations = [
  "桩位紧（大力金刚指）",
  "组合顺畅",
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
