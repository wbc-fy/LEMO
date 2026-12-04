/**
 * 改件索引 mock（M0-a，PLAN v2 §5）——离线回落/本地演示用。
 * 远程真实行走 PB id（mod_part_kits 以 PB id 为连接键，见 api/modparts.ts 头注），
 * 与 mock 的 k1/mp1 天然不撞，不做 legacyId 同 id 映射。
 */
import type { DesignerShop, Kit, ModPart } from "../types";

export const mockKits: Kit[] = [
  { id: "k1", name: "星空侦察机甲 LM-01", brand: "乐模", grade: "MG", scale: "1/100", intro: "平台样板机体" },
  { id: "k2", name: "银河守卫 GX-07", brand: "星野工业", grade: "HG", scale: "1/144" },
  { id: "k3", name: "黎明骑士 DK-11", brand: "曜石模型", grade: "RG", scale: "1/144", intro: "梯度演示：高细节档" },
];

export const mockModParts: ModPart[] = [
  {
    id: "mp1", authorId: "u1", title: "LM-01 改件头雕·刻线重制",
    intro: "替换式头雕，含两种表情与天线刻线加深", license: "online",
    category: "高达/机甲",
    kitIds: ["k1"], effectPhotos: [],
    glbKey: "demo/lm01-head.glb", pieceCount: 12,
    fitText: "星空侦察机甲 LM-01、MG 独角兽",
    authorName: "朱雀流", authorHandle: "suzaku", authorOfficial: true,
  },
  {
    id: "mp2", authorId: "u2", title: "GX-07 肩甲展翼升级件",
    category: "手办/雕像",
    license: "display", kitIds: ["k2", "k3"], effectPhotos: [],
    authorName: "铁甲马师傅", authorHandle: "iron-ma",
  },
  {
    id: "mp3", authorId: "u1", title: "LM-01 背包推进器改件",
    intro: "开源共享件，原始文件可直接下载", license: "original",
    category: "汽车",
    kitIds: ["k1"], effectPhotos: [],
    fitText: "LM-01 全系通用",
    authorName: "朱雀流", authorHandle: "suzaku", authorOfficial: true,
  },
];

export const mockShops: DesignerShop[] = [
  { id: "s1", ownerId: "u1", platform: "xianyu", url: "https://www.goofish.com", label: "朱雀流的闲鱼小店" },
  { id: "s2", ownerId: "u1", platform: "taobao", url: "https://www.taobao.com", label: "朱雀流的淘宝店" },
];
