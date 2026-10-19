/**
 * 首页（一级入口 1/5）
 * 结构（向小红书看齐）：顶部 56px 头部（标识/通知）+ 居中标签
 * 发现 / 论坛 / 官方 —— 数据在服务端一次性取好，交互交给 HomeTabs。
 */
import Link from "next/link";
import { IconBell } from "@/components/ui/Icons";
import TopBar from "@/components/ui/TopBar";
import AnnouncementBanner from "@/features/feed/AnnouncementBanner";
import HomeTabs from "@/features/feed/HomeTabs";
import { getActiveAnnouncement, getOrgs, getPlazaFeed, getPosts } from "@/lib/api";

export const metadata = { title: "首页" };

export default async function HomePage() {
  /* 并行取数，缩短首屏时间（规范 §09.1：优先优化首屏可见内容加载）。
   * getActiveAnnouncement（批次7 站点公告）容错设计：离线/无置顶公告/查询失败
   * 一律返回 null，绝不拖垮首页 Promise.all。 */
  const [plaza, forumPosts, orgs, announcement] = await Promise.all([
    getPlazaFeed(),
    getPosts(),
    getOrgs(),
    getActiveAnnouncement(),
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
      {/* 站点公告横幅（批次7）：/admin 发布的最新置顶公告，可关闭+本机记忆。
          外层限宽容器与内容区对齐；无公告时整块不渲染（RSC 判定，零客户端成本） */}
      {announcement ? (
        <div className="lm-page" style={{ paddingTop: 10, paddingBottom: 0 }}>
          <AnnouncementBanner announcement={announcement} />
        </div>
      ) : null}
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
