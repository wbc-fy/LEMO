import type { PostStatus } from "@lemo/api-client/domain";

/* ---------- 导出类型 ---------- */

/** 概览统计（4 路 count-only，单路失败回落 0） */
export interface AdminStats {
  users: number;
  posts: number;
  comments: number;
  pendingReports: number;
}

/** 趋势图单点（day = "MM-DD" 标签，count = 当日新增帖数） */
export interface TrendPoint {
  day: string;
  count: number;
}

/** 真分页结果（巡查面板「加载更多」用；PB getList 原生分页） */
export interface Paged<T> {
  items: T[];
  totalItems: number;
  page: number;
  totalPages: number;
}

/** 巡查帖子行（轻量映射，不过 postSchema——管理面板只需标题/作者/时间/删除键） */
export interface AdminPostRow {
  reviewText?: string;
  reviewPhotos?: string[];
  id: string; // PB 行 id（处置/删除用）
  legacyId: string; // 前端稳定 id（跳转 /posts/{legacyId} 用）
  title: string;
  authorName: string;
  board: string;
  created?: string;
  /** autodate 更新时间；待审队列按它升序（先提交先审）并作为"提交于"展示 */
  updated?: string;
  /** 批次11：置顶/加精现值（巡查面板切换开关的展示依据；缺省 false 直读容错） */
  pinned?: boolean;
  essence?: boolean;
  /** 生命周期（迁移 1793132800）：回收站/待审面板的展示与倒计时依据 */
  status?: PostStatus;
  /** 移入回收站时刻（PB 日期字面量 "YYYY-MM-DD HH:MM:SS"，UTC） */
  removedAt?: string;
  /** 管理员处置原因（退回/移除时必填，作者通知与草稿箱都引用） */
  modNote?: string;
}

/** 巡查评论行（带父帖 legacyId 供跳转现场） */
export interface AdminCommentRow {
  id: string;
  legacyId: string;
  postId: string; // 父帖 legacyId
  text: string;
  authorName: string;
  created?: string;
}

/** 可切换的用户特权标记（verified 邮箱验证 / official 认证徽章 / isAdmin 管理员指认） */
export type UserFlag = "verified" | "official" | "isAdmin";
