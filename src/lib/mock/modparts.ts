/**
 * 改件索引 mock（M0-a，PLAN v2 §5）——离线回落/本地演示用。
 * 远程真实行走 PB id（mod_part_kits 以 PB id 为连接键，见 api/modparts.ts 头注），
 * 与 mock 的 k1/mp1 天然不撞，不做 legacyId 同 id 映射。
 */
import { findUserById } from "./users";
import type { DesignerShop, ModPart } from "../types";

export { mockKits } from "./kits";

/** 仅离线样例使用生成示意图，真实改件只读设计师提供的效果图。 */
function demoPhoto(id: string) {
  const url = "/demo-parts/" + id + ".webp";
  return [{ filename: id + ".webp", url, urlLg: url, urlFull: url }];
}

export const mockModParts: ModPart[] = [
  {
    id: "mp1", authorId: "u1", title: "LM-01 改件头雕·刻线重制",
    intro: "替换式头雕，含两种表情与天线刻线加深", license: "online",
    category: "高达/机甲",
    kitIds: ["k1"], effectPhotos: demoPhoto("mp1"), authorAvatar: findUserById("u1")?.avatar,
    fitText: "星空侦察机甲 LM-01、MG 独角兽",
    authorName: "朱雀流", authorHandle: "suzaku", authorOfficial: true,
  },
  {
    id: "mp2", authorId: "u2", title: "GX-07 肩甲展翼升级件",
    category: "高达/机甲",
    license: "display", kitIds: ["k2", "k3"], effectPhotos: demoPhoto("mp2"), authorAvatar: findUserById("u2")?.avatar,
    authorName: "铁甲马师傅", authorHandle: "iron-ma",
  },
  {
    id: "mp3", authorId: "u1", title: "LM-01 背包推进器改件",
    intro: "双推进器背包设计，金色外壳搭配深灰喷口。", license: "original",
    category: "高达/机甲",
    kitIds: ["k1"], effectPhotos: demoPhoto("mp3"), authorAvatar: findUserById("u1")?.avatar,
    fitText: "LM-01 全系通用",
    authorName: "朱雀流", authorHandle: "suzaku", authorOfficial: true,
  },
];

export const mockShops: DesignerShop[] = [
  { id: "s1", ownerId: "u1", platform: "xianyu", url: "https://www.goofish.com", label: "朱雀流的闲鱼小店" },
  { id: "s2", ownerId: "u1", platform: "taobao", url: "https://www.taobao.com", label: "朱雀流的淘宝店" },
];
