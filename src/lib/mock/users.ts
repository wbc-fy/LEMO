/**
 * Mock 数据 —— 用户
 * 首版演示用固定数据；后端接入后由 /api/users 提供。
 */
import type { User } from "../types";

/** 当前登录用户（首版 mock：默认以"朱雀流"身份浏览展柜/我的） */
export const CURRENT_USER_ID = "u1";

export const mockUsers: User[] = [
  {
    id: "u1",
    handle: "suzaku",
    name: "朱雀流",
    avatar: { gradient: ["#2e65cf", "#7aa5f0"], emoji: "🦅" },
    bio: "高达/拼装机甲玩家 · 堆积是暂时的，完成是永恒的",
    // 批次10 资料字段梯度值（§四 站7：离线演示资料头也有「男 · 上海」可看）
    gender: "男",
    region: "上海",
    official: true, // 演示身份=官方认证（与远程 demo 账号 setup.mjs official:true 对齐，批次6①）
    stats: { collections: 10, virtual: 2, sets: 2, posts: 3, following: 56, followers: 128 },
  },
  {
    id: "u2",
    handle: "iron-ma",
    name: "铁甲马师傅",
    avatar: { gradient: ["#b45309", "#e8a04c"], emoji: "🔧" },
    bio: "军事模型 20 年 · 擅长旧化涂装",
    gender: "男",
    region: "沈阳",
    stats: { collections: 26, virtual: 1, sets: 3, posts: 12, following: 120, followers: 892 },
  },
  {
    id: "u3",
    handle: "qingfeng",
    name: "清风明月",
    avatar: { gradient: ["#257a55", "#6fc79a"], emoji: "🍃" },
    bio: "手办/雕像收藏 · 展柜整理爱好者",
    gender: "女",
    region: "杭州",
    stats: { collections: 42, virtual: 0, sets: 5, posts: 8, following: 210, followers: 1547 },
  },
  {
    id: "u4",
    handle: "brick-king",
    name: "拼拼大王",
    avatar: { gradient: ["#6b46c1", "#b794f4"], emoji: "👑" },
    bio: "拼装机甲速度流 · 快速预拼装重度用户",
    gender: "保密",
    stats: { collections: 8, virtual: 6, sets: 1, posts: 5, following: 88, followers: 356 },
  },
  {
    id: "u5",
    handle: "miao-jiang",
    name: "喵匠",
    avatar: { gradient: ["#c43a3a", "#f08a8a"], emoji: "🐱" },
    bio: "原创改造 · 涂装工作室学徒",
    region: "广州",
    stats: { collections: 15, virtual: 3, sets: 2, posts: 9, following: 143, followers: 623 },
  },
];

/** 按 ID 查用户；查不到返回 undefined（调用方需做空值兜底） */
export function findUserById(id: string): User | undefined {
  return mockUsers.find((u) => u.id === id);
}

/** 按 handle 查用户（公开主页 /u/[handle] 使用） */
export function findUserByHandle(handle: string): User | undefined {
  return mockUsers.find((u) => u.handle === handle);
}
