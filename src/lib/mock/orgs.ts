/**
 * Mock 数据 —— 官方分区组织
 * 规范 §05.3：厂商/店铺/工作室/活动机构统一进入官方分区，以身份标签区分；
 * 认证 = 身份核验，而非质量担保（页面需展示该免责声明）。
 */
import type { Organization } from "../types";

export const mockOrgs: Organization[] = [
  {
    id: "org1",
    slug: "xinghe-heavy",
    name: "星河重工 XINGHE",
    kind: "brand",
    verified: true,
    intro:
      "原创拼装机甲设计厂商，代表作「星空侦察机甲」系列。所有站内展示素材均已授权，零件与水口资料由官方提供并核验。",
    cover: { gradient: ["#1e3a8a", "#2e65cf"], emoji: "🚀" },
    announcements: [
      { title: "新品预告：星空侦察机甲 LM-02 沙漠涂装版", date: "2026-10-14" },
      { title: "LM-01 官方零件资料包已开放给乐模预拼装工作台", date: "2026-10-08" },
      { title: "十月玩家见面会（上海站）报名开启", date: "2026-10-02" },
    ],
  },
  {
    id: "org2",
    slug: "muhe-hobby",
    name: "木盒模型商店",
    kind: "shop",
    verified: true,
    intro: "线下实体模型店（北京·鼓楼东大街）· 提供预订、代拼与旧化咨询服务，欢迎玩家到店交流。",
    cover: { gradient: ["#7c4a03", "#c98a2d"], emoji: "🏪" },
    announcements: [
      { title: "到店打卡送限定水贴纸活动进行中", date: "2026-10-10" },
      { title: "国庆假期营业时间调整公告", date: "2026-09-28" },
    ],
  },
  {
    id: "org3",
    slug: "shendu-studio",
    name: "深镀涂装工作室",
    kind: "studio",
    verified: true,
    intro: "专注机甲旧化与金属质感涂装的工作室，接受展示委托（不含交易担保，交易请自行协商并注意风险）。",
    cover: { gradient: ["#0f766e", "#3bb3a1"], emoji: "🎨" },
    announcements: [
      { title: "新样例：LM-01 战损旧化涂装完成图", date: "2026-10-12" },
    ],
  },
  {
    id: "org4",
    slug: "kanto-expo",
    name: "关东模型交流展",
    kind: "event",
    verified: true,
    intro: "华东地区玩家自发组织的年度模型展，2026 冬季展筹备中，欢迎社团报名参展。",
    cover: { gradient: ["#7e22ce", "#c084fc"], emoji: "🎪" },
    announcements: [{ title: "冬季展场地确认：12 月中旬开展", date: "2026-10-05" }],
  },
  {
    id: "org5",
    slug: "new-star-kits",
    name: "新星模型社（认证审核中）",
    kind: "brand",
    verified: false,
    intro: "新兴原创树脂件工作室，官方身份正在人工核验中。未认证期间发布的内容不显示认证标识。",
    cover: { gradient: ["#64748b", "#94a3b8"], emoji: "🌟" },
  },
];

/** 按 slug 查组织；查不到返回 undefined */
export function findOrgBySlug(slug: string): Organization | undefined {
  return mockOrgs.find((o) => o.slug === slug);
}
