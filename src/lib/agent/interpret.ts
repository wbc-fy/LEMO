/** 只供理解和检索，聊天记录保留用户原话。 */
export function interpretKitQuestion(text: string, photo = false) {
  let q = text.replace(/鸡娘/g, "机娘").replace(/技甲/g, "机甲");
  const kit = /拼装|组装|模型|入门|新手|推荐|想拼|想买|胶佬/.test(q);
  if (
    kit &&
    !/高清|画质|视频|分辨率|重制|动画|HD版|HD\s*Remaster|不是\s*HG|就是\s*HD|不要改/i.test(
      q,
    )
  ) {
    q = q.replace(/(?<![a-z0-9-])hd\s*高[达達的](?!清)/gi, "HG高达");
  }
  if (photo || kit || /机体|机甲|高达/.test(q)) {
    q = q.replace(
      /(哪款|哪台|什么|哪一款)高档(?=[呀啊呢吗嘛？?，。！\s]|$)/g,
      "$1高达",
    );
  }
  return q;
}
