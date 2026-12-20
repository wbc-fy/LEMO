"use client";

/**
 * 浏览上报微组件（批次4）——挂在帖子详情页，无渲染输出。
 * 挂载时 fire-and-forget 调 recordPostView（posts.views 服务端 +1，钩子路由
 * /api/lemo/posts/view）；mock 帖/未登录/离线的跳过逻辑与 sessionStorage
 * 每帖一次去重全部收在 recordPostView 内，本组件只负责"何时上报"。
 * 展示值不乐观 +1：浏览数无即时反馈需求，刷新见服务端真值（避免双端计数打架）。
 * StrictMode 双挂载安全：第二次挂载被 sessionStorage 去重挡下。
 */
import { useEffect } from "react";
import { useVisit } from "./useVisit";
import { recordPostView } from "@/lib/api";

export default function PostViewTracker({ postId, features }: { postId: string; features: string[] }) {
  useVisit(features.length ? "post:"+postId : undefined, features);
  useEffect(() => {
    recordPostView(postId);
  }, [postId]);
  return null;
}
