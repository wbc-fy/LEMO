import type { Kit } from "./types";

// 官网目录是系列页，按厂商品番定位到含宣传图的单品页，精制版和普通版分开。
const motorNuclear: Readonly<Record<string, string>> = {
  "MNP-XH01": "https://www.mdhtoy.com/MNP/87.html",
  "MNP-XH01E": "https://www.mdhtoy.com/MNP/80.html",
  "MNP-XH02": "https://www.mdhtoy.com/MNP/86.html",
  "MNP-XH02CE": "https://www.mdhtoy.com/MNP/73.html",
  "MNP-XH02E": "https://www.mdhtoy.com/MNP/88.html",
  "MNP-XH03": "https://www.mdhtoy.com/MNP/85.html",
  "MNP-XH03T": "https://www.mdhtoy.com/MNP/50.html",
  "MNP-XH03E": "https://www.mdhtoy.com/MNP/89.html",
  "MNP-XH04": "https://www.mdhtoy.com/MNP/84.html",
  "MNP-XH07": "https://www.mdhtoy.com/MNP/91.html",
  "MNP-XH06": "https://www.mdhtoy.com/MNP/90.html",
  "MNQ-XH01": "https://www.mdhtoy.com/MNQ/20.html",
  "MNQ-XH02": "https://www.mdhtoy.com/MNQ/21.html",
  "MNQ-XH03": "https://www.mdhtoy.com/MNQ/18.html",
  "MNQ-XH04": "https://www.mdhtoy.com/MNQ/19.html",
  "MNQ-XH05": "https://www.mdhtoy.com/MNQ/37.html",
  "MNQ-XH05X": "https://www.mdhtoy.com/MNQ/38.html",
  "MNQ-XH06": "https://www.mdhtoy.com/MNQ/43.html",
  "MNQ-XH07": "https://www.mdhtoy.com/MNQ/60.html",
  "MNQ-XH09X": "https://www.mdhtoy.com/MNQ/63.html",
};

export function kitArtSource(kit: Kit) {
  const credit = kit.photoCredit?.trim();
  if (credit) {
    const url = kit.photoSourceUrl;
    return { credit, href: url?.startsWith("https://") && URL.canParse(url) ? url : "", official: false };
  }
  // 不把商品资料网站当成管理员所上传照片的作者。
  if (kit.imageUrl) return;
  if (kit.brand === "核金重构" && kit.name === "红莲 Padma" && kit.productType === "成品" && kit.scale === "1/9") {
    return { credit:"大漫匠 AniMester", href:"https://www.bilibili.com/opus/1155745136397778946", official:true };
  }
  // 新浪原帖署名对应核金重构微博 UID 7741654964。
  if (kit.brand === "核金重构") {
    const post = kit.name === "玄缄" && kit.productType === "成品" && kit.scale === "1/12" ? "5359869781084051" :
      kit.name === "核心晶者 03号机 轰天号" && kit.productType === "拼装" ? "5303911058505962" :
      kit.name === "王者荣耀 铠 绛天战甲" && kit.productType === "拼装" ? "5285404043643600" : "";
    if (post) return { credit:"核金重构", href:"https://www.sina.cn/news/detail/" + post + ".html", official:true };
  }
  // 原视频只作出处，不能拿同账号的其他版本或系列视频封面代替。
  if (kit.brand === "核金重构" && kit.name === "王者荣耀 孙尚香 末日机甲" && kit.productType === "拼装")
    return { credit:"大漫匠 AniMester", href:"https://www.bilibili.com/video/BV171vQeoEST/", official:true };
  if (kit.brand === "和模线" && kit.productNo === "HMX2025006" && kit.name === "超限零点 拳击手 巴奇")
    return { credit:"和模线", href:"https://www.bilibili.com/video/BV1xAn3zkEqt/", official:true };
  if (kit.brand === "和模线" && kit.name === "超限零点 孤影" && kit.productType === "拼装")
    return { credit:"和模线", href:"https://www.bilibili.com/video/BV1ShSxYHE8b/", official:true };
  if (kit.brand === "酋长大陆" && kit.name === "哨兵异人" && kit.productType === "拼装")
    return { credit:"酋长大陆模玩工作室", href:"https://www.bilibili.com/video/BV1NcJW6bEGc/", official:true };
  const href = kit.sourceUrl;
  if (kit.brand === "摩动核" && kit.productNo && Object.hasOwn(motorNuclear,kit.productNo)) {
    return { credit:"摩动核", href:motorNuclear[kit.productNo], official:true };
  }
  if (!href?.startsWith("https://") || !URL.canParse(href)) return;
  const page = new URL(href);
  if (page.username || page.password) return;
  if (kit.brand === "万代" && page.host === "www.bandaispirits.co.jp" && page.pathname === "/products/search/detail.php")
    return { credit:"BANDAI SPIRITS", href, official:true };
}
