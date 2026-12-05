/**
 * 设计师索引（指南 04）——/designers
 *
 * 页面壳是 RSC，列表/搜索/排序在 DesignerIndex（客户端）。
 * 数据口径：只统计已发布作品（草稿/下架不计），无公开作品的账号不进列表。
 */
import type { Metadata } from "next";
import TopBar from "@/components/ui/TopBar";
import DesignerIndex from "@/features/designers/DesignerIndex";

export const metadata: Metadata = { title: "设计师" };

export default function DesignersPage() {
  return (
    <>
      <TopBar title="设计师" showBack />
      <div className="lm-page lm-designers-page">
        <DesignerIndex />
      </div>
    </>
  );
}
