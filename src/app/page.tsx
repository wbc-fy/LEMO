/**
 * 首页（一级入口 1/5）
 * 结构（向小红书看齐）：顶部 56px 头部（标识/通知）+ 居中标签
 * 发现 / 论坛 / 官方 —— 数据在服务端一次性取好，交互交给 HomeTabs。
 */
import TopBar from "@/components/ui/TopBar";
import Link from "next/link";
import { IconSearch } from "@/components/ui/Icons";
import AnnouncementBanner from "@/features/feed/AnnouncementBanner";
import HomeTabs from "@/features/feed/HomeTabs";
import MessagesBadge from "@/features/messages/MessagesBadge";
import NotificationsBadge from "@/features/notifications/NotificationsBadge";
import {
  getActiveAnnouncement,
  getOrgs,
  getPlazaAds,
  getPlazaFeed,
  getPlazaFeedPaged,
  getPosts,
  getPostsPaged,
  type PlazaPage,
  type PostsPage,
} from "@/lib/api";

export const metadata = { title: "首页" };

/** ISR 60s（2026-11-14 王睿报正式端首屏卡 2s 排查后拍 A 案）：2C2G 慢核上动态 RSC
 *  每请求现渲染 0.3–0.5s，缓存后 TTFB 毫秒级；新帖/新板块最多迟 60s 可见。 */
export const revalidate = 60;

/**
 * 论坛首屏（批次11：服务端真分页的第 1 页，ForumFeedLoader 消费）。
 * 真分页查询失败 → 降级 getPosts 全量旧路径（内部已含离线/mock 容错，首页永不崩；
 * paged=false 时 loader 不渲染「加载更多」，chip 切换仍会重试真分页）。
 */
async function forumFirstScreen(): Promise<PostsPage> {
  try {
    return await getPostsPaged({ page: 1 });
  } catch {
    const items = await getPosts();
    return { items, totalItems: items.length, page: 1, totalPages: 1, paged: false, remote: false };
  }
}

/**
 * 广场首屏（批次13③：getPlazaFeedPaged 第 1 页 × 无关键词，PlazaFeedLoader 消费）。
 * forumFirstScreen 同款降级：真分页查询失败 → getPlazaFeed 全量旧路径（内部已含
 * 离线/mock 容错），首页永不崩；广告位独立 getPlazaAds（一次拉取不随续页重复）。
 */
async function plazaFirstScreen(): Promise<PlazaPage> {
  try {
    return await getPlazaFeedPaged({ page: 1 });
  } catch {
    const feed = await getPlazaFeed();
    return { items: feed.posts, totalItems: feed.posts.length, page: 1, totalPages: 1, paged: false, remote: false };
  }
}

export default async function HomePage() {
  /* 并行取数，缩短首屏时间（规范 §09.1：优先优化首屏可见内容加载）。
   * getActiveAnnouncement（批次7 站点公告）容错设计：离线/无置顶公告/查询失败
   * 一律返回 null，绝不拖垮首页 Promise.all。 */
  const [plazaInitial, ads, forumInitial, orgs, announcement] = await Promise.all([
    plazaFirstScreen(),
    getPlazaAds(),
    forumFirstScreen(),
    getOrgs(),
    getActiveAnnouncement(),
  ]);

  return (
    <>
      <TopBar>
        <Link href="/search" className="lm-icon-btn lm-topbar__mobile-action" aria-label="全站搜索">
          <IconSearch size={22} />
        </Link>
        {/* 私信信封红点（批次12，铃铛前=微信「私信/通知」分栏语义）：client 岛，
            flag=false 内部返回 null 入口整体消失（Q4 可摘除验收） */}
        <MessagesBadge />
        {/* 消息通知铃铛 + 未读徽标（批次14）：新评论/回复/提及/赞/藏/关注都计数，
            本机基线判未读（零迁移）；未登录与非远程后端退化为素铃铛 */}
        <NotificationsBadge />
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
        plazaInitial={plazaInitial}
        ads={ads}
        forumInitial={forumInitial}
        orgs={orgs}
      />
    </>
  );
}
