/**
 * Mock 数据 —— 消息通知（小红书式互动消息）
 * 首版演示用固定数据；后端接入后由 /api/notifications 提供。
 * 消息围绕当前用户（朱雀流）的笔记收到的互动展开，
 * postId 均指向 mock 帖子中真实存在的记录，点击可跳详情。
 */
import type { AppNotification } from "../types";

export const mockNotifications: AppNotification[] = [
  {
    id: "n1",
    kind: "like",
    actorName: "铁甲马师傅",
    actorAvatar: { gradient: ["#b45309", "#e8a04c"], emoji: "🔧" },
    text: "赞了你的笔记「LM-01 星空侦察机甲 素组完成」",
    time: "2026-10-16T09:42:00+08:00",
    postId: "p1",
  },
  {
    id: "n2",
    kind: "favorite",
    actorName: "喵匠",
    actorAvatar: { gradient: ["#c43a3a", "#f08a8a"], emoji: "🐱" },
    text: "收藏了你的笔记「LM-01 星空侦察机甲 素组完成」",
    time: "2026-10-16T09:30:00+08:00",
    postId: "p1",
  },
  {
    id: "n3",
    kind: "comment",
    actorName: "拼拼大王",
    actorAvatar: { gradient: ["#6b46c1", "#b794f4"], emoji: "👑" },
    text: "评论了你：肩部接缝处理得真干净，学习了",
    time: "2026-10-15T22:10:00+08:00",
    postId: "p1",
  },
  {
    id: "n4",
    kind: "follow",
    actorName: "清风明月",
    actorAvatar: { gradient: ["#257a55", "#6fc79a"], emoji: "🍃" },
    text: "关注了你",
    time: "2026-10-15T20:05:00+08:00",
  },
  {
    id: "n5",
    kind: "like",
    actorName: "喵匠",
    actorAvatar: { gradient: ["#c43a3a", "#f08a8a"], emoji: "🐱" },
    text: "赞了你的笔记「整理了一下展柜：42 件藏品里居然有 17 件是堆积」",
    time: "2026-10-15T13:20:00+08:00",
    postId: "p2",
  },
  {
    id: "n6",
    kind: "comment",
    actorName: "铁甲马师傅",
    actorAvatar: { gradient: ["#b45309", "#e8a04c"], emoji: "🔧" },
    text: "回复了你的评论：留 0.5mm 余量二次剪，白痕基本可控",
    time: "2026-10-16T08:10:00+08:00",
    postId: "p3",
  },
  {
    id: "n7",
    kind: "system",
    text: "欢迎加入乐模 LEMO！发布第一篇笔记，分享你的模型作品吧",
    time: "2026-10-14T10:00:00+08:00",
  },
  {
    id: "n8",
    kind: "favorite",
    actorName: "拼拼大王",
    actorAvatar: { gradient: ["#6b46c1", "#b794f4"], emoji: "👑" },
    text: "收藏了你的笔记「古代武将像 GK 全涂完成」",
    time: "2026-10-13T11:47:00+08:00",
    postId: "p6",
  },
];
