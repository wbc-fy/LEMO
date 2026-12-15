// 人工核对原帖后填写。保存平台编号、出处和乐模整理的阅读笔记，不镜像正文、媒体或互动数。
export type CommunityLink = {
  platform: "闲鱼" | "小红书" | "哔哩哔哩";
  id: string;
  credit: string;
  title: string;
  summary: string;
  paragraphs: string[];
  tags: string[];
  section: "learn" | "parts";
};

export function originalLink({platform,id}: Pick<CommunityLink,"platform"|"id">) {
  if (platform==="闲鱼" && /^\d{8,20}$/.test(id)) return "https://www.goofish.com/item?categoryId=0&id="+id;
  if (platform==="小红书" && /^[a-f0-9]{24}$/.test(id)) return "https://www.xiaohongshu.com/explore/"+id;
  if (platform==="哔哩哔哩" && /^BV[a-zA-Z0-9]{10}$/.test(id)) return "https://www.bilibili.com/video/"+id+"/";
  return null;
}

export const communityLinks: CommunityLink[] = [
  {
    section:"learn", platform:"哔哩哔哩", id:"BV1ZM4m1Z7cP", credit:"迪斯派-高能模道团",
    title:"高达装甲上的刻线，画在哪里？",
    summary:"动刀前先看设计。用三个判断角度，检查装甲分割线是否合理。",
    tags: ["高达","刻线"],
    paragraphs: [
      "可以先把模型摆成最常用的站姿，拍一张正面和一张侧面照片。在照片上试画线稿，看看装甲的分割能不能从正面自然延伸到侧面。",
      "再把照片缩到手机缩略图大小。如果第一眼只看见密密麻麻的细线，可以试着删去几条短线，给主分割线旁边留一块完整的面。",
      "最后把左右两侧放在一起比对。想做对称的部分，记下线条起点离装甲边缘的距离，后面复现会轻松很多。",
    ],
  },
  {
    section:"learn", platform:"哔哩哔哩", id:"BV1XE421A7Pf", credit:"勤桑和瑶酱",
    title:"女神装置的闲置接口怎么藏？",
    summary:"以枪手机体为例，演示怎样处理外露的安装孔。拼 30MM 也能参考。",
    tags: ["女神装置","30MM"],
    paragraphs: [
      "试装完先拍照，标记支架、背包、替换件分别要用到哪些孔。平时展示用不到的孔，换一个姿势时未必也用不到。",
      "经常换装的机体可以先试可拆卸的孔盖。比较一下同色平盖和带机械细节的盖件，前者能让轮廓更干净，后者可以把接口变成装甲细节。",
      "装好后转动关节，检查孔盖会不会顶到邻近装甲。确认不影响摆姿，再决定最终的处理方式。",
    ],
  },
  {
    section:"learn", platform:"哔哩哔哩", id:"BV1Ki4y1v7gg", credit:"罗尔酱",
    title:"机娘面相笔涂，从哪里下笔？",
    summary:"跟着画脸示范梳理涂装顺序，适合第一次尝试手绘表情的玩家。",
    tags: ["机娘","笔涂"],
    paragraphs: [
      "先定视线，再看表情。把脸放回头发和刘海里，观察眉毛被遮住多少，眼睛的方向和头部朝向是否协调。",
      "第一次练习时，可以先在纸上画一对放大的眼睛，标出瞳孔中心、眼角和高光位置。左右交替完成同一步，比画完一整只眼睛再复制更容易比较。",
      "最后把脸装回素体，从正常观赏距离再看一次。近看很明显的细节，到了展柜里可能只剩下眼神和眉形。",
    ],
  },
  {
    section:"learn", platform:"哔哩哔哩", id:"BV1m7421d7d1", credit:"迪斯派-高能模道团",
    title:"第一次给高达喷涂",
    summary:"从选购器材到实际喷涂，先了解开工前需要准备什么。",
    tags: ["高达","涂装"],
    paragraphs: [
      "先列出这盒模型真正需要的颜色。把同色零件按部位分组，记下哪些地方需要分色，哪些是活动时会互相摩擦的接触面。",
      "正式上色前，用同材质的剩余流道做色样。记录底色、主色和完成后的光泽，在展柜灯和自然光下分别看一遍。",
      "把满意的色样和配色记录放在一起。以后补件、返工或者给同系列机体做统一配色时，就有了可以对照的实物。",
    ],
  },
  {
    section:"parts", platform:"闲鱼", id:"944496983387", credit:"商品标注「火龙模玩」",
    title:"战锤 40K · 黑色圣堂终结者改件",
    summary:"商品页列有头雕、肩甲和披风等树脂白模，设计署名 Greytide Studio。规格和在售状态请查看原帖。",
    tags: ["战锤40K","树脂改件"],
    paragraphs: [
      "原商品将不同部位分开列项。挑选前先列好要替换的部件，特别注意肩甲和披风是否会占用同一处空间。",
      "如果想照着展示图配齐一整队，建议先核对每项的件数、左右方向和适配的本体版本。商品展示图里的完整造型不一定对应一个选项。",
      "这是一条改件资料笔记。乐模未核实当前库存、价格或适配结果，原帖中的设计署名与商品发布方也应分开看待。",
    ],
  },
];

export function communityPostId(item: CommunityLink) {
  return "source-" + item.id;
}

export function findCommunityPost(id: string) {
  return communityLinks.find(item => communityPostId(item) === id && originalLink(item));
}
