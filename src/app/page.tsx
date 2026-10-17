/**
 * 首页（一级入口 1/5）
 * 结构（向小红书看齐）：顶部 56px 头部（标识/通知）+ 居中标签
 * 发现 / 论坛 / 官方 —— 数据在服务端一次性取好，交互交给 HomeTabs。
 */
import Link from "next/link";
import { IconBell } from "@/components/ui/Icons";
import TopBar from "@/components/ui/TopBar";
import HomeTabs from "@/features/feed/HomeTabs";
import { getOrgs, getPlazaFeed, getPosts } from "@/lib/api";

export const metadata = { title: "首页" };

export default async function HomePage() {
  /* 并行取数，缩短首屏时间（规范 §09.1：优先优化首屏可见内容加载） */
  const [plaza, forumPosts, orgs] = await Promise.all([
    getPlazaFeed(),
    getPosts(),
    getOrgs(),
  ]);

  return (
    <>
      <TopBar>
        <Link
          href="/notifications"
          className="lm-icon-btn"
          aria-label="消息通知"
          style={{ display: "inline-flex", alignItems: "center" }}
        >
          <IconBell size={20} />
        </Link>
      </TopBar>
      {/* 渠道条全宽吸顶 + 内容区限宽，均由 HomeTabs 内部管理 */}
      <HomeTabs
        plazaPosts={plaza.posts}
        ads={plaza.ads}
        forumPosts={forumPosts}
        orgs={orgs}
      />
    </>
  );
}
