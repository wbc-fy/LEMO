// 人工核对原帖后填写。只保存平台条目编号、出处和乐模导读，不镜像正文、媒体或互动数。
export type CommunityLink = {
  platform: "闲鱼" | "小红书" | "哔哩哔哩";
  id: string;
  credit: string;
  title: string;
  summary: string;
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
  },
  {
    section:"learn", platform:"哔哩哔哩", id:"BV1XE421A7Pf", credit:"勤桑和瑶酱",
    title:"女神装置的闲置接口怎么藏？",
    summary:"以枪手机体为例，演示怎样处理外露的安装孔。拼 30MM 也能参考。",
  },
  {
    section:"learn", platform:"哔哩哔哩", id:"BV1Ki4y1v7gg", credit:"罗尔酱",
    title:"机娘面相笔涂，从哪里下笔？",
    summary:"跟着画脸示范梳理涂装顺序，适合第一次尝试手绘表情的玩家。",
  },
  {
    section:"learn", platform:"哔哩哔哩", id:"BV1m7421d7d1", credit:"迪斯派-高能模道团",
    title:"第一次给高达喷涂",
    summary:"从选购器材到实际喷涂，先了解开工前需要准备什么。",
  },
  {
    section:"parts", platform:"闲鱼", id:"944496983387", credit:"商品标注「火龙模玩」",
    title:"战锤 40K · 黑色圣堂终结者改件",
    summary:"商品页列有头雕、肩甲和披风等树脂白模，设计署名 Greytide Studio。规格和在售状态请查看原帖。",
  },
];
