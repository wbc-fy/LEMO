import { targets } from "./kit-market.mjs";

const extraKeywords = {
  bandai002316367:"万代 MG 自由高达 2.0",
  bandai002583176:"万代 MGEX 强袭自由",
  cnmodel00000029:"摩动核 哪吒 XH04",
  cnmodel00000004:"和模线 巴奇",
  autof7369a231e9:"万代 HG 阿斯塔隆",
};

export const monitored = targets.map(t=>({...t,alt:extraKeywords[t.kit]}));

// 尚未全部绑定站内版本，仅供一次性试采。短编号不能通过日快照的模型编号校验。
export const trial = [...monitored,
  {kit:"hi-nu",query:"万代 RG 1/144 海牛高达",alt:"万代 RG 海牛",omit:["海牛炮","海牛枪","海牛盾"]},
  {kit:"sazabi",query:"万代 RG 1/144 沙扎比",alt:"万代 RG 沙扎比",omit:["福冈","FF","扩展"]},
  {kit:"rx782",query:"万代 RG 1/144 RX-78-2 2.0",alt:"万代 RG 元祖 2.0",omit:["初版","1.0"]},
  {kit:"aerial",query:"万代 HG 1/144 风灵高达",alt:"万代 HG 风灵",omit:["改修","改造","异灵","刻痕"]},
  {kit:"barbatos",query:"万代 MG 1/100 巴巴托斯",alt:"万代 MG 巴巴托斯",omit:["天狼","帝王","扩展","强化","第六"]},
];